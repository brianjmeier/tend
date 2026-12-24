import { expect, test } from "bun:test";

import {
  answered,
  failed,
  fakeClient,
} from "../../../../packages/client/src/fake";
import {
  decodeWith,
  flag,
  struct,
  whole,
} from "../../../../packages/protocol/src/index";
import {
  HERE_AGAIN_MS,
  LETS_GO_WITHIN_MS,
  NOT_ASKED,
  overlayHere,
  type ChatKeyboard,
} from "../../../../packages/protocol/src/overlay";
import { FAKE_START } from "../../../../packages/world/src/fake";
import { manualClock } from "../../../../packages/world/src/manual-clock";
import { fakeVisibility } from "../../test-support/visibility";
import { stayHere } from "./here";

const settle = async (): Promise<void> => {
  for (let turn = 0; turn < 100; turn += 1) await Promise.resolve();
};

const bench = (
  letsGo: () => Promise<ChatKeyboard> = async () => "elsewhere",
) => {
  const clock = manualClock(FAKE_START);
  const visibility = fakeVisibility();
  let changes = 1;
  let letGo: number | null = null;
  let heard = 0;
  const client = fakeClient({
    live: [],
    reachable: true,
    stream: [],
    script: { "overlay.here": () => answered({ changes, letGo }) },
  });
  let release = client.holds();
  const leave = stayHere(
    client.call,
    clock,
    visibility,
    () => {
      heard += 1;
    },
    letsGo,
  );
  return {
    clock,
    visibility,
    client,
    leave,
    answers: async (now: number, asks: number | null = null): Promise<void> => {
      changes = now;
      letGo = asks;
      release();
      release = client.holds();
      await settle();
    },
    told: () => client.calls.map(({ input }) => input),
    heard: () => heard,
  };
};

const here = (changes: number, shown = true, letGo = NOT_ASKED) => ({
  changes,
  shown,
  letGo,
});

test("the overlay's page keeps telling the daemon it is there with the changes it has read, hears of each change once, tries again while the daemon is away, and says nothing more once it leaves", async () => {
  const { clock, visibility, client, leave, answers, told, heard } = bench();
  await answers(1);
  await answers(2);
  expect([told(), heard()]).toEqual([[here(0), here(1), here(2)], 2]);

  client.reaches(false);
  await answers(2);
  clock.advance(HERE_AGAIN_MS - 1);
  expect([told(), heard()]).toEqual([[here(0), here(1), here(2)], 2]);
  client.reaches(true);
  clock.advance(1);
  await answers(1);
  const all = [here(0), here(1), here(2), here(0), here(1)];
  expect([told(), heard()]).toEqual([all, 3]);

  leave();
  await answers(5);
  clock.advance(HERE_AGAIN_MS);
  visibility.hide();
  expect([told(), heard()]).toEqual([all, 3]);
});

test("a page that is hidden says so at once without waiting for its open call, keeps hearing changes, and says it shows again the moment it does", async () => {
  const { clock, visibility, client, answers, told, heard } = bench();
  await answers(2);
  expect([told(), heard()]).toEqual([[here(0), here(2)], 1]);

  visibility.hide();
  expect(told().slice(2)).toEqual([here(2, false)]);
  await answers(3);
  expect([told().slice(3), heard()]).toEqual([[here(3, false)], 2]);

  client.reaches(false);
  await answers(3);
  client.reaches(true);
  visibility.show();
  await settle();
  clock.advance(HERE_AGAIN_MS);
  expect([told().slice(4), heard()]).toEqual([[here(0)], 2]);
});

test("a page that is asked to let the keyboard go does so once and says what came of it, and one that cannot tell in a second says that it is in use and stays there", async () => {
  const decided: (() => void)[] = [];
  const { clock, answers, told } = bench(
    () =>
      new Promise((resolve) => {
        decided.push(() => resolve("let-go"));
      }),
  );
  await answers(1);
  await answers(1, 4);
  const before = told().length;
  decided[0]!();
  await settle();
  const went = here(1, true, { n: 4, keyboard: "let-go" });
  expect([before, told().slice(2)]).toEqual([2, [went]]);

  await answers(1, 5);
  clock.advance(LETS_GO_WITHIN_MS);
  await settle();
  expect([decided.length, told().at(-1)]).toEqual([
    2,
    here(1, true, { n: 5, keyboard: "used" }),
  ]);
});

test("a daemon of an older build, which refuses a field it does not know, is told the page is there without it, and one that comes after it is told all again", async () => {
  const clock = manualClock(FAKE_START);
  const heard: unknown[] = [];
  let isOlder = true;
  const older = struct({ changes: whole, shown: flag });
  const client = fakeClient({
    live: [],
    reachable: true,
    stream: [],
    script: {
      "overlay.here": (input) => {
        heard.push(input);
        const read = decodeWith(isOlder ? older : overlayHere, input);
        return read.kind === "refused"
          ? failed(400, "invalid", read.why)
          : answered(isOlder ? { changes: 1 } : { changes: 1, letGo: null });
      },
    },
  });
  let release = () => {};
  const leave = stayHere(
    client.call,
    clock,
    fakeVisibility(),
    () => {
      release = client.holds();
    },
    async () => "elsewhere",
  );
  await settle();
  clock.advance(HERE_AGAIN_MS);
  await settle();
  const refused = here(0);
  expect(heard).toEqual([refused, { changes: 0, shown: true }]);

  isOlder = false;
  client.reaches(false);
  release();
  await settle();
  client.reaches(true);
  clock.advance(HERE_AGAIN_MS);
  await settle();
  expect(heard.slice(2)).toEqual([here(0)]);
  leave();
});
