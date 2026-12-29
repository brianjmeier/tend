import { describe, expect, test } from "bun:test";

import {
  CallId,
  TendyId,
  ToolkitId,
  type WaitingCall,
  type WorkState,
} from "../../protocol/src/index";
import {
  BACKYARD,
  fixture,
  FIXTURE_NOW,
  leftBehindFixture,
  planted,
  snoozedFixture,
  wokenIn,
} from "./fake";
import { gardenFactsOf, gardenTreeOf, tendiesWords } from "./fill";
import { homeOf, type Data, type Tendy } from "./index";
import { EVERY_CALL, offeredBy } from "./offered";
import { paletteView } from "./palette";
import { NO_PALETTE_HISTORY } from "./palette-history";

const JUNIPER = TendyId.spelled("t-juniper");
const MOSS = TendyId.spelled("t-moss");
const QUIET_HERON = TendyId.spelled("t-quiet-heron");

const onlyYard = (data: Data, change: (yard: Tendy) => Tendy): Data => ({
  ...data,
  tendies: data.tendies.map((one) => (one.id === BACKYARD ? change(one) : one)),
});

const heldCall = (refused: WaitingCall["refused"]): WaitingCall => ({
  ...fixture().waiting[0]!,
  about: { kind: "tendy", tendy: BACKYARD },
  refused,
});

const jumps = (data: Data, query: string) =>
  paletteView(query, {
    data,
    home: homeOf(data)!,
    onScreen: JUNIPER,
    history: NO_PALETTE_HISTORY,
    archived: [],
    now: FIXTURE_NOW,
    offered: offeredBy(EVERY_CALL),
    arrange: { split: true, window: true },
    moves: null,
    settings: [],
  }).sections.flatMap((section) => section.rows);

/** Where a person meets the Backyard: the shelf, the palette and its terminals, and what the counts add up to. */
const places = (data: Data) => {
  const others = data.tendies.filter(
    (one) => one.id !== JUNIPER && one.id !== BACKYARD && one.helping === null,
  ).length;
  const count = (words: string | undefined) =>
    words === tendiesWords(others + 1);
  return {
    shelf: gardenTreeOf(data, FIXTURE_NOW)!.backyards.length === 1,
    palette: jumps(data, "Backyard").some(
      (row) => row.id === `tendy-${BACKYARD}`,
    ),
    terminals: jumps(data, "terminal backyard").some(
      (row) => row.id === `terminal-${BACKYARD}`,
    ),
    paletteCount: count(jumps(data, "").find((row) => row.id === "home")?.sub),
    headCount: count(
      gardenFactsOf({ kind: "home" }, data, FIXTURE_NOW).header.facts[0],
    ),
  };
};

const AT = "2026-11-11T11:00:00.000Z";

const NOT_IDLE: readonly WorkState[] = [
  { kind: "working", verb: "working", silentFor: null },
  {
    kind: "missed",
    owes: "a word",
    owedTo: "Juniper",
    failure: "quiet",
    at: AT,
  },
  { kind: "waitingOnYou", ask: CallId.spelled("ask-gone"), since: AT },
  { kind: "waits", forStep: "a build" },
  { kind: "held", until: { kind: "checking" } },
  { kind: "stoppedByDaemon", revival: { kind: "untried" } },
  { kind: "moving", to: "devbox" },
  { kind: "chooses", to: "devbox" },
];

const EVERYWHERE = {
  shelf: true,
  palette: true,
  terminals: true,
  paletteCount: true,
  headCount: true,
};

const NOWHERE = {
  shelf: false,
  palette: false,
  terminals: false,
  paletteCount: false,
  headCount: false,
};

describe("a Backyard whose machine has no other garden", () => {
  test("shows nowhere while it is empty and idle", () => {
    expect(places(leftBehindFixture())).toEqual(NOWHERE);
  });

  const KEEPS: readonly (readonly [string, (data: Data) => Data])[] = [
    [
      "a garden asleep in it",
      (data) => ({
        ...data,
        tendies: data.tendies.map((one) =>
          one.id === QUIET_HERON ? { ...one, parent: BACKYARD } : one,
        ),
      }),
    ],
    [
      "a helper in it",
      (data) =>
        planted(data, [
          {
            ...data.tendies.find((one) => one.id === MOSS)!,
            id: TendyId.spelled("t-helper"),
            parent: BACKYARD,
            helping: ToolkitId.spelled("reviewers"),
          },
        ]),
    ],
    [
      "its own question",
      (data) => ({
        ...data,
        asks: [...data.asks, { ...fixture().asks[0]!, from: BACKYARD }],
      }),
    ],
    [
      "a call held for its machine",
      (data) => ({ ...data, waiting: [heldCall(null)] }),
    ],
    [
      "a call that was refused",
      (data) => ({
        ...data,
        waiting: [heldCall({ kind: { kind: "gone" }, why: "It has ended" })],
      }),
    ],
    ...NOT_IDLE.map((state): readonly [string, (data: Data) => Data] => [
      `the state ${state.kind}`,
      (data) => onlyYard(data, (yard) => ({ ...yard, state })),
    ]),
    [
      "another garden on its machine",
      (data) => ({
        ...data,
        tendies: data.tendies.map((one) =>
          one.id === MOSS ? { ...one, machine: "local" } : one,
        ),
      }),
    ],
  ];

  test.each(KEEPS)("shows everywhere with %s", (_, change) => {
    expect(places(change(leftBehindFixture()))).toEqual(EVERYWHERE);
  });

  test("shows everywhere beside a Home with no gardens yet, on its machine", () => {
    const woken = wokenIn(snoozedFixture());
    const data = {
      ...woken,
      asks: [],
      waiting: [],
      tendies: woken.tendies.filter((one) =>
        [JUNIPER, BACKYARD].includes(one.id),
      ),
    };
    expect(places(data)).toEqual(EVERYWHERE);
  });

  test("shows everywhere on the one machine a person has, empty or not", () => {
    expect([
      places(wokenIn(snoozedFixture())),
      places(snoozedFixture()),
    ]).toEqual([EVERYWHERE, EVERYWHERE]);
  });
});
