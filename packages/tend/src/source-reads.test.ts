import { describe, expect, test } from "bun:test";

import {
  AGAIN_GAP_MS,
  changedReadAt,
  heldAfter,
  LONGEST_WAIT_MS,
  mayReadAgain,
  nextReadAt,
  type HeldRead,
  type ReadOutcome,
} from "./source-reads";

const MINUTE = 60_000;
const START = Date.parse("2026-12-02T14:02:00Z");
const stamp = (ms: number): string => new Date(ms).toISOString();
const rows = { from: "Shed", items: ["Oil the shelf hinges"] };
const good: ReadOutcome = { kind: "read", value: rows };
const refused = (why: string): ReadOutcome => ({
  kind: "failed",
  why,
  rests: null,
});

const folded = (
  outcomes: readonly ReadOutcome[],
  every: number,
): readonly (readonly [HeldRead, number])[] => {
  const held: (readonly [HeldRead, number])[] = [];
  outcomes.reduce<{ readonly was: HeldRead | null; readonly at: number }>(
    ({ was, at }, outcome) => {
      const next = heldAfter(was, outcome, at);
      const due = nextReadAt(next, every, at);
      held.push([next, due]);
      return { was: next, at: due };
    },
    { was: null, at: START },
  );
  return held;
};

describe("what a source's reads leave held, and when it is read next", () => {
  test("a source not read yet is read one every after it was due", () => {
    expect(nextReadAt(null, MINUTE, START) - START).toBe(MINUTE);
  });

  test("a good read holds its rows with the time it was read, and the next read is one every later", () => {
    const [[held, due]] = folded([good], MINUTE) as [[HeldRead, number]];
    expect([held.read, due - START]).toEqual([
      { kind: "read", value: rows, at: stamp(START) },
      MINUTE,
    ]);
  });

  test("a failed read keeps the last rows with the time they were read, and says why and since when it could not read", () => {
    const held = folded(
      [good, refused("the Shed is shut"), refused("the Shed is still shut")],
      MINUTE,
    ).map(([one]) => one.read);
    expect(held.slice(1)).toEqual([
      {
        kind: "kept",
        value: rows,
        at: stamp(START),
        why: "the Shed is shut",
        since: stamp(START + MINUTE),
        rests: null,
      },
      {
        kind: "kept",
        value: rows,
        at: stamp(START),
        why: "the Shed is still shut",
        since: stamp(START + MINUTE),
        rests: null,
      },
    ]);
  });

  test("a source that never read says why and since when, with no rows", () => {
    const [[held]] = folded([refused("the Shed is shut")], MINUTE) as [
      [HeldRead, number],
    ];
    expect(held.read).toEqual({
      kind: "failed",
      why: "the Shed is shut",
      since: stamp(START),
      rests: null,
    });
  });

  test("each failure waits twice as long as the one before, up to 30 minutes, and a good read goes back to every", () => {
    const outcomes = [
      ...Array.from({ length: 7 }, () => refused("the Shed is shut")),
      good,
      refused("the Shed is shut"),
    ];
    const waits = folded(outcomes, MINUTE).map(
      ([held, due]) => due - held.tried,
    );
    expect([waits, LONGEST_WAIT_MS]).toEqual([
      [
        2 * MINUTE,
        4 * MINUTE,
        8 * MINUTE,
        16 * MINUTE,
        30 * MINUTE,
        30 * MINUTE,
        30 * MINUTE,
        MINUTE,
        2 * MINUTE,
      ],
      30 * MINUTE,
    ]);
  });

  test("a source read less often than every 30 minutes still waits at least its every after a failure", () => {
    const [[held, due]] = folded(
      [refused("the Shed is shut")],
      45 * MINUTE,
    ) as [[HeldRead, number]];
    expect(due - held.tried).toEqual(45 * MINUTE);
  });

  test("a failure that names a time to rest until is not read again before it, and says it", () => {
    const until = START + 50 * MINUTE;
    const held = heldAfter(
      null,
      { kind: "failed", why: "the Shed asked for quiet", rests: until },
      START,
    );
    expect([held.read, nextReadAt(held, MINUTE, START)]).toEqual([
      {
        kind: "failed",
        why: "the Shed asked for quiet",
        since: stamp(START),
        rests: stamp(until),
      },
      until,
    ]);
  });

  test("again reads now, except under a rest, which it names, and within a few seconds of the last read", () => {
    const resting = heldAfter(
      null,
      {
        kind: "failed",
        why: "the Shed asked for quiet",
        rests: START + MINUTE,
      },
      START,
    );
    const read = heldAfter(null, good, START);
    expect([
      mayReadAgain(null, START),
      mayReadAgain(resting, START + 10_000),
      mayReadAgain(resting, START + MINUTE),
      mayReadAgain(read, START + AGAIN_GAP_MS - 1),
      mayReadAgain(read, START + AGAIN_GAP_MS),
    ]).toEqual([
      { kind: "read" },
      { kind: "resting", until: stamp(START + MINUTE) },
      { kind: "read" },
      { kind: "soon", tried: stamp(START) },
      { kind: "read" },
    ]);
  });
});

describe("when a source is read for a change its toolkit kept", () => {
  const held = heldAfter(null, good, START);

  test("a second after the change, and never within five seconds of its last read", () => {
    const due = START + MINUTE;
    expect([
      changedReadAt(held, due, START + 2_000, 1),
      changedReadAt(held, due, START + 30_000, 1),
    ]).toEqual([START + 5_000, START + 31_000]);
  });

  test("four times a second at most over all the boards that show it, and never when none does", () => {
    const due = START + MINUTE;
    const soon = (sharing: number) =>
      changedReadAt(held, due, START + 2_000, sharing);
    expect([soon(0), soon(20), soon(100), soon(400)]).toEqual([
      null,
      START + 5_000,
      START + 25_000,
      null,
    ]);
  });

  test("on its own clock when that comes first, when nothing read yet, and while its reads fail", () => {
    const failing = heldAfter(
      held,
      { kind: "failed", why: "", rests: null },
      START,
    );
    expect([
      changedReadAt(held, START + 30_500, START + 30_000, 1),
      changedReadAt(null, START + MINUTE, START, 1),
      changedReadAt(failing, START + 2 * MINUTE, START + 30_000, 1),
    ]).toEqual([null, null, null]);
  });
});
