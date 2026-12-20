import { expect, test } from "bun:test";

import {
  stateAsWrittenFor,
  QUIET_SINCE_SDK,
  STALLS_SINCE_SDK,
} from "./written";

const QUIET = { kind: "working", verb: "working", silentFor: 18 * 60_000 };

const WORKING = { kind: "working", verb: "reading", silentFor: null };

const MISSED = {
  kind: "missed",
  owes: "garden.leaveResult",
  owedTo: null,
  failure: "it went idle again with no result after its reminder",
  at: "2026-12-17T09:00:00.000Z",
};

test("a listener reads a peer's state as the SDK it was written for said it: a quiet turn stalled before quiet turns read as working, and a Tendy stalled on its result idle before stalls", () => {
  const read = (sdk: number) =>
    [QUIET, WORKING, MISSED].map(stateAsWrittenFor(sdk));
  expect([
    read(STALLS_SINCE_SDK - 1),
    read(QUIET_SINCE_SDK - 1),
    read(QUIET_SINCE_SDK),
  ]).toEqual([
    [
      { kind: "stalled", silentFor: 18 * 60_000 },
      { kind: "working", verb: "reading" },
      { kind: "idle" },
    ],
    [
      { kind: "stalled", silentFor: 18 * 60_000 },
      { kind: "working", verb: "reading" },
      MISSED,
    ],
    [QUIET, WORKING, MISSED],
  ]);
});
