import { describe, expect, test } from "bun:test"

import {
  activateTab,
  adjustDivider,
  admitNewcomers,
  firstTilePath,
  flattenToColumns,
  gatherToOneTile,
  isPureBoardShape,
  moveTab,
  parseWorkspaceTree,
  pruneDeparted,
  reorderFlatTree,
  splitTileAt,
  TILE_MIN_HEIGHT,
  TILE_MIN_WIDTH,
  tileAtPath,
  tilePathContaining,
  treeTabs,
  type WorkspaceTree,
} from "./workspace-layout"

const one = () => 1
const wide = (id: string) => (id.startsWith("w") ? 1.5 : 1)

const flat = (...ids: string[]): WorkspaceTree =>
  flattenToColumns(ids, one) as WorkspaceTree

describe("flattening and gathering", () => {
  test("the Board is a root row of one-tab tiles, ratios from the earned law", () => {
    const tree = flattenToColumns(["a", "w1", "b"], wide)
    expect(tree).toEqual({
      kind: "split",
      direction: "row",
      children: [
        { node: { kind: "tile", tabs: ["a"], active: "a" }, ratio: 1 },
        { node: { kind: "tile", tabs: ["w1"], active: "w1" }, ratio: 1.5 },
        { node: { kind: "tile", tabs: ["b"], active: "b" }, ratio: 1 },
      ],
    })
    expect(isPureBoardShape(tree!)).toBe(true)
  })

  test("one context is one tile; none is no tree", () => {
    expect(flattenToColumns(["a"], one)).toEqual({
      kind: "tile",
      tabs: ["a"],
      active: "a",
    })
    expect(flattenToColumns([], one)).toBeNull()
  })

  test("gathering is one tile with every context, the standing one in front", () => {
    expect(gatherToOneTile(["a", "b", "c"], "b")).toEqual({
      kind: "tile",
      tabs: ["a", "b", "c"],
      active: "b",
    })
    expect(gatherToOneTile(["a", "b"], "gone")).toEqual({
      kind: "tile",
      tabs: ["a", "b"],
      active: "a",
    })
    expect(gatherToOneTile([], null)).toBeNull()
    expect(isPureBoardShape(gatherToOneTile(["a", "b"], null)!)).toBe(false)
  })
})

describe("reading the tree", () => {
  const tree = (): WorkspaceTree => ({
    kind: "split",
    direction: "row",
    children: [
      { node: { kind: "tile", tabs: ["a", "b"], active: "a" }, ratio: 1 },
      {
        node: {
          kind: "split",
          direction: "column",
          children: [
            { node: { kind: "tile", tabs: ["c"], active: "c" }, ratio: 1 },
            { node: { kind: "tile", tabs: ["d"], active: "d" }, ratio: 2 },
          ],
        },
        ratio: 1,
      },
    ],
  })

  test("tabs read depth-first", () => {
    expect(treeTabs(tree())).toEqual(["a", "b", "c", "d"])
  })

  test("paths find tiles, and tabs find their tile's path", () => {
    expect(firstTilePath(tree())).toEqual([0])
    expect(tileAtPath(tree(), [1, 1])).toEqual({
      kind: "tile",
      tabs: ["d"],
      active: "d",
    })
    expect(tileAtPath(tree(), [9])).toBeNull()
    expect(tilePathContaining(tree(), "d")).toEqual([1, 1])
    expect(tilePathContaining(tree(), "gone")).toBeNull()
  })
})

