import { describe, expect, test } from "bun:test";

import { holds, moveBook, treeOf } from "./garden-tree";
import { decodeWith } from "./decode";
import { decodeGardenBoard } from "./garden-board";

const refuse = (detail: string): never => {
  throw new Error(detail);
};

const tendies = {
  id: "tendies",
  title: "Tendies",
  component: "tendies",
  source: { name: "garden.tendies", params: {} },
};

describe("a garden's board on the wire", () => {
  test("decodes a board's template and the proposals made to it, whoever proposed them", () => {
    const board = {
      template: { id: "garden", regions: [tendies] },
      places: [{ card: { kind: "region", region: "tendies" }, x: 40, y: 0 }],
      proposals: [
        {
          id: "p-2",
          edit: { kind: "add", region: { ...tendies, id: "more" } },
          by: { kind: "tendy", tendy: "t-a" },
          at: "2026-11-11T10:01:00.000Z",
        },
        {
          id: "p-3",
          edit: { kind: "remove", region: "more" },
          by: { kind: "person" },
          at: "2026-11-11T10:02:00.000Z",
        },
        {
          id: "p-4",
          edit: { kind: "remove", region: "tendies" },
          by: { kind: "role", role: "builder" },
          at: "2026-11-11T10:03:00.000Z",
        },
      ],
    };
    expect(decodeGardenBoard(structuredClone(board), "board", refuse)).toEqual(
      board as never,
    );
  });
});

describe("who may place a Tendy where", () => {
  const builder = { role: "builder" };
  const reviewer = { role: "reviewer" };
  const planted = [
    { id: "lead", parentId: null, ...builder },
    { id: "child", parentId: "lead", ...builder },
    { id: "reviewer", parentId: "lead", ...reviewer },
    { id: "stray", parentId: "unseen", ...reviewer },
    { id: "ping", parentId: "pong", ...builder },
    { id: "pong", parentId: "ping", ...builder },
  ];
  const tree = treeOf(planted, (id) => id === "gone");

  test("each Tendy's parent is the one saved, even one no Tendy here is, and a saved loop as it stands", () => {
    expect(
      ["lead", "child", "reviewer", "stray", "ping", "pong", "nobody"].map(
        tree.parentOf,
      ),
    ).toEqual([undefined, "lead", "lead", "unseen", "pong", "ping", undefined]);
  });

  test("each Tendy is held by its role", () => {
    expect(tree.roleOf("child")).toBe("builder");
    expect(tree.roleOf("reviewer")).toBe("reviewer");
    expect(tree.roleOf("nobody")).toBeUndefined();
    expect([tree.archived("gone"), tree.archived("lead")]).toEqual([
      true,
      false,
    ]);
  });
});

describe("which role holds a Tendy", () => {
  const tree = treeOf(
    [{ id: "lead", parentId: null, role: "builder" }],
    () => false,
  );

  test("a role holds the Tendies it holds, and no other role does", () => {
    expect(holds(tree, "builder", "lead")).toBe(true);
    expect(holds(tree, "reviewer", "lead")).toBe(false);
  });

  test("no role holds a Tendy the tree does not know", () => {
    expect(holds(tree, "builder", "unseen")).toBe(false);
  });

  test("of two Tendies sharing an id, the first is the one the tree knows", () => {
    const twice = treeOf(
      [
        { id: "lead", parentId: null, role: "builder" },
        { id: "lead", parentId: "other", role: "reviewer" },
      ],
      () => false,
    );
    expect([twice.roleOf("lead"), twice.parentOf("lead")]).toEqual([
      "builder",
      undefined,
    ]);
  });
});

describe("a garden's moves kept before a move named what it changes", () => {
  test("keep every settled move with its reason, and a waiting one waits naming no change and no gardens above, so it goes stale at agreement unless that still holds", () => {
    const asked = {
      id: "move-1",
      by: { kind: "tendy", tendy: "t-moss" },
      asker: "Moss",
      tendy: "t-fern",
      name: "Fern",
      from: "t-oak",
      to: "t-moss",
      about: "from Oak's garden into Moss's garden",
      why: "the seed beds are Moss's work now",
      at: "2026-12-06T12:00:00.000Z",
    };
    const book = {
      waiting: [
        {
          ...asked,
          id: "move-2",
          due: "2026-12-07T12:00:00.000Z",
          waiting: ["t-oak"],
        },
      ],
      kept: [
        {
          ...asked,
          settled: "2026-12-06T13:00:00.000Z",
          outcome: { kind: "landed" },
        },
      ],
    };
    expect(decodeWith(moveBook, book) as unknown).toEqual({
      kind: "decoded",
      value: {
        waiting: [
          {
            ...asked,
            id: "move-2",
            changes: [],
            above: { from: [], to: [] },
            due: "2026-12-07T12:00:00.000Z",
            waiting: ["t-oak"],
          },
        ],
        kept: [
          {
            ...asked,
            changes: [],
            settled: "2026-12-06T13:00:00.000Z",
            outcome: { kind: "landed" },
          },
        ],
      },
    });
  });
});
