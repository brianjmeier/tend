import { expect, test } from "bun:test";

import { TendyId } from "../../../../packages/protocol/src/index";
import { ListenerId } from "../../../../packages/tend/src/ids";
import { fakeWorld, FAKE_START } from "../../../../packages/world/src/fake";
import { openWriter } from "../state/index";
import { partKey } from "./stores";
import {
  writtenBy,
  writtenPart,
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

test("written listener paths are shared between revisions but replacements and removals are live", async () => {
  const opened = await openWriter(
    fakeWorld(FAKE_START).world,
    "/test/written",
    "listeners",
  );
  if (opened.kind !== "opened") throw new Error(opened.kind);
  const { writer } = opened;
  const owner = TendyId.spelled("t-fern");
  const other = TendyId.spelled("t-fern-2");
  const id = ListenerId.spelled("look");
  const key = writtenPart(owner, id);
  const source = { every: 1000, when: "old", then: "then" };
  const original = await writer.commit(
    () =>
      new Map([
        [key, source],
        [writtenPart(other, id), source],
        [partKey(["listeners", "written", owner, "nested", "ignored"]), source],
      ]),
  );
  expect(writtenBy(original, owner)).toEqual([{ id, ...source }]);
  const replaced = await writer.commit(
    () => new Map([[key, { ...source, when: "new" }]]),
  );
  expect(replaced.keys()).toBe(original.keys());
  expect(writtenBy(replaced, owner)).toEqual([{ id, ...source, when: "new" }]);
  expect(writtenBy(original, owner)).toEqual([{ id, ...source }]);
  const removed = await writer.commit(() => new Map([[key, null]]));
  expect(writtenBy(removed, owner)).toEqual([]);
  expect(writtenBy(removed, other)).toEqual([{ id, ...source }]);
  await writer.close();
});