describe("splitting a tile by the edge the hand chose", () => {
  const size = { width: 1200, height: 800 }

  test("a tab dropped on the right edge takes the right half", () => {
    /* Three columns, so the split nests: [a] dissolves, [b] stands, and
       [c] becomes a row of itself and the arrival. */
    const next = splitTileAt(flat("a", "b", "c"), "a", [2], "right", size)
    expect(next).toEqual({
      kind: "split",
      direction: "row",
      children: [
        { node: { kind: "tile", tabs: ["b"], active: "b" }, ratio: 1 },
        {
          node: {
            kind: "split",
            direction: "row",
            children: [
              { node: { kind: "tile", tabs: ["c"], active: "c" }, ratio: 1 },
              { node: { kind: "tile", tabs: ["a"], active: "a" }, ratio: 1 },
            ],
          },
          ratio: 1,
        },
      ],
    })
  })

  test("left and top put the arriving tab first; bottom splits downward", () => {
    const left = splitTileAt(
      { kind: "tile", tabs: ["a", "b"], active: "a" },
      "a",
      [],
      "left",
      size,
    )
    expect(left).toEqual({
      kind: "split",
      direction: "row",
      children: [
        { node: { kind: "tile", tabs: ["a"], active: "a" }, ratio: 1 },
        { node: { kind: "tile", tabs: ["b"], active: "b" }, ratio: 1 },
      ],
    })
    const bottom = splitTileAt(
      { kind: "tile", tabs: ["a", "b"], active: "a" },
      "b",
      [],
      "bottom",
      size,
    )
    expect(bottom).toEqual({
      kind: "split",
      direction: "column",
      children: [
        { node: { kind: "tile", tabs: ["a"], active: "a" }, ratio: 1 },
        { node: { kind: "tile", tabs: ["b"], active: "b" }, ratio: 1 },
      ],
    })
  })

  test("a source tile that kept nothing dissolves and its sibling absorbs", () => {
    const next = splitTileAt(flat("a", "b"), "a", [1], "left", size)
    /* The [a] tile dissolved; the split over [b] took its place whole. */
    expect(next).toEqual({
      kind: "split",
      direction: "row",
      children: [
        { node: { kind: "tile", tabs: ["a"], active: "a" }, ratio: 1 },
        { node: { kind: "tile", tabs: ["b"], active: "b" }, ratio: 1 },
      ],
    })
  })

  test("the floor refuses a split whose children would come out too small", () => {
    const tree = flat("a", "b")
    expect(
      splitTileAt(tree, "a", [1], "right", {
        width: TILE_MIN_WIDTH * 2 - 1,
        height: 800,
      }),
    ).toBeNull()
    expect(
      splitTileAt(tree, "a", [1], "top", {
        width: 1200,
        height: TILE_MIN_HEIGHT * 2 - 1,
      }),
    ).toBeNull()
  })

  test("a tile cannot split its own only tab out of itself", () => {
    expect(splitTileAt(flat("a", "b"), "b", [1], "right", size)).toBeNull()
  })

  test("a tab the tree does not hold splits nothing", () => {
    expect(splitTileAt(flat("a", "b"), "gone", [0], "right", size)).toBeNull()
  })
})

describe("moving a tab into a tile, and along a bar", () => {
  test("a tab dropped on a tile's middle joins it and stands in front", () => {
    const tree: WorkspaceTree = {
      kind: "split",
      direction: "row",
      children: [
        { node: { kind: "tile", tabs: ["a"], active: "a" }, ratio: 1 },
        { node: { kind: "tile", tabs: ["b", "c"], active: "b" }, ratio: 1 },
      ],
    }
    const next = moveTab(tree, "a", [1])
    expect(treeTabs(next!)).toEqual(["b", "c", "a"])
    /* The [a] tile dissolved; the split kept one child and became it. */
    expect(next).toEqual({
      kind: "tile",
      tabs: ["b", "c", "a"],
      active: "a",
    })
  })

  test("beforeTabId places the tab in the bar — the bar's reorder", () => {
    const tree: WorkspaceTree = {
      kind: "tile",
      tabs: ["a", "b", "c"],
      active: "a",
    }
    expect(moveTab(tree, "c", [], "a")).toEqual({
      kind: "tile",
      tabs: ["c", "a", "b"],
      active: "c",
    })
  })

  test("a move that changes nothing is no edit", () => {
    const tree: WorkspaceTree = {
      kind: "tile",
      tabs: ["a", "b"],
      active: "b",
    }
    expect(moveTab(tree, "b", [])).toBe(tree)
  })
})

