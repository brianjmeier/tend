import { describe, expect, test } from "bun:test";

import { TendyId } from "../../../../../packages/protocol/src/index";
import { fixture } from "../../../../../packages/view/src/fake";
import { gardenTreeOf } from "../../../../../packages/view/src/fill";
import type {
  Activity,
  FaceState,
  TendyRowView,
} from "../../../../../packages/view/src/index";
import { STATE_WORD } from "../../kit/primitives";
import {
  leafLine,
  lookOf,
  ROW_STATE,
  stateWordsOf,
  type ListedLine,
} from "./lines";

const FACES: readonly FaceState[] = ["needs", "working", "idle"];

describe("a line's state", () => {
  test("its dot and its words read one table: a Tendy that is idle rests", () => {
    expect(ROW_STATE).toEqual({
      needs: "needs",
      working: "working",
      idle: "resting",
    });
    expect(FACES.map(stateWordsOf)).toEqual(
      FACES.map((face) => STATE_WORD[ROW_STATE[face]]),
    );
  });
});

describe("a leaf's look", () => {
  const tree = gardenTreeOf(fixture(), 0)!;
  const rows = new Map<string, TendyRowView>();
  const walk = (row: TendyRowView): void => {
    rows.set(row.id, row);
    row.started.forEach(walk);
  };
  tree.gardens.forEach(walk);
  const row = (id: string): TendyRowView => rows.get(id)!;
  const folded = (id: string, hides: readonly string[]): ListedLine => ({
    row: row(id),
    depth: 1,
    fold: "folded",
    hides: hides.map((one) => row(one)),
  });
  const doing =
    (working: readonly string[], stuck: readonly string[]) =>
    (one: TendyRowView): Activity =>
      working.includes(one.id)
        ? "working"
        : stuck.includes(one.id)
          ? "stuck"
          : "resting";
  const none = new Set<TendyId>();

  test("waits on you comes before working, working before stuck, and stuck before rest", () => {
    const all = doing(["t-moss"], ["t-moss", "t-reed"]);
    expect([
      lookOf(
        leafLine(row("t-moss"), 1, []),
        new Set([TendyId.spelled("t-moss")]),
        all,
      ).look,
      lookOf(leafLine(row("t-moss"), 1, []), none, all).look,
      lookOf(leafLine(row("t-reed"), 1, []), none, all).look,
      lookOf(leafLine(row("t-dusk-otter"), 1, []), none, all).look,
    ]).toEqual(["waits", "working", "stuck", "resting"]);
  });

  test("a folded garden takes the most pressing look of what it hides, says whether that look is its own, and names who waits inside", () => {
    const calling = new Set([TendyId.spelled("t-calm-moth")]);
    const seen = lookOf(
      folded("t-quiet-heron", ["t-calm-moth"]),
      calling,
      doing(["t-quiet-heron"], []),
    );
    expect([seen.look, seen.own, seen.inside.map((one) => one.id)]).toEqual([
      "waits",
      false,
      [TendyId.spelled("t-calm-moth")],
    ]);
    const busy = lookOf(
      folded("t-quiet-heron", ["t-calm-moth"]),
      none,
      doing(["t-calm-moth"], []),
    );
    expect([busy.look, busy.own]).toEqual(["working", false]);
  });

  test("a Tendy on a machine out of reach never looks working: what it last did is not known", () => {
    const far = { ...row("t-moss"), heard: "last heard 10 min ago" };
    expect(lookOf(leafLine(far, 1, []), none, doing(["t-moss"], [])).look).toBe(
      "stuck",
    );
  });
});
