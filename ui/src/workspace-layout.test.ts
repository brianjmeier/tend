import { describe, expect, test } from "bun:test"

import {
  cycleActiveTab,
  GRID_MAX_COLS,
  GRID_MAX_ROWS,
  gridSizeFor,
  orderWorkspaceTabs,
  resolveActiveTab,
} from "./workspace-layout"

describe("the tab strip's order", () => {
  test("the board's own order stands until a preference names one", () => {
    expect(orderWorkspaceTabs(["a", "b", "c"], [])).toEqual(["a", "b", "c"])
  })

  test("remembered ids lead, newcomers follow in draw order", () => {
    expect(orderWorkspaceTabs(["a", "b", "c", "d"], ["c", "a"])).toEqual([
      "c",
      "a",
      "b",
      "d",
    ])
  })

  test("ids that left the board drop out of the strip", () => {
    expect(orderWorkspaceTabs(["b", "c"], ["gone", "c", "b"])).toEqual([
      "c",
      "b",
    ])
  })
})

describe("the active tab", () => {
  test("the remembered tab stands while it is on the strip", () => {
    expect(resolveActiveTab(["a", "b"], "b")).toBe("b")
  })

  test("a remembered tab that left yields to the strip's first", () => {
    expect(resolveActiveTab(["a", "b"], "gone")).toBe("a")
    expect(resolveActiveTab(["a", "b"], null)).toBe("a")
  })

  test("an empty strip has no active tab", () => {
    expect(resolveActiveTab([], null)).toBeNull()
  })

  test("cycling wraps at both ends", () => {
    expect(cycleActiveTab(["a", "b", "c"], "a", 1)).toBe("b")
    expect(cycleActiveTab(["a", "b", "c"], "c", 1)).toBe("a")
    expect(cycleActiveTab(["a", "b", "c"], "a", -1)).toBe("c")
    expect(cycleActiveTab([], "a", 1)).toBeNull()
  })
})

describe("the grid sizing law", () => {
  test("a handful of tiles takes the most square-ish fit", () => {
    expect(gridSizeFor({ width: 1440, height: 900 }, 4)).toEqual({
      cols: 2,
      rows: 2,
      scrolls: false,
    })
  })

  test("a wide viewport spends columns before rows", () => {
    expect(gridSizeFor({ width: 2560, height: 1440 }, 6)).toEqual({
      cols: 3,
      rows: 2,
      scrolls: false,
    })
  })

  test("a square-ish tie breaks toward the wider arrangement", () => {
    expect(gridSizeFor({ width: 1440, height: 900 }, 2)).toEqual({
      cols: 2,
      rows: 1,
      scrolls: false,
    })
  })

  test("thirty contexts tile six by five when the viewport can floor it", () => {
    const size = gridSizeFor({ width: 3000, height: 2000 }, 30)
    expect(size).toEqual({ cols: 6, rows: 5, scrolls: false })
    expect(size.cols).toBeLessThanOrEqual(GRID_MAX_COLS)
    expect(size.rows).toBeLessThanOrEqual(GRID_MAX_ROWS)
  })

  test("past the wall's bound the grid stops growing and scrolls", () => {
    const size = gridSizeFor({ width: 5000, height: 4000 }, 100)
    expect(size.cols).toBe(GRID_MAX_COLS)
    expect(size.rows).toBe(13)
    expect(size.scrolls).toBe(true)
  })

  test("one context is one tile; none is an empty cell", () => {
    expect(gridSizeFor({ width: 1440, height: 900 }, 1)).toEqual({
      cols: 1,
      rows: 1,
      scrolls: false,
    })
    expect(gridSizeFor({ width: 1440, height: 900 }, 0)).toEqual({
      cols: 1,
      rows: 1,
      scrolls: false,
    })
  })

  test("a narrow viewport that floors one column stacks and scrolls", () => {
    expect(gridSizeFor({ width: 800, height: 600 }, 4)).toEqual({
      cols: 1,
      rows: 4,
      scrolls: true,
    })
  })

  test("rows that outgrow the viewport's floor say so", () => {
    /* 1440×900 floors three columns and two rows; nine tiles want three
       rows, so the third row runs past the fold. */
    expect(gridSizeFor({ width: 1440, height: 900 }, 9)).toEqual({
      cols: 3,
      rows: 3,
      scrolls: true,
    })
  })
})
