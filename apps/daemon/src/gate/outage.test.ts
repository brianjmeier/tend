import { describe, expect, test } from "bun:test";

import { TendyId, ToolkitId } from "../../../../packages/protocol/src/index";
import type { Ruled } from "../../../../packages/tend/src/ports";
import { manualClock } from "../../../../packages/world/src/fake";
import { outageGroups, outages, type HeldOutage } from "./outage";

const SAFETY = ToolkitId.spelled("safety-rules");

const unjudged = (reason: string): readonly Ruled[] => [
  {
    by: SAFETY,
    ruling: { kind: "review", answer: { kind: "unjudged", reason } },
  },
];

const judged: readonly Ruled[] = [
  {
    by: SAFETY,
    ruling: {
      kind: "review",
      answer: { kind: "refuse", reason: "It deletes the shelf." },
    },
  },
];

const ruledByRules: readonly Ruled[] = [
  {
    by: SAFETY,
    ruling: { kind: "allow", reason: "allowed by ls *", words: null },
  },
];

const DOWN =
  "No reviewer could be started, so the call is refused: the program fern is turned off.";

const SILENT =
  "Its reviewer Moss did not answer within 40 s, so the call is refused.";

const WREN = TendyId.spelled("t-wren");

const FINCH = TendyId.spelled("t-finch");

const ORCHARD = TendyId.spelled("t-orchard");

const MEADOW = TendyId.spelled("t-meadow");

const NAMES = new Map([
  [ORCHARD, "Orchard"],
  [MEADOW, "Meadow"],
]);

const HERON = TendyId.spelled("t-heron");

const GARDENS = new Map([
  [WREN, ORCHARD],
  [FINCH, ORCHARD],
  [HERON, MEADOW],
]);

const watching = (clock: ReturnType<typeof manualClock>) =>
  outages(clock, {
    gardenOf: (subject) => GARDENS.get(subject) ?? subject,
    isSafety: (toolkit) => toolkit === SAFETY,
  });

const reviewing = (): boolean => true;

const PROGRAMS = new Map([[ORCHARD, "pi-reviewer"]]);

const said = (held: readonly HeldOutage[], machine: string) =>
  outageGroups(held, {
    garden: (garden) => NAMES.get(garden) ?? garden,
    program: (garden) => PROGRAMS.get(garden) ?? null,
    machine,
  });

describe("Safety's reviewer outage in a garden on a machine", () => {
  test("a check the review does not judge is trouble naming, once, the garden whose reviewer could not answer, the machine, the program its reviewer runs on and the cause, counted from the first for every Tendy of the garden, and the newest cause is the one said", () => {
    const clock = manualClock(1_000);
    const watched = watching(clock);
    watched.heard(WREN, unjudged(DOWN));
    clock.advance(5_000);
    watched.heard(FINCH, unjudged(SILENT));
    expect(said(watched.now(reviewing), "the machine you sit at")).toEqual([
      {
        kind: "safety",
        reason: "not judged",
        subject:
          "Safety's reviewer for Orchard on the machine you sit at, which runs on pi-reviewer",
        words: `Safety could not judge a call: ${SILENT}`,
        count: 2,
        firstSeen: 1_000,
        lastSeen: 6_000,
      },
    ]);
  });

  test("a call the rules alone looked at, with no reviewer asked, is no trouble", () => {
    const watched = watching(manualClock(1_000));
    watched.heard(WREN, unjudged(""));
    expect(watched.now(reviewing)).toEqual([]);
  });

  test("a check the review judges clears it, and a later one not judged starts it again from that check", () => {
    const clock = manualClock(1_000);
    const watched = watching(clock);
    watched.heard(WREN, unjudged(DOWN));
    watched.heard(WREN, judged);
    const cleared = watched.now(reviewing);
    clock.advance(60_000);
    watched.heard(WREN, unjudged(SILENT));
    expect([
      cleared,
      watched
        .now(reviewing)
        .map((one) => [one.outage.count, one.outage.firstSeen]),
    ]).toEqual([[], [[1, 61_000]]]);
  });

  test("a check judged in another garden leaves this garden's trouble as it is", () => {
    const watched = watching(manualClock(1_000));
    watched.heard(HERON, unjudged(DOWN));
    watched.heard(WREN, judged);
    expect(
      said(watched.now(reviewing), "oakbank").map((group) => group.subject),
    ).toEqual(["Safety's reviewer for Meadow on oakbank"]);
  });

  test("a garden whose Safety is turned off, or that has no reviewer any more, has no trouble, and none comes back when it reviews again", () => {
    const watched = watching(manualClock(1_000));
    watched.heard(WREN, unjudged(DOWN));
    watched.heard(HERON, unjudged(SILENT));
    const off = watched.now((subject) => subject !== WREN);
    expect([
      off.map((one) => one.garden),
      watched.now(reviewing).map((one) => one.garden),
    ]).toEqual([[MEADOW], [MEADOW]]);
  });

  test("a call the rules decide alone, with no review, neither starts nor clears it", () => {
    const watched = watching(manualClock(1_000));
    watched.heard(WREN, ruledByRules);
    const before = watched.now(reviewing);
    watched.heard(WREN, unjudged(DOWN));
    watched.heard(WREN, ruledByRules);
    expect([
      before,
      watched.now(reviewing).map((one) => one.outage.count),
    ]).toEqual([[], [1]]);
  });

  test("a review answered by a toolkit other than Safety's neither starts nor clears it", () => {
    const other = ToolkitId.spelled("shelf-watch");
    const watched = watching(manualClock(1_000));
    watched.heard(WREN, [
      {
        by: other,
        ruling: { kind: "review", answer: { kind: "unjudged", reason: DOWN } },
      },
    ]);
    const before = watched.now(reviewing);
    watched.heard(WREN, unjudged(DOWN));
    watched.heard(WREN, [
      {
        by: other,
        ruling: {
          kind: "review",
          answer: { kind: "allow", reason: "fine", words: null },
        },
      },
    ]);
    expect([
      before,
      watched.now(reviewing).map((one) => one.outage.count),
    ]).toEqual([[], [1]]);
  });
});
