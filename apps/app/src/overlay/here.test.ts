import { expect, test } from "bun:test";

import {
  answered,
  failed,
  fakeClient,
} from "../../../../packages/client/src/fake";
import {
  decodeWith,
  flag,
  json,
  struct,
  text,
  whole,
} from "../../../../packages/protocol/src/index";
import {
  HERE_AGAIN_MS,
  NONE_READ,
  NOT_ASKED,
  NOT_TOLD,
  overlayHere,
  PAGE_ANSWERS_WITHIN_MS,
  type ChatKeyboard,
  type Drawn,
  type DrawsTendy,
  type OnScreen,
  type TendyStands,
} from "../../../../packages/protocol/src/overlay";
import { FAKE_START } from "../../../../packages/world/src/fake";
import { manualClock } from "../../../../packages/world/src/manual-clock";
import { fakeVisibility } from "../../test-support/visibility";
import { stayHere } from "./here";

const settle = async (): Promise<void> => {
  for (let turn = 0; turn < 100; turn += 1) await Promise.resolve();
};

const CORNER: OnScreen = { x: 1356, y: 960 };

const bench = ({
  letsGo = async () => "elsewhere",
  draws = async () => CORNER,
}: {
  readonly letsGo?: () => Promise<ChatKeyboard>;
  readonly draws?: (drawn: Drawn) => Promise<OnScreen | null>;
} = {}) => {
  const clock = manualClock(FAKE_START);
  const visibility = fakeVisibility();
  let changes = 1;
  let letGo: number | null = null;
  let tendy: DrawsTendy = { n: 0, drawn: "shown" };
  let heard = 0;
  const drawn: Drawn[] = [];
  const client = fakeClient({
    live: [],
    reachable: true,
    stream: [],
    script: { "overlay.here": () => answered({ changes, letGo, tendy }) },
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
    (now) => {
      drawn.push(now);
      return draws(now);
    },
  );
  return {
    clock,
    visibility,
    client,
    leave,
    answers: async (
      now: number,
      asks: number | null = null,
      told: DrawsTendy = tendy,
    ): Promise<void> => {
      changes = now;
      letGo = asks;
      tendy = told;
      release();
      release = client.holds();
      await settle();
    },
    told: () => client.calls.map(({ input }) => input),
    heard: () => heard,
    drawn: () => drawn,
  };
};

const here = (
  changes: number,
  shown = true,
  letGo = NOT_ASKED,
  tendy: TendyStands = NOT_TOLD,
  captures = NONE_READ,
) => ({ changes, shown, letGo, tendy, captures });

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
  const { clock, answers, told } = bench({
    letsGo: () =>
      new Promise((resolve) => {
        decided.push(() => resolve("let-go"));
      }),
  });
  await answers(1);
  await answers(1, 4);
  const before = told().length;
  decided[0]!();
  await settle();
  const went = here(1, true, { n: 4, keyboard: "let-go" });
  expect([before, told().slice(2)]).toEqual([2, [went]]);

  await answers(1, 5);
  clock.advance(PAGE_ANSWERS_WITHIN_MS);
  await settle();
  expect([decided.length, told().at(-1)]).toEqual([
    2,
    here(1, true, { n: 5, keyboard: "used" }),
  ]);
});

