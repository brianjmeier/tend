import { expect, test } from "bun:test";

import type { RosterEntry, TendyId } from "tend";

import { RoleId } from "../../packages/protocol/src/index";

import { distanceOf } from "./focus";

const entry = (id: string, parent: string | null): RosterEntry => ({
  id: id as TendyId,
  name: id,
  role: RoleId.spelled("builder"),
  parent: parent as TendyId | null,
  machine: "mac" as never,
  worktree: null,
  state: { kind: "idle" },
  helping: null,
  reach: "all",
  kept: { kind: "none" },
  turns: 0,
  result: null,
  runsOn: null,
  snooze: { kind: "awake" },
  owing: "nothing",
  generation: 0,
  stall: null,
  restsOn: "nothing",
});

const tree = {
  entries: [
    entry("home", null),
    entry("a", "home"),
    entry("b", "home"),
    entry("a1", "a"),
    entry("a2", "a"),
    entry("b1", "b"),
  ],
};

const at = (from: string, to: string): number | null =>
  distanceOf(tree, from as TendyId, to as TendyId);

test("a garden is nearest itself, then the garden it stands in and its own Tendies, then those beside it, and Home reaches every garden", () => {
  expect([
    at("a1", "a1"),
    at("a1", "a"),
    at("a", "a1"),
    at("a1", "a2"),
    at("a1", "home"),
    at("a1", "b"),
    at("a1", "b1"),
  ]).toEqual([0, 1, 1, 2, 2, 3, 4]);
  expect(tree.entries.map((one) => at("home", one.id))).toEqual([
    0, 1, 1, 2, 2, 2,
  ]);
});

test("the distance is the same both ways, and a garden off the roster is at no distance", () => {
  const ids = tree.entries.map((one) => one.id);
  expect(
    ids.flatMap((one) =>
      ids.filter((other) => at(one, other) !== at(other, one)),
    ),
  ).toEqual([]);
  expect([at("a1", "gone"), at("gone", "a1")]).toEqual([null, null]);
});
