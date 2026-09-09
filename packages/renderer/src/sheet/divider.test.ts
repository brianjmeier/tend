import { describe, expect, test } from "bun:test"

import {
  CHAT_MIN_PX,
  clampShare,
  DRAWN_SHEET_SHARE,
  draggedShare,
  EQUAL_SHEET_SHARE,
  orientationOf,
  SHEET_MIN_PX,
  splitPx,
  STACK_BELOW_PX,
} from "./divider"

describe("the divider", () => {
  test("a container rule on the pane: under 900px it goes horizontal", () => {
    expect(orientationOf(1196)).toBe("row")
    expect(orientationOf(STACK_BELOW_PX)).toBe("row")
    expect(orientationOf(STACK_BELOW_PX - 1)).toBe("column")
    expect(orientationOf(595)).toBe("column")
  })

  test("the drawn split is 1.55fr : 1fr; double-click is 60 / 40", () => {
    expect(DRAWN_SHEET_SHARE).toBeCloseTo(0.6078, 3)
    expect(EQUAL_SHEET_SHARE).toBe(0.6)
    const { sheet, chat } = splitPx(DRAWN_SHEET_SHARE, 1188)
    expect(sheet + chat).toBe(1188)
    expect(sheet).toBe(722)
  })

  test("dragging to the edge hides chat; ordinary resizing keeps its minimum", () => {
    const across = 1188
    expect(splitPx(draggedShare(DRAWN_SHEET_SHARE, 10_000, across), across).chat).toBe(0)
    expect(splitPx(draggedShare(DRAWN_SHEET_SHARE, -10_000, across), across).sheet).toBe(SHEET_MIN_PX)
  })

  test("only an intentional drag near the edge snaps closed", () => {
    expect(draggedShare(0.6, 350, 1000)).toBe(1)
    expect(draggedShare(0.6, 250, 1000)).toBe(0.72)
    expect(splitPx(1, 500)).toEqual({ sheet: 500, chat: 0 })
  })

  test("a pane too short for both minimums keeps the chat's", () => {
    const across = 500
    expect(splitPx(clampShare(0.9, across), across).chat).toBe(CHAT_MIN_PX)
    expect(splitPx(clampShare(0.1, across), across).chat).toBe(CHAT_MIN_PX)
  })

  test("a share that is not a number falls back to the drawing, then clamps like any other", () => {
    expect(clampShare(Number.NaN, 1000)).toBe(DRAWN_SHEET_SHARE)
    expect(splitPx(clampShare(Number.NaN, 500), 500).chat).toBe(CHAT_MIN_PX)
    expect(clampShare(0.5, 0)).toBe(0.5)
  })
})
