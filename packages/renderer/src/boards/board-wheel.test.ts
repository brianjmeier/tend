import { expect, test } from "bun:test"

import { pinchWheelDeltaY, wheelPixels, WHEEL_LINE_PX, ZOOM_PER_100PX } from "./board-wheel"

test("a wheel's lines and pages are pixels before the board moves by them", () => {
  expect(wheelPixels({ deltaX: 3, deltaY: -40, deltaMode: 0 }, 600)).toEqual({ x: 3, y: -40 })
  expect(wheelPixels({ deltaX: 0, deltaY: 3, deltaMode: 1 }, 600)).toEqual({ x: 0, y: 3 * WHEEL_LINE_PX })
  expect(wheelPixels({ deltaX: 0, deltaY: 1, deltaMode: 2 }, 600)).toEqual({ x: 0, y: 600 })
})

test("a pinch's scale is the ctrl-wheel that zooms the board by the same ratio", () => {
  for (const ratio of [0.5, 1.1, 2]) expect(Math.pow(ZOOM_PER_100PX, -pinchWheelDeltaY(ratio) / 100)).toBeCloseTo(ratio, 10)
})
