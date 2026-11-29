import "../test-support/dom"

import { afterEach, expect, test } from "bun:test"

import { browserVisibility } from "./browser-window"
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
