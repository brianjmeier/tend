import { expect, test } from "bun:test";

import { TendyId, type WorkState } from "../../protocol/src/index";
import { backyardsFixture, fixture, FIXTURE_NOW } from "./fake";
import { tendyRowOf } from "./fill";
import type { Data, Rest } from "./index";

const OTTER = TendyId.spelled("t-dusk-otter");
const HERON = TendyId.spelled("t-quiet-heron");

const HOUR_MS = 3_600_000;

const standing = (
  data: Data,
  tendy: TendyId,
  state: WorkState,
  quietFor: number,
): Data => ({
  ...data,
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
