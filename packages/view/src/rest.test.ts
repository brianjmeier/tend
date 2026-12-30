import { expect, test } from "bun:test";

import {
  TendyId,
  ToolkitId,
  type ListenerOf,
  type TendyHolds,
  type WorkState,
} from "../../protocol/src/index";
import { backyardsFixture, fixture, FIXTURE_NOW } from "./fake";
import { tendyRowOf } from "./fill";
import type { Data, Rest } from "./index";

const OTTER = TendyId.spelled("t-dusk-otter");
const HERON = TendyId.spelled("t-quiet-heron");

const REED = TendyId.spelled("t-reed");
const PALE_RUSH = TendyId.spelled("t-pale-rush");
const SAFETY_RULES = ToolkitId.spelled("safety-rules");

const HOUR_MS = 3_600_000;

const standing = (
  data: Data,
  tendy: TendyId,
  state: WorkState,
  quietFor: number,
): Data => ({
  ...data,
  waiting: [],
  asks: data.asks.filter((ask) => ask.from !== tendy),
  tendies: data.tendies.map((one) =>
    one.id === tendy
      ? {
          ...one,
          state,
          activeAt: new Date(FIXTURE_NOW - quietFor).toISOString(),
        }
      : one,
  ),
});

const restOf = (data: Data, tendy: TendyId): Rest | null =>
  tendyRowOf(data, FIXTURE_NOW, tendy)!.rest;

const restAs = (state: WorkState): Rest | null =>
  restOf(standing(fixture(), OTTER, state, 13 * HOUR_MS), OTTER);

test("a Tendy at rest says what it waits for, in the daemon's own words", () => {
  expect([
    restAs({ kind: "waits", forStep: "Fern" }),
    restAs({ kind: "moving", to: "devbox" }),
    restAs({ kind: "stoppedByDaemon", revival: { kind: "untried" } }),
  ]).toEqual([
    { kind: "reason", words: "waits for Fern" },
    { kind: "reason", words: "moving to devbox" },
    { kind: "reason", words: "interrupted by a restart" },
  ]);
});

test("a Tendy at rest with nothing to wait for says how long it has been idle", () => {
  expect(restAs({ kind: "idle" })).toEqual({
    kind: "nothing",
    words: "idle 13h",
    quietFor: 13 * HOUR_MS,
  });
});

test("a Tendy at work is not at rest", () => {
  expect(
    restAs({ kind: "working", verb: "working", silentFor: null }),
  ).toBeNull();
});

test("a Tendy that waits on the person, or was not revived, is told by its own words and not as a rest", () => {
  const data = fixture();
  const wren = TendyId.spelled("t-tidal-wren");
  expect([
    restOf(data, wren),
    restAs({
      kind: "stoppedByDaemon",
      revival: { kind: "refused", why: "no seat" },
    }),
  ]).toEqual([null, null]);
});

test("Home, a Backyard and a garden with a Tendy inside are never said to wait for nothing", () => {
  const data = backyardsFixture();
  const quiet = data.tendies
    .filter(
      (one) =>
        one.parent === null ||
        data.tendies.some(
          (inside) => inside.parent === one.id && inside.helping === null,
        ),
    )
    .map((one) =>
      restOf(standing(data, one.id, { kind: "idle" }, HOUR_MS), one.id),
    );
  expect(quiet.length).toBeGreaterThan(2);
  expect(quiet.filter((one) => one?.kind === "nothing")).toEqual([]);
  const heron = standing(fixture(), HERON, { kind: "idle" }, HOUR_MS);
  expect(restOf(heron, HERON)).toBeNull();
});

test("a garden Tend keeps, and a helper, are never said to wait for nothing: neither is the person's to archive", () => {
  const data = standing(fixture(), OTTER, { kind: "idle" }, HOUR_MS);
  const as = (change: Partial<Data["tendies"][number]>): Data => ({
    ...data,
    tendies: data.tendies.map((one) =>
      one.id === OTTER ? { ...one, ...change } : one,
    ),
  });
  expect([
    restOf(as({ kept: { kind: "settings" } }), OTTER),
    restOf(as({ helping: SAFETY_RULES }), OTTER),
  ]).toEqual([null, null]);
});

test("a Tendy whose helper is at work is not said to wait for nothing until the helper rests", () => {
  const helped = (state: WorkState): Data => {
    const data = standing(fixture(), REED, { kind: "idle" }, HOUR_MS);
    return standing(data, PALE_RUSH, state, 0);
  };
  expect([
    restOf(helped({ kind: "working", verb: "judging", silentFor: null }), REED),
    restOf(helped({ kind: "idle" }), REED)?.words,
  ]).toEqual([null, "idle 1h"]);
});

test("a Tendy asked to move to another garden waits on that answer, which its row already says", () => {
  const data = standing(fixture(), OTTER, { kind: "idle" }, HOUR_MS);
  const moss = TendyId.spelled("t-moss");
  const moving: Data = {
    ...data,
    moves: [
      {
        id: "move-1",
        by: { kind: "person" },
        asker: "you",
        tendy: OTTER,
        name: "Willow",
        from: moss,
        to: HERON,
        about: "",
        why: "It fits there.",
        at: new Date(FIXTURE_NOW).toISOString(),
        changes: [],
        above: { from: [], to: [] },
        due: new Date(FIXTURE_NOW + HOUR_MS).toISOString(),
        waiting: [moss],
      },
    ],
  };
  expect(restOf(moving, OTTER)).toBeNull();
});

test("a Tendy that keeps a listener of its own running rests on it, and one whose listeners are off, or only its role's or a toolkit's, does not", () => {
  const listening = (of: ListenerOf, looking: TendyHolds["looking"]): Data => {
    const data = standing(fixture(), OTTER, { kind: "idle" }, HOUR_MS);
    const holds: TendyHolds = {
      toolkits: [],
      listeners: [
        { of, every: 60_000, looked: null, acted: null, failed: null },
      ],
      looking,
    };
    return {
      ...data,
      tendies: data.tendies.map((one) =>
        one.id === OTTER ? { ...one, holds } : one,
      ),
    };
  };
  const written = { kind: "written", id: "main-moved" } as const;
  const words = (data: Data) => restOf(data, OTTER)?.words;
  expect([
    words(listening(written, { kind: "looks" })),
    words(listening(written, { kind: "stopped", garden: OTTER })),
    words(listening({ kind: "role", id: "main-moved" }, { kind: "looks" })),
  ]).toEqual(["keeps watch with main-moved", "idle 1h", "idle 1h"]);
});
