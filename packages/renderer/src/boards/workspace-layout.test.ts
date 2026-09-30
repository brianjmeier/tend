import { describe, expect, test } from "bun:test"

import {
  activateTab,
  adjustDivider,
  closeOtherTabs,
  closeTabsRightOf,
  closeTab,
  closeTile,
  equalizeSplit,
  firstTilePath,
  neighbourTab,
  parseWorkspaceTree,
  placeTab,
  pruneDeparted,
  replaceActiveTab,
  splitTileAt,
  splitTileWith,
  TILE_MIN_HEIGHT,
  TILE_MIN_WIDTH,
  tileAtPath,
  tilePathContaining,
  tilePaths,
  treeTabs,
  unplacedStationIds,
  type WorkspaceTree,
} from "./workspace-layout"

/* A hand-authored row of one-tab tiles — the shape a few splits build
   when each station is carried to an edge of its own. */
const row = (...ids: string[]): WorkspaceTree =>
  ids.length === 1
    ? { kind: "tile", tabs: [ids[0]!], active: ids[0]! }
    : {
        kind: "split",
        direction: "row",
        children: ids.map((id) => ({
          node: { kind: "tile", tabs: [id], active: id },
          ratio: 1,
        })),
      }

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

describe("the picker's reading of placement", () => {
  const tree: WorkspaceTree = {
    kind: "tile",
    tabs: ["a", "b"],
    active: "a",
  }

  test("unplaced stations are the live ids the tree holds nowhere", () => {
    expect(unplacedStationIds(["a", "b", "c"], tree)).toEqual(["c"])
    expect(unplacedStationIds(["b"], tree)).toEqual([])
  })

  test("an empty workspace holds nothing; everything waits in the picker", () => {
    expect(unplacedStationIds(["a", "b"], null)).toEqual(["a", "b"])
  })
})

