/**
 * What the camera shows (BD-53): the board rectangle behind a camera and
 * a viewport, and whether a shape's box touches it.
 */

import { describe, expect, test } from "bun:test"

import { boxesTouch, shownBox } from "./on-screen"

describe("what the camera shows", () => {
  test("is the viewport in board units, from the camera's offset over its scale", () => {
    expect(shownBox({ x: 0, y: 0, scale: 1 }, { width: 800, height: 600 })).toEqual({ x: 0, y: 0, w: 800, h: 600 })
    /* Panned 100 px right and 50 px down at 2×: the origin sits 50, 25 board units off. */
    expect(shownBox({ x: 100, y: 50, scale: 2 }, { width: 800, height: 600 })).toEqual({ x: -50, y: -25, w: 400, h: 300 })
    expect(shownBox({ x: -400, y: -300, scale: 0.5 }, { width: 800, height: 600 })).toEqual({ x: 800, y: 600, w: 1600, h: 1200 })
  })

  test("a box touches it when they share any area or an edge, and not when it lies wholly outside", () => {
    const shown = { x: 0, y: 0, w: 800, h: 600 }
    expect(boxesTouch({ x: 40, y: 40, w: 160, h: 56 }, shown)).toBe(true)
    /* Straddling an edge, and touching one exactly. */
    expect(boxesTouch({ x: 700, y: 500, w: 400, h: 300 }, shown)).toBe(true)
    expect(boxesTouch({ x: 800, y: 0, w: 10, h: 10 }, shown)).toBe(true)
    expect(boxesTouch({ x: -10, y: -10, w: 10, h: 10 }, shown)).toBe(true)
    /* Past an edge on either axis. */
    expect(boxesTouch({ x: 801, y: 0, w: 10, h: 10 }, shown)).toBe(false)
    expect(boxesTouch({ x: 0, y: 601, w: 10, h: 10 }, shown)).toBe(false)
    expect(boxesTouch({ x: 50_000, y: 50_000, w: 400, h: 300 }, shown)).toBe(false)
    /* A box larger than the view, around it. */
    expect(boxesTouch({ x: -100, y: -100, w: 1000, h: 800 }, shown)).toBe(true)
  })
})
