import { describe, expect, test } from "bun:test"

import { dropTargetAt, sameDropTarget, splitWord, washRectOf, type PaneGeometry } from "./drag-target"

const pane = (path: readonly number[], left: number, tabs: readonly string[] = ["a"]): PaneGeometry => ({
  path,
  rect: { left, top: 0, width: 1200, height: 900 },
  strip: { left, top: 0, width: 1200, height: 40 },
  tabs: tabs.map((id, index) => ({ id, rect: { left: left + 8 + index * 120, top: 8, width: 110, height: 32 } })),
  tabIds: tabs,
})

describe("where a carried row lands", () => {
  test("near an edge it splits there; the label is the verb alone", () => {
    const target = dropTargetAt({ x: 1190, y: 450 }, [pane([], 0)], "s:x")
    expect(target).toMatchObject({ kind: "edge", edge: "right", path: [] })
    expect(splitWord("right")).toBe("Split right")
    expect(splitWord("top")).toBe("Split up")
    expect(splitWord("bottom")).toBe("Split down")
    expect(washRectOf(target as never)).toEqual({ left: 600, top: 0, width: 600, height: 900 })
    expect(dropTargetAt({ x: 600, y: 890 }, [pane([], 0)], "s:x")).toMatchObject({ kind: "edge", edge: "bottom" })
  })

  test("on the strip it joins as a tab, before the tab under the pointer or at the end", () => {
    const geometry = [pane([], 0, ["a", "b"])]
    expect(dropTargetAt({ x: 20, y: 20 }, geometry, "s:x")).toMatchObject({ kind: "strip", beforeTabId: "a" })
    expect(dropTargetAt({ x: 700, y: 20 }, geometry, "s:x")).toMatchObject({ kind: "strip" })
    expect((dropTargetAt({ x: 700, y: 20 }, geometry, "s:x") as { beforeTabId?: string }).beforeTabId).toBeUndefined()
  })

  test("the body's middle joins as a tab; a pane too narrow to split still paints its edge (the drop refuses)", () => {
    expect(dropTargetAt({ x: 600, y: 450 }, [pane([], 0)], "s:x")).toMatchObject({ kind: "strip", path: [] })
    const narrow: PaneGeometry = { ...pane([], 0), rect: { left: 0, top: 0, width: 900, height: 900 } }
    expect(dropTargetAt({ x: 890, y: 450 }, [narrow], "s:x")).toMatchObject({ kind: "edge", edge: "right" })
  })

  test("a pane cannot split its own only tab out; the pointer outside every pane lands nowhere", () => {
    expect(dropTargetAt({ x: 1190, y: 450 }, [pane([], 0, ["a"])], "a")).toMatchObject({ kind: "strip" })
    expect(dropTargetAt({ x: 5000, y: 450 }, [pane([], 0)], "a")).toBeNull()
  })

  test("targets compare by meaning, never by the rect", () => {
    const a = dropTargetAt({ x: 1190, y: 450 }, [pane([], 0)], "s:x")
    const b = dropTargetAt({ x: 1195, y: 460 }, [pane([], 0)], "s:x")
    expect(sameDropTarget(a, b)).toBe(true)
    expect(sameDropTarget(a, null)).toBe(false)
    expect(sameDropTarget(a, dropTargetAt({ x: 600, y: 450 }, [pane([], 0)], "s:x"))).toBe(false)
  })
})