test("a daemon of an older build, which refuses a field it does not know, is told the page is there without it, one field after another, and one that comes after it is told all again", async () => {
  const clock = manualClock(FAKE_START);
  const heard: unknown[] = [];
  let builds = [
    struct({ changes: whole, shown: flag }),
    struct({
      changes: whole,
      shown: flag,
      letGo: struct({ n: whole, keyboard: text }),
      tendy: struct({ n: whole, stands: json }),
    }),
  ];
  const client = fakeClient({
    live: [],
    reachable: true,
    stream: [],
    script: {
      "overlay.here": (input) => {
        heard.push(input);
        const read = decodeWith(builds[0] ?? overlayHere, input);
        return read.kind === "refused"
          ? failed(400, "invalid", read.why)
          : answered({ changes: 1 });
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
    async () => null,
  );
  const again = async () => {
    clock.advance(HERE_AGAIN_MS);
    await settle();
  };
  await settle();
  await again();
  await again();
  const { captures: _, ...keyboard } = here(0);
  expect(heard).toEqual([here(0), keyboard, { changes: 0, shown: true }]);

  builds = builds.slice(1);
  client.reaches(false);
  release();
  await settle();
  client.reaches(true);
  await again();
  await again();
  expect(heard.slice(3)).toEqual([here(0), keyboard]);
  leave();
});

test("told how many times the screen recording setting changed, the page hears whether a change was of it, and from a daemon that does not count them every change may be", async () => {
  const clock = manualClock(FAKE_START);
  const of: string[] = [];
  let answer: object = { changes: 1, captures: 1 };
  const client = fakeClient({
    live: [],
    reachable: true,
    stream: [],
    script: { "overlay.here": () => answered(answer) },
  });
  let release = client.holds();
  const leave = stayHere(
    client.call,
    clock,
    fakeVisibility(),
    (changed) => void of.push(changed),
    async () => "elsewhere",
    async () => null,
  );
  for (const next of [
    { changes: 1, captures: 1 },
    { changes: 2, captures: 1 },
    { changes: 3, captures: 2 },
    // A replacement daemon can have counted the same number of changes overall.
    { changes: 3, captures: 1 },
    { changes: 3, captures: 1 },
    { changes: 4 },
  ]) {
    answer = next;
    release();
    release = client.holds();
    await settle();
  }
  expect(of).toEqual([
    "captures",
    "others",
    "captures",
    "captures",
    "captures",
  ]);
  leave();
});

test("told how to draw Home's Tendy, the page draws it so, and says on its next call that it did and where it then stands; a telling it carried out already is not done again", async () => {
  const { answers, told, drawn } = bench();
  await answers(1, null, { n: 1, drawn: "hidden" });
  await answers(1, null, { n: 1, drawn: "hidden" });
  await answers(1, null, { n: 2, drawn: "shown" });
  expect([told(), drawn()]).toEqual([
    [
      here(0),
      here(1, true, NOT_ASKED, { n: 1, stands: CORNER }),
      here(1, true, NOT_ASKED, { n: 1, stands: CORNER }),
      here(1, true, NOT_ASKED, { n: 2, stands: CORNER }),
    ],
    ["hidden", "shown"],
  ]);
});

test("a page that has not drawn it in time says it did, with no place, and one that lost the daemon starts over as never told", async () => {
  const { clock, client, answers, told } = bench({
    draws: () => new Promise(() => {}),
  });
  await answers(1, null, { n: 1, drawn: "hidden" });
  clock.advance(PAGE_ANSWERS_WITHIN_MS);
  await settle();
  client.reaches(false);
  await answers(1);
  client.reaches(true);
  clock.advance(HERE_AGAIN_MS);
  await settle();
  expect(told()).toEqual([
    here(0),
    here(1, true, NOT_ASKED, { n: 1, stands: null }),
    here(0),
  ]);
});

test("asked to let the keyboard go and told how to draw Home's Tendy at once, the page does both and says both on its next call", async () => {
  const { answers, told, drawn } = bench();
  await answers(1, 3, { n: 1, drawn: "hidden" });
  expect([told().at(-1), drawn()]).toEqual([
    here(1, true, { n: 3, keyboard: "elsewhere" }, { n: 1, stands: CORNER }),
    ["hidden"],
  ]);
});

test("a page that loses the daemon shows Home's Tendy again if it hid it, and one that never hid it draws nothing", async () => {
  const hid = bench();
  await hid.answers(1, null, { n: 1, drawn: "hidden" });
  hid.client.reaches(false);
  await hid.answers(1);
  const never = bench();
  await never.answers(1);
  never.client.reaches(false);
  await never.answers(1);
  expect([hid.drawn(), never.drawn()]).toEqual([["hidden", "shown"], []]);
});