describe("the divider between two siblings", () => {
  const tree = (): WorkspaceTree => ({
    kind: "split",
    direction: "row",
    children: [
      { node: { kind: "tile", tabs: ["a"], active: "a" }, ratio: 1 },
      { node: { kind: "tile", tabs: ["b"], active: "b" }, ratio: 1 },
      { node: { kind: "tile", tabs: ["c"], active: "c" }, ratio: 2 },
    ],
  })

  test("a drag hands share from one side to the other", () => {
    const next = adjustDivider(tree(), [], 1, 0.5, 0.2)
    expect(next).toEqual({
      kind: "split",
      direction: "row",
      children: [
        { node: { kind: "tile", tabs: ["a"], active: "a" }, ratio: 1 },
        { node: { kind: "tile", tabs: ["b"], active: "b" }, ratio: 1.5 },
        { node: { kind: "tile", tabs: ["c"], active: "c" }, ratio: 1.5 },
      ],
    })
  })

  test("the floor clamps the drag; standing still is no edit", () => {
    const standing = tree()
    expect(adjustDivider(standing, [], 0, 0, 0.5)).toBe(standing)
    /* Dragging past the floor lands ON the floor: a keeps its minimum,
       b takes the rest of the pair. */
    expect(adjustDivider(standing, [], 0, -5, 0.5)).toEqual({
      kind: "split",
      direction: "row",
      children: [
        { node: { kind: "tile", tabs: ["a"], active: "a" }, ratio: 0.5 },
        { node: { kind: "tile", tabs: ["b"], active: "b" }, ratio: 1.5 },
        { node: { kind: "tile", tabs: ["c"], active: "c" }, ratio: 2 },
      ],
    })
    const next = adjustDivider(standing, [], 0, 5, 0.5)
    expect(next).toEqual({
      kind: "split",
      direction: "row",
      children: [
        { node: { kind: "tile", tabs: ["a"], active: "a" }, ratio: 1.5 },
        { node: { kind: "tile", tabs: ["b"], active: "b" }, ratio: 0.5 },
        { node: { kind: "tile", tabs: ["c"], active: "c" }, ratio: 2 },
      ],
    })
  })
})

describe("coverage: the tree and the board hold the same contexts", () => {
  test("a pure board admits a newcomer as a new column, ratio from the law", () => {
    const tree = flat("a", "b")
    if (tree.kind !== "split") throw new Error("two contexts must flatten")
    const next = admitNewcomers(tree, ["a", "b", "w2"], null, wide)
    expect(next).toEqual({
      kind: "split",
      direction: "row",
      children: [
        ...tree.children,
        { node: { kind: "tile", tabs: ["w2"], active: "w2" }, ratio: 1.5 },
      ],
    })
  })

  test("any other shape takes newcomers as inactive tabs of the active tile", () => {
    const tree: WorkspaceTree = {
      kind: "split",
      direction: "row",
      children: [
        { node: { kind: "tile", tabs: ["a", "b"], active: "a" }, ratio: 1 },
        { node: { kind: "tile", tabs: ["c"], active: "c" }, ratio: 1 },
      ],
    }
    const next = admitNewcomers(tree, ["a", "b", "c", "d"], "c", one)
    expect(tileAtPath(next, [1])?.tabs).toEqual(["c", "d"])
    expect(tileAtPath(next, [1])?.active).toBe("c")
    expect(tileAtPath(next, [0])?.tabs).toEqual(["a", "b"])
  })

  test("no newcomers is the same tree, reference-identical", () => {
    const tree = flat("a", "b")
    expect(admitNewcomers(tree, ["a", "b"], null, one)).toBe(tree)
  })

  test("departed contexts leave; an emptied tile dissolves; an emptied tree is gone", () => {
    const tree = flat("a", "b", "c")
    const next = pruneDeparted(tree, ["a", "c"])
    expect(treeTabs(next!)).toEqual(["a", "c"])

    const pair: WorkspaceTree = {
      kind: "split",
      direction: "row",
      children: [
        { node: { kind: "tile", tabs: ["a"], active: "a" }, ratio: 1 },
        { node: { kind: "tile", tabs: ["b", "c"], active: "c" }, ratio: 3 },
      ],
    }
    expect(pruneDeparted(pair, ["b"])).toEqual({
      kind: "tile",
      tabs: ["b"],
      active: "b",
    })
    expect(pruneDeparted(pair, [])).toBeNull()
  })

  test("a tile whose front tab departed stands its first remaining", () => {
    const next = pruneDeparted(
      { kind: "tile", tabs: ["a", "b"], active: "a" },
      ["b"],
    )
    expect(next).toEqual({ kind: "tile", tabs: ["b"], active: "b" })
  })
})

