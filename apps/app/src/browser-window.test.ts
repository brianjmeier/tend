import "../test-support/dom"

import { afterEach, expect, test } from "bun:test"

import { browserVisibility, curveOf, millisecondsOf } from "./browser-window"
import type { Seen } from "./transcript/visibility"

const shownAs = (state: DocumentVisibilityState): void => void Object.defineProperty(document, "visibilityState", { configurable: true, get: () => state })

afterEach(() => shownAs("visible"))

test("the window's visibility tells a new watcher how the window is at once, then each change", () => {
  shownAs("hidden")
  const heard: Seen[] = []
  const stop = browserVisibility.watch((seen) => heard.push(seen))
  shownAs("visible")
  document.dispatchEvent(new window.Event("visibilitychange"))
  stop()
  document.dispatchEvent(new window.Event("visibilitychange"))
  expect(heard).toEqual(["hidden", "shown"])
})

test("a duration token reads the same however the built sheet writes it", () => {
  expect(["200ms", " 200ms", ".2s", "0.2s", "0s", "0ms"].map(millisecondsOf)).toEqual([200, 200, 200, 200, 0, 0])
})

test("a curve token reads as the curve it writes: it starts at 0, ends at 1, and an ease-out is most of the way there at half time", () => {
  const easeOut = curveOf("cubic-bezier(0.23, 1, 0.32, 1)")
  const even = curveOf("cubic-bezier(0, 0, 1, 1)")
  expect([easeOut(0), easeOut(1), easeOut(0.5) > 0.9, Math.round(even(0.3) * 100) / 100]).toEqual([0, 1, true, 0.3])
})
