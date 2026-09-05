import { describe, expect, test } from "bun:test"

import { RAIL_STRIP_INSET, stripInsetOf, TRAFFIC_LIGHT_INSET, windowInsetOf } from "./window-chrome"

describe("the window inset", () => {
  test("only the Tauri shell reserves the traffic lights' strip", () => {
    expect(windowInsetOf("tauri")).toBe(TRAFFIC_LIGHT_INSET)
    expect(windowInsetOf(undefined)).toBe(0)
    expect(windowInsetOf("browser")).toBe(0)
  })

  test("the strips start clean beside the 84px rail — no lights gutter (G18-A)", () => {
    expect(RAIL_STRIP_INSET).toBe(0)
    expect(stripInsetOf("tauri", true)).toBe(0)
    expect(stripInsetOf("tauri", false)).toBe(0)
    expect(stripInsetOf(undefined, true)).toBe(0)
  })
})