describe("placing a tab from the picker or the hand", () => {
  test("an unplaced station joins the tile, last in the bar", () => {
    const tree = row("a", "b")
    const next = placeTab(tree, "c", [0])
    expect(next).not.toBeNull()
    expect(tileAtPath(next!, [0])?.tabs).toEqual(["a", "c"])
    expect(tileAtPath(next!, [0])?.active).toBe("c")
  })

  test("a tab dropped on a tile's middle joins it and stands in front", () => {
    const tree: WorkspaceTree = {
      kind: "split",
      direction: "row",
      children: [
        { node: { kind: "tile", tabs: ["a"], active: "a" }, ratio: 1 },
        { node: { kind: "tile", tabs: ["b", "c"], active: "b" }, ratio: 1 },
      ],
    }
    const next = placeTab(tree, "a", [1])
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
    expect(placeTab(tree, "c", [], "a")).toEqual({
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
    expect(placeTab(tree, "b", [])).toBe(tree)
  })

  test("a beforeTabId the target does not hold places nothing", () => {
    const tree = row("a", "b")
    expect(placeTab(tree, "a", [0], "gone")).toBeNull()
  })

  test("a path that names no tile places nothing", () => {
    expect(placeTab(row("a"), "b", [4])).toBeNull()
  })
})

describe("closing a tab", () => {
  test("the closed station leaves the tree; its neighbours keep the space", () => {
    const next = closeTab(
      {
        kind: "tile",
        tabs: ["a", "b", "c"],
        active: "b",
      },
      "b",
    )
    expect(next).toEqual({ kind: "tile", tabs: ["a", "c"], active: "a" })
  })

  test("a tile that kept nothing dissolves and its sibling absorbs", () => {
    const next = closeTab(row("a", "b", "c"), "b")
    expect(next).toEqual(row("a", "c"))
  })

  test("the last tab closes into no workspace at all", () => {
    expect(closeTab(row("a"), "a")).toBeNull()
  })

  test("closing a tab the tree does not hold is no edit", () => {
    const tree = row("a")
    expect(closeTab(tree, "gone")).toBe(tree)
  })
})

describe("splitting a tile by the edge the hand chose", () => {
  const size = { width: 1200, height: 800 }

  test("a tab dropped on the right edge takes the right half", () => {
    /* Three columns, so the split nests: [a] dissolves, [b] stands, and
       [c] becomes a row of itself and the arrival. */
    const next = splitTileAt(row("a", "b", "c"), "a", [2], "right", size)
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
              { node: { kind: "tile", tabs: ["a"], active: "a", history: { entries: ["a"], at: 0 } }, ratio: 1 },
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
        { node: { kind: "tile", tabs: ["a"], active: "a", history: { entries: ["a"], at: 0 } }, ratio: 1 },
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
        { node: { kind: "tile", tabs: ["b"], active: "b", history: { entries: ["b"], at: 0 } }, ratio: 1 },
      ],
    })
  })

  test("a source tile that kept nothing dissolves and its sibling absorbs", () => {
    const next = splitTileAt(row("a", "b"), "a", [1], "left", size)
    /* The [a] tile dissolved; the split over [b] took its place whole. */
    expect(next).toEqual({
      kind: "split",
      direction: "row",
      children: [
        { node: { kind: "tile", tabs: ["a"], active: "a", history: { entries: ["a"], at: 0 } }, ratio: 1 },
        { node: { kind: "tile", tabs: ["b"], active: "b" }, ratio: 1 },
      ],
    })
  })

  test("the floor refuses a split whose children would come out too small", () => {
    const tree = row("a", "b")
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
    expect(splitTileAt(row("a", "b"), "b", [1], "right", size)).toBeNull()
  })

  test("a tab the tree does not hold splits nothing", () => {
    expect(splitTileAt(row("a", "b"), "gone", [0], "right", size)).toBeNull()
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

describe("coverage: the collection and the tree", () => {
  test("departed stations leave; an emptied tile dissolves; an emptied tree is gone", () => {
    const tree = row("a", "b", "c")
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
    const tree = row("a", "b")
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

describe("the panes (slice 1)", () => {
  const size = { width: 1200, height: 800 }
  const nested = (): WorkspaceTree => ({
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

  test("panes count in reading order: left to right, then top to bottom", () => {
    expect(tilePaths(nested())).toEqual([[0], [1, 0], [1, 1]])
    expect(tilePaths({ kind: "tile", tabs: ["a"], active: "a" })).toEqual([[]])
  })

  test("a row's click replaces the pane's active tab and closes it", () => {
    const next = replaceActiveTab(nested(), [0], "s:x")
    expect(tileAtPath(next!, [0])).toEqual({ kind: "tile", tabs: ["s:x", "b"], active: "s:x" })
  })

  test("a tab the tree already holds only comes to the front", () => {
    const next = replaceActiveTab(nested(), [0], "d")
    expect(treeTabs(next!)).toEqual(["a", "b", "c", "d"])
    expect(tileAtPath(next!, [1, 1])?.active).toBe("d")
  })

  test("a kept active tab stays beside the newcomer", () => {
    const next = replaceActiveTab(nested(), [0], "s:x", (id) => id === "a")
    expect(tileAtPath(next!, [0])?.tabs).toEqual(["s:x", "a", "b"])
  })

  test("a split with something new puts it in the new half", () => {
    const right = splitTileWith(row("a"), [], "right", "s:x", size)
    /* The new half starts its own trail (G21). */
    expect(right).toEqual({
      kind: "split",
      direction: "row",
      children: [
        { node: { kind: "tile", tabs: ["a"], active: "a" }, ratio: 1 },
        { node: { kind: "tile", tabs: ["s:x"], active: "s:x", history: { entries: ["s:x"], at: 0 } }, ratio: 1 },
      ],
    })
    const down = splitTileWith(row("a"), [], "bottom", "s:x", size)
    expect(down?.kind === "split" && down.direction).toBe("column")
  })

  test("a split with a tab held elsewhere moves it; the floor and the only-tab rule refuse", () => {
    const next = splitTileWith(nested(), [0], "right", "d", size)
    expect(treeTabs(next!)).toEqual(["a", "b", "d", "c"])
    expect(splitTileWith(row("a"), [], "right", "a", size)).toBeNull()
    expect(splitTileWith(row("a"), [], "right", "s:x", { width: 900, height: 800 })).toBeNull()
  })

  test("closing a pane dissolves it whole; closing others keeps one tab", () => {
    expect(closeTile(nested(), [1, 0])).toEqual({
      kind: "split",
      direction: "row",
      children: [
        { node: { kind: "tile", tabs: ["a", "b"], active: "a" }, ratio: 1 },
        { node: { kind: "tile", tabs: ["d"], active: "d" }, ratio: 1 },
      ],
    })
    expect(closeTile(row("a"), [])).toBeNull()
    expect(tileAtPath(closeOtherTabs(nested(), [0], "b"), [0])).toEqual({
      kind: "tile",
      tabs: ["b"],
      active: "b",
    })
    const standing = nested()
    expect(closeOtherTabs(standing, [1, 1], "d")).toBe(standing)
  })

  test("Close to the right keeps the clicked tab and those before it; the active tab stays when it survives", () => {
    const wide: WorkspaceTree = { kind: "tile", tabs: ["a", "b", "c", "d"], active: "a" }
    expect(closeTabsRightOf(wide, [], "b")).toEqual({ kind: "tile", tabs: ["a", "b"], active: "a" })
    /* The active tab was to the right: the clicked tab takes the front. */
    expect(closeTabsRightOf({ ...wide, active: "d" }, [], "b")).toEqual({ kind: "tile", tabs: ["a", "b"], active: "b" })
    /* The last tab has nothing to its right; a tab the tile does not hold
       edits nothing either. */
    expect(closeTabsRightOf(wide, [], "d")).toBe(wide)
    expect(closeTabsRightOf(wide, [], "zz")).toBe(wide)
    /* Only the tile at the path: a nested split's sibling tiles keep theirs. */
    const next = closeTabsRightOf(nested(), [0], "a")
    expect(tileAtPath(next, [0])).toEqual({ kind: "tile", tabs: ["a"], active: "a" })
    expect(treeTabs(next)).toEqual(["a", "c", "d"])
    const standing = nested()
    expect(closeTabsRightOf(standing, [1, 0], "c")).toBe(standing)
  })

  test("a divider's double-click equalizes that split alone", () => {
    const next = equalizeSplit(nested(), [1])
    expect(next.kind === "split" && next.children[1]!.node.kind === "split"
      ? next.children[1]!.node.children.map((child) => child.ratio)
      : null).toEqual([1, 1])
    const standing = nested()
    expect(equalizeSplit(standing, [])).toBe(standing)
  })

  test("the neighbouring tab wraps both ways", () => {
    const tileNode = { kind: "tile", tabs: ["a", "b", "c"], active: "c" } as const
    expect(neighbourTab(tileNode, 1)).toBe("a")
    expect(neighbourTab(tileNode, -1)).toBe("b")
    expect(neighbourTab({ kind: "tile", tabs: ["a"], active: "a" }, -1)).toBe("a")
  })
})