describe("the flat row's reorder", () => {
  test("a pure board permutes its columns to the handed order", () => {
    const next = reorderFlatTree(flat("a", "b", "c"), ["c", "a", "b"])
    expect(treeTabs(next)).toEqual(["c", "a", "b"])
  })

  test("a joined tree is not renumbered", () => {
    const tree: WorkspaceTree = {
      kind: "tile",
      tabs: ["a", "b"],
      active: "a",
    }
    expect(reorderFlatTree(tree, ["b", "a"])).toBe(tree)
  })
})

describe("the standing tab", () => {
  test("activation brings a tab to the front of its tile", () => {
    const tree: WorkspaceTree = {
      kind: "split",
      direction: "row",
      children: [
        { node: { kind: "tile", tabs: ["a"], active: "a" }, ratio: 1 },
        { node: { kind: "tile", tabs: ["b", "c"], active: "b" }, ratio: 1 },
      ],
    }
    const next = activateTab(tree, "c")
    expect(tileAtPath(next, [1])?.active).toBe("c")
    expect(activateTab(tree, "a")).toBe(tree)
  })
})

describe("the document's shape at read time", () => {
  test("a well-formed tree round-trips", () => {
    const tree = flat("a", "b")
    expect(parseWorkspaceTree(JSON.parse(JSON.stringify(tree)))).toEqual(tree)
  })

  test("anything off the shape is no tree: bad direction, one child, empty tabs, stray active, bad ratio", () => {
    expect(parseWorkspaceTree({ kind: "tile", tabs: [], active: "" })).toBeUndefined()
    expect(
      parseWorkspaceTree({ kind: "tile", tabs: ["a"], active: "gone" }),
    ).toBeUndefined()
    expect(
      parseWorkspaceTree({
        kind: "split",
        direction: "diagonal",
        children: [
          { node: { kind: "tile", tabs: ["a"], active: "a" }, ratio: 1 },
          { node: { kind: "tile", tabs: ["b"], active: "b" }, ratio: 1 },
        ],
      }),
    ).toBeUndefined()
    expect(
      parseWorkspaceTree({
        kind: "split",
        direction: "row",
        children: [{ node: { kind: "tile", tabs: ["a"], active: "a" }, ratio: 1 }],
      }),
    ).toBeUndefined()
    expect(
      parseWorkspaceTree({
        kind: "split",
        direction: "row",
        children: [
          { node: { kind: "tile", tabs: ["a"], active: "a" }, ratio: 1 },
          { node: { kind: "tile", tabs: ["b"], active: "b" }, ratio: Number.NaN },
        ],
      }),
    ).toBeUndefined()
    expect(parseWorkspaceTree("tree")).toBeUndefined()
    expect(parseWorkspaceTree(null)).toBeUndefined()
  })
})
