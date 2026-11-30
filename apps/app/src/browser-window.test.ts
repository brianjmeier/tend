import "../test-support/dom"

import { afterEach, expect, test } from "bun:test"

import { browserVisibility, millisecondsOf } from "./browser-window"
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
