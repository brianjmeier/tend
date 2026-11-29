import { describe, expect, test } from "bun:test"

import { PIN_COLLIDE_PX, PIN_PX, PIN_STEP_PX, PIN_STEP_TOUCH_PX, placeBeside, spreadPins } from "./pins"

describe("pins that collide", () => {
  test("fan out to the right in order, and pins apart stay where they are", () => {
    const placed = spreadPins(
      [
        { id: "a", left: 100, top: 100 },
        { id: "b", left: 104, top: 96 },
        { id: "c", left: 100 + PIN_STEP_PX + 2, top: 100 },
        { id: "d", left: 300, top: 300 },
      ],
      PIN_STEP_PX,
    )
    expect(placed.map((pin) => pin.left)).toEqual([100, 100 + PIN_STEP_PX, 100 + 2 * PIN_STEP_PX, 300])
    expect(PIN_COLLIDE_PX).toBeLessThan(PIN_STEP_PX)
    const touched = spreadPins(
      [
        { id: "a", left: 100, top: 100 },
        { id: "b", left: 130, top: 100 },
        { id: "c", left: 100, top: 160 },
      ],
      PIN_STEP_TOUCH_PX,
    )
    expect(touched.map((pin) => pin.left)).toEqual([100, 100 + PIN_STEP_TOUCH_PX, 100])
  })
})

describe("the comment's box beside its pin", () => {
  test("stands to the right of its pin, flips left at the right edge, and never leaves the room", () => {
    const size = { width: 304, height: 200 }
    const room = { width: 1000, height: 600 }
    expect(placeBeside({ left: 100, top: 300 }, size, room)).toEqual({ left: 100 + PIN_PX + 12, top: 300 - PIN_PX })
    expect(placeBeside({ left: 800, top: 300 }, size, room)).toEqual({ left: 800 - 12 - 304, top: 300 - PIN_PX })
    expect(placeBeside({ left: 100, top: 10 }, size, room).top).toBe(8)
    expect(placeBeside({ left: 100, top: 590 }, size, room).top).toBe(600 - 200 - 8)
    expect(placeBeside({ left: 100, top: 300 }, size, { width: 300, height: 600 }).left).toBe(8)
  })
})
