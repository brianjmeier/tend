import { afterEach, expect, test } from "bun:test";

import { FAKE_START, fakeWorld } from "../../../../packages/world/src/fake";
import { ASK_AGAIN_MS } from "../machines/waiting";
import { openWriter } from "../state/index";
import {
  HOME_SAW,
  ASK_AGAIN_AT_MOST_MS,
  homeSawOn,
  LATE,
  SOON_MS,
} from "./forgotten";
import type { HomeSees } from "./index";

const NOTES = { bundle: "com.example.notes", team: "HARBOUR" };
const MAIL = { bundle: "com.example.mail", team: "HARBOUR" };
const BOTH: HomeSees = { allowed: [NOTES, MAIL], exclude: ["Vault"] };
const LESS: HomeSees = { allowed: [NOTES], exclude: ["Vault"] };

const lives: AbortController[] = [];
afterEach(() => lives.splice(0).forEach((life) => life.abort()));

const settle = async (): Promise<void> => {
  for (let tick = 0; tick < 30; tick += 1)
    await new Promise((resolve) => setImmediate(resolve));
};

const bench = async () => {
  const { world, clock } = fakeWorld(FAKE_START);
  const opened = await openWriter(world, "/tend/state", "what Home saw");
  if (opened.kind !== "opened") throw new Error(opened.kind);
  const { writer } = opened;
  let sees: HomeSees | null = BOTH;
  let answers: () => Promise<string | null> = async () => null;
  let asked = 0;
  let isHome = true;
  let connects = (): void => {};
  const reported: string[] = [];
  const saw = homeSawOn({
    writer,
    clock,
    isHome: () => isHome,
    sees: () => sees,
    forget: () => {
      asked += 1;
      return answers();
    },
    report: (_what, error) => void reported.push(String(error)),
  });
  await saw.followed();
  asked = 0;
  return {
    saw,
    clock,
    reported,
    connects: () => connects(),
    home: (next: boolean) => {
      isHome = next;
    },
    kept: () => writer.doc().part(HOME_SAW),
    asked: () => asked,
    sees: (next: HomeSees | null) => {
      sees = next;
    },
    answers: (next: () => Promise<string | null>) => {
      answers = next;
    },
    follows: async () => {
      const life = new AbortController();
      lives.push(life);
      void saw.follow((heard) => {
        connects = heard;
      }, life.signal);
      await settle();
    },
  };
};

test("what waits is dropped once Home may see less, and not again while that stays so", async () => {
  const b = await bench();
  expect([await b.saw.followed(), b.asked()]).toEqual([null, 0]);
  b.sees(LESS);
  expect([await b.saw.followed(), await b.saw.followed(), b.asked()]).toEqual([
    null,
    null,
    1,
  ]);
  b.sees(BOTH);
  expect([await b.saw.followed(), b.asked()]).toEqual([null, 1]);
});

test("refused or failed it says why, stays to be done, and is tried again until it is", async () => {
  for (const [fails, why, reported] of [
    [async () => "devbox runs an older Tend", "devbox runs an older Tend", []],
    [
      async () => {
        throw new Error("the disk is full");
      },
      "the disk is full",
      ["Error: the disk is full"],
    ],
  ] as const) {
    const b = await bench();
    b.answers(fails);
    b.sees(LESS);
    expect([await b.saw.followed(), b.kept()]).toEqual([why, BOTH]);
    await b.follows();
    b.clock.advance(ASK_AGAIN_MS);
    await settle();
    expect([b.asked(), b.kept()]).toEqual([3, BOTH]);
    b.clock.advance(ASK_AGAIN_MS);
    await settle();
    expect(b.asked()).toBe(3);
    b.answers(async () => null);
    b.clock.advance(ASK_AGAIN_MS);
    await settle();
    expect([b.asked(), b.kept()]).toEqual([4, LESS]);
    b.clock.advance(ASK_AGAIN_MS * 4);
    await settle();
    expect(b.asked()).toBe(4);
    expect(b.reported).toEqual([...reported]);
  }
});

test("a machine that connects is asked at once, however long it was refused", async () => {
  const b = await bench();
  b.answers(async () => "the link to devbox is down");
  b.sees(LESS);
  await b.follows();
  for (let times = 0; times < 10; times += 1) {
    b.clock.advance(ASK_AGAIN_AT_MOST_MS);
    await settle();
  }
  const refused = b.asked();
  b.answers(async () => null);
  b.connects();
  await settle();
  expect([refused, b.asked(), b.kept()]).toEqual([11, 12, LESS]);
});

test("the person waits two seconds at most for it, and it goes on without them", async () => {
  const b = await bench();
  let go = (): void => {};
  b.answers(
    () =>
      new Promise((resolve) => {
        go = () => resolve(null);
      }),
  );
  b.sees(LESS);
  let said: unknown = "waits";
  void b.saw.soon().then((why) => {
    said = why;
  });
  await settle();
  b.clock.advance(SOON_MS - 1);
  await settle();
  expect(said).toBe("waits");
  b.clock.advance(1);
  await settle();
  expect([said, b.kept()]).toEqual([LATE, BOTH]);
  go();
  await settle();
  expect(b.kept()).toEqual(LESS);
});

test("while no Home is known nothing is refused or taken as done, and one heard of later is asked", async () => {
  const b = await bench();
  b.home(false);
  b.sees(LESS);
  expect([await b.saw.followed(), b.asked(), b.kept()]).toEqual([
    null,
    0,
    BOTH,
  ]);
  b.home(true);
  expect([await b.saw.followed(), b.asked(), b.kept()]).toEqual([
    null,
    1,
    LESS,
  ]);
});

test("what went while the person took an app back is dropped, though that was done before it arrived, and stays to be done when it is refused", async () => {
  const b = await bench();
  expect([await b.saw.went(BOTH), b.asked()]).toEqual([null, 0]);
  b.sees(LESS);
  await b.saw.followed();
  b.answers(async () => "the link to devbox is down");
  expect(await b.saw.went(BOTH)).toBe("the link to devbox is down");
  b.answers(async () => null);
  expect([await b.saw.followed(), b.asked(), b.kept()]).toEqual([
    null,
    3,
    LESS,
  ]);
});

test("lists that do not read count as seeing nothing, once", async () => {
  const b = await bench();
  b.sees(null);
  await b.saw.followed();
  await b.saw.followed();
  expect(b.asked()).toBe(1);
  b.sees(BOTH);
  await b.saw.followed();
  expect(b.kept()).toEqual(BOTH);
});

test("two at once are done one after the other, so the later list is the one kept", async () => {
  const b = await bench();
  let go = (): void => {};
  b.answers(
    () =>
      new Promise((resolve) => {
        go = () => resolve(null);
      }),
  );
  b.sees(LESS);
  const first = b.saw.followed();
  await settle();
  b.sees(BOTH);
  const second = b.saw.followed();
  go();
  expect([await first, await second, b.kept()]).toEqual([null, null, BOTH]);
});
