import { describe, expect, test } from "bun:test"

import { dockTooltip, edgeBandOf, edgeOf, IN_PANE, sheetPlaceAfter } from "./detach"

describe("where the sheet is", () => {
  test("detach → a window; the monitor arrives later; every road back is the pane", () => {
    const out = sheetPlaceAfter(IN_PANE, { kind: "detach" })
    expect(out).toEqual({ kind: "window" })
    expect(sheetPlaceAfter(out, { kind: "monitor", monitor: "Display 2" })).toEqual({ kind: "window", monitor: "Display 2" })
    expect(sheetPlaceAfter(out, { kind: "bring-back" })).toEqual(IN_PANE)
    expect(sheetPlaceAfter(out, { kind: "window-closed" })).toEqual(IN_PANE)
    expect(sheetPlaceAfter(out, { kind: "tab-closed" })).toEqual(IN_PANE)
    /* A monitor for a sheet in its pane is nothing. */
    expect(sheetPlaceAfter(IN_PANE, { kind: "monitor", monitor: "Display 2" })).toEqual(IN_PANE)
  })

  test("the dock's tooltip: name · where · the verb, 'in its own window' when the display is unknown", () => {
    expect(dockTooltip("diagram-proof", "Display 2")).toBe("diagram-proof · Display 2 · click to bring back")
    expect(dockTooltip("Board 1", undefined)).toBe("Board 1 · in its own window · click to bring back")
  })
})

describe("the drag to the window's edge", () => {
  const viewport = { width: 1440, height: 900 }
  test("a point inside the zone names its edge; the middle names none; a corner the nearest", () => {
    expect(edgeOf({ x: 1430, y: 400 }, viewport)).toBe("right")
    expect(edgeOf({ x: 10, y: 400 }, viewport)).toBe("left")
    expect(edgeOf({ x: 700, y: 5 }, viewport)).toBe("top")
    expect(edgeOf({ x: 700, y: 890 }, viewport)).toBe("bottom")
    expect(edgeOf({ x: 700, y: 400 }, viewport)).toBeNull()
    expect(edgeOf({ x: 1435, y: 892 }, viewport)).toBe("right")
    expect(edgeOf({ x: -3, y: 400 }, viewport)).toBeNull()
  })

  test("the band lies along its edge", () => {
    expect(edgeBandOf("right", viewport)).toEqual({ left: 1384, top: 0, width: 56, height: 900 })
    expect(edgeBandOf("bottom", viewport, 40)).toEqual({ left: 0, top: 860, width: 1440, height: 40 })
  })
})
