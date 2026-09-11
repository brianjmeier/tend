import { describe, expect, test } from "bun:test"

import { RAIL_WIDTH, railWidthOf, TRAFFIC_LIGHT_INSET, windowInsetOf } from "./window-chrome"

describe("the window inset", () => {
  test("only the Tauri shell reserves the traffic lights' strip", () => {
    expect(windowInsetOf("tauri")).toBe(TRAFFIC_LIGHT_INSET)
    expect(windowInsetOf(undefined)).toBe(0)
    expect(windowInsetOf("browser")).toBe(0)
  })

  test("the strip holds its physical height under page zoom — the lights never move", () => {
    /* 38 physical px at every scale: CSS px are divided by the zoom. */
    expect(windowInsetOf("tauri", 2)).toBe(TRAFFIC_LIGHT_INSET / 2)
    expect(windowInsetOf("tauri", 0.5)).toBe(TRAFFIC_LIGHT_INSET * 2)
    expect(windowInsetOf("tauri", 1.1) * 1.1).toBeCloseTo(TRAFFIC_LIGHT_INSET)
    expect(windowInsetOf("browser", 2)).toBe(0)
  })
})

describe("the folded rail's width", () => {
  test("84 at 1×, in every shell", () => {
    expect(railWidthOf("tauri")).toBe(RAIL_WIDTH)
    expect(railWidthOf(undefined)).toBe(RAIL_WIDTH)
    expect(railWidthOf("browser", 0.5)).toBe(RAIL_WIDTH)
  })

  test("zoomed out under the Tauri shell it holds the lights' 84 physical px", () => {
    expect(railWidthOf("tauri", 0.5)).toBe(RAIL_WIDTH * 2)
    expect(railWidthOf("tauri", 0.9) * 0.9).toBeCloseTo(RAIL_WIDTH)
  })

  test("zoomed in, the design's 84 already holds them", () => {
    expect(railWidthOf("tauri", 2)).toBe(RAIL_WIDTH)
  })
})
