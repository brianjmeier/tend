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
  retargetTabs,
  keepTab,
  openInPreview,
  revisitTab,
  splitTileAt,
  splitTileWith,
  withPlaces,
  TILE_MIN_HEIGHT,
  TILE_MIN_WIDTH,
  tileAtPath,
  tilePathContaining,
  tilePaths,
  treeTabs,
  unplacedStationIds,
  type WorkspaceTree,
} from "./workspace-layout"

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

  test("a pane keeps its board trail beside its tab history, and a trail off its shape is dropped, not the pane", () => {
    const places = { entries: [{ holder: { session: "s-lead" }, board: "index", page: null, view: { x: 1, y: 2, scale: 1 } }], at: 0 }
    const tile = { kind: "tile" as const, tabs: ["a"], active: "a", places }
    expect(parseWorkspaceTree(JSON.parse(JSON.stringify(tile)))).toEqual(tile)
    expect(withPlaces({ kind: "tile", tabs: ["a"], active: "a" }, [], places)).toEqual(tile)
    expect(parseWorkspaceTree({ ...tile, places: { entries: [{ board: "index" }], at: 0 } })).toEqual({ kind: "tile", tabs: ["a"], active: "a" })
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

const none = (): boolean => false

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

  test("a light open with no preview tab opens one right of the active tab", () => {
    const next = openInPreview(nested(), [0], "s:x", none)
    expect(tileAtPath(next!, [0])).toEqual({ kind: "tile", tabs: ["a", "s:x", "b"], active: "s:x", preview: "s:x" })
  })

  test("a light open from the preview tab changes it in place", () => {
    const first = openInPreview(nested(), [0], "s:x", none)!
    const next = openInPreview(first, [0], "s:y", none)
    expect(tileAtPath(next!, [0])).toEqual({ kind: "tile", tabs: ["a", "s:y", "b"], active: "s:y", preview: "s:y" })
  })

  test("a light open from a kept tab changes the preview tab where it stands", () => {
    const first = activateTab(openInPreview(nested(), [0], "s:x", none)!, "b")
    const next = openInPreview(first, [0], "s:y", none)
    expect(tileAtPath(next!, [0])).toEqual({ kind: "tile", tabs: ["a", "s:y", "b"], active: "s:y", preview: "s:y" })
  })

  test("a tab the tree already holds only comes to the front", () => {
    const next = openInPreview(nested(), [0], "d", none)
    expect(treeTabs(next!)).toEqual(["a", "b", "c", "d"])
    expect(tileAtPath(next!, [1, 1])?.active).toBe("d")
  })

  test("each pane holds its own preview tab", () => {
    const left = openInPreview(nested(), [0], "s:x", none)!
    const next = openInPreview(left, [1, 0], "s:y", none)!
    expect(tileAtPath(next, [0])?.preview).toBe("s:x")
    expect(tileAtPath(next, [1, 0])).toEqual({ kind: "tile", tabs: ["c", "s:y"], active: "s:y", preview: "s:y" })
  })

  test("keeping the preview tab makes the next light open add a tab", () => {
    const kept = keepTab(openInPreview(nested(), [0], "s:x", none)!, "s:x")
    expect(tileAtPath(kept, [0])).toEqual({ kind: "tile", tabs: ["a", "s:x", "b"], active: "s:x" })
    const next = openInPreview(kept, [0], "s:y", none)
    expect(tileAtPath(next!, [0])?.tabs).toEqual(["a", "s:x", "s:y", "b"])
  })

  test("keeping a tab that is already kept changes nothing", () => {
    const tree = nested()
    expect(keepTab(tree, "a")).toBe(tree)
  })

  test("a placeholder in front is filled even when the pane keeps its preview elsewhere", () => {
    const tree: WorkspaceTree = { kind: "tile", tabs: ["a", "e:1"], active: "e:1" }
    const next = openInPreview(tree, [], "s:x", (id) => id.startsWith("e:"))
    expect(next).toEqual({ kind: "tile", tabs: ["a", "s:x"], active: "s:x", preview: "s:x" })
  })

  test("closing the preview tab leaves the pane without one", () => {
    const next = closeTab(openInPreview(nested(), [0], "s:x", none)!, "s:x")
    expect(tileAtPath(next!, [0])).toEqual({ kind: "tile", tabs: ["a", "b"], active: "a" })
  })

  test("moving the preview tab by hand keeps it", () => {
    const opened = openInPreview(nested(), [0], "s:x", none)!
    const moved = placeTab(opened, "s:x", [1, 0])!
    expect(tileAtPath(moved, [0])?.preview).toBeUndefined()
    expect(tileAtPath(moved, [1, 0])?.preview).toBeUndefined()
    const reordered = placeTab(opened, "s:x", [0], "a")!
    expect(tileAtPath(reordered, [0])).toEqual({ kind: "tile", tabs: ["s:x", "a", "b"], active: "s:x" })
  })

  test("splitting the preview tab off keeps it", () => {
    const opened = openInPreview(nested(), [0], "s:x", none)!
    const next = splitTileAt(opened, "s:x", [0], "right", size)!
    expect(tilePaths(next).map((path) => tileAtPath(next, path)?.preview)).toEqual([undefined, undefined, undefined, undefined])
  })

  test("walking back to a tab in another pane brings it into the preview tab", () => {
    const opened = openInPreview(nested(), [0], "s:x", none)!
    const next = revisitTab(opened, [0], "c", none)!
    expect(tileAtPath(next, [0])).toEqual({ kind: "tile", tabs: ["a", "c", "b"], active: "c", preview: "c" })
  })

  test("a saved preview tab reads back; one the tile no longer holds does not", () => {
    expect(parseWorkspaceTree({ kind: "tile", tabs: ["a", "b"], active: "a", preview: "b" })).toEqual({
      kind: "tile",
      tabs: ["a", "b"],
      active: "a",
      preview: "b",
    })
    expect(parseWorkspaceTree({ kind: "tile", tabs: ["a"], active: "a", preview: "z" })).toEqual({ kind: "tile", tabs: ["a"], active: "a" })
  })

  test("a split with something new puts it in the new half", () => {
    const right = splitTileWith(row("a"), [], "right", "s:x", size)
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
    expect(closeTabsRightOf({ ...wide, active: "d" }, [], "b")).toEqual({ kind: "tile", tabs: ["a", "b"], active: "b" })
    expect(closeTabsRightOf(wide, [], "d")).toBe(wide)
    expect(closeTabsRightOf(wide, [], "zz")).toBe(wide)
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

describe("retargetTabs", () => {
  const moved = (id: string) => (id === "d:prs/session:s1" ? "d:workers/session:s1" : id)
  test("renames a tab in place, keeping it active and its neighbours where they stand", () => {
    const tree = { kind: "tile" as const, tabs: ["prs", "d:prs/session:s1", "workers"], active: "d:prs/session:s1" }
    expect(retargetTabs(tree, moved)).toEqual({ kind: "tile", tabs: ["prs", "d:workers/session:s1", "workers"], active: "d:workers/session:s1" })
  })
  test("a tile already holding the renamed tab keeps one of it, and an untouched tree is returned as it was", () => {
    const tree = { kind: "tile" as const, tabs: ["d:prs/session:s1", "d:workers/session:s1"], active: "d:prs/session:s1" }
    expect(retargetTabs(tree, moved)).toEqual({ kind: "tile", tabs: ["d:workers/session:s1"], active: "d:workers/session:s1" })
    const still = { kind: "tile" as const, tabs: ["prs"], active: "prs" }
    expect(retargetTabs(still, moved)).toBe(still)
  })
})

test("retargetTabs renames the moved tab in the tile's history too, so Back lands where the session stands", () => {
  const tree = { kind: "tile" as const, tabs: ["prs", "d:prs/session:s1"], active: "prs", history: { entries: ["d:prs/session:s1", "prs"], at: 1 } }
  const moved = (id: string) => (id === "d:prs/session:s1" ? "d:workers/session:s1" : id)
  expect(retargetTabs(tree, moved)).toMatchObject({ history: { entries: ["d:workers/session:s1", "prs"], at: 1 } })
})
