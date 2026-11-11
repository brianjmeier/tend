
import { describe, expect, test } from "bun:test"

import { boxesTouch, PAGE_LIVE_SCALE, PAGE_MARGIN_PX, pageShowings, PAGES_LIVE_AT_ANY_SCALE, shownBox } from "./on-screen"

describe("what the camera shows", () => {
  test("is the viewport in board units, from the camera's offset over its scale", () => {
    expect(shownBox({ x: 0, y: 0, scale: 1 }, { width: 800, height: 600 })).toEqual({ x: 0, y: 0, w: 800, h: 600 })
    expect(shownBox({ x: 100, y: 50, scale: 2 }, { width: 800, height: 600 })).toEqual({ x: -50, y: -25, w: 400, h: 300 })
    expect(shownBox({ x: -400, y: -300, scale: 0.5 }, { width: 800, height: 600 })).toEqual({ x: 800, y: 600, w: 1600, h: 1200 })
  })

  test("a box touches it when they share any area or an edge, and not when it lies wholly outside", () => {
    const shown = { x: 0, y: 0, w: 800, h: 600 }
    expect(boxesTouch({ x: 40, y: 40, w: 160, h: 56 }, shown)).toBe(true)
    expect(boxesTouch({ x: 700, y: 500, w: 400, h: 300 }, shown)).toBe(true)
    expect(boxesTouch({ x: 800, y: 0, w: 10, h: 10 }, shown)).toBe(true)
    expect(boxesTouch({ x: -10, y: -10, w: 10, h: 10 }, shown)).toBe(true)
    expect(boxesTouch({ x: 801, y: 0, w: 10, h: 10 }, shown)).toBe(false)
    expect(boxesTouch({ x: 0, y: 601, w: 10, h: 10 }, shown)).toBe(false)
    expect(boxesTouch({ x: 50_000, y: 50_000, w: 400, h: 300 }, shown)).toBe(false)
    expect(boxesTouch({ x: -100, y: -100, w: 1000, h: 800 }, shown)).toBe(true)
  })
})

describe("how each page shows", () => {
  const viewport = { width: 1000, height: 800 }
  const column = (count: number) => Array.from({ length: count }, (_, index) => ({ id: `p${index}`, x: index * 800, y: 0, w: 720, h: 3000 }))

  test("a page on screen at a reading scale is live, and one far off screen is hidden", () => {
    const showing = pageShowings(column(4), { x: 0, y: 0, scale: 1 }, viewport)
    expect(showing.get("p0")).toBe("live")
    expect(showing.get("p1")).toBe("live")
    expect(showing.get("p2")).toBe("hidden")
    expect(showing.get("p3")).toBe("hidden")
  })

  test("a page just past the edge stays live, so panning onto it never shows a blank", () => {
    const showing = pageShowings([{ id: "near", x: 1000 + PAGE_MARGIN_PX - 1, y: 0, w: 720, h: 3000 }], { x: 0, y: 0, scale: 1 }, viewport)
    expect(showing.get("near")).toBe("live")
    const left = pageShowings([{ id: "left", x: -PAGE_MARGIN_PX - 720 + 1, y: 0, w: 720, h: 3000 }], { x: 0, y: 0, scale: 1 }, viewport)
    expect(left.get("left")).toBe("live")
    const gone = pageShowings([{ id: "gone", x: -PAGE_MARGIN_PX - 720 - 1, y: 0, w: 720, h: 3000 }], { x: 0, y: 0, scale: 1 }, viewport)
    expect(gone.get("gone")).toBe("hidden")
  })

  test("many pages shown small show as pictures of themselves, far ones stay hidden, and few pages stay live at any scale", () => {
    const many = pageShowings(column(16), { x: 0, y: 0, scale: 0.08 }, viewport)
    expect([...many.values()].every((held) => held === "picture")).toBe(true)
    const wide = pageShowings(column(16), { x: 0, y: 0, scale: 0.2 }, viewport)
    expect(wide.get("p0")).toBe("picture")
    expect(wide.get("p15")).toBe("hidden")
    const few = pageShowings(column(PAGES_LIVE_AT_ANY_SCALE), { x: 0, y: 0, scale: 0.08 }, viewport)
    expect([...few.values()].every((held) => held === "live")).toBe(true)
  })

  test("zooming in past the reading scale brings many pages back live", () => {
    const showing = pageShowings(column(16), { x: 0, y: 0, scale: PAGE_LIVE_SCALE }, viewport)
    expect([...showing.values()].filter((held) => held === "live").length).toBeGreaterThan(PAGES_LIVE_AT_ANY_SCALE)
    expect(showing.get("p15")).toBe("hidden")
  })
})
