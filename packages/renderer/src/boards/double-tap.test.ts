import { describe, expect, test } from "bun:test"

import { DOUBLE_TAP_MS, DOUBLE_TAP_SLOP_PX, isDoubleTap } from "./double-tap"

describe("a finger's double-tap", () => {
  test("two taps within the time and the slop are a pair; a first tap, a slow second or a far one are not", () => {
    const first = { at: { x: 100, y: 100 }, time: 1000 }
    expect(isDoubleTap(undefined, first)).toBe(false)
    expect(isDoubleTap(first, { at: { x: 110, y: 90 }, time: 1000 + DOUBLE_TAP_MS })).toBe(true)
    expect(isDoubleTap(first, { at: { x: 100, y: 100 }, time: 1000 + DOUBLE_TAP_MS + 1 })).toBe(false)
    expect(isDoubleTap(first, { at: { x: 100 + DOUBLE_TAP_SLOP_PX, y: 100 }, time: 1100 })).toBe(true)
    expect(isDoubleTap(first, { at: { x: 100 + DOUBLE_TAP_SLOP_PX + 1, y: 100 }, time: 1100 })).toBe(false)
    /* A clock that went backwards is no pair either. */
    expect(isDoubleTap(first, { at: { x: 100, y: 100 }, time: 900 })).toBe(false)
  })
})
