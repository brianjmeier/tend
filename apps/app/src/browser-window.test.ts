import "../test-support/dom"

import { afterEach, expect, test } from "bun:test"

import { browserScroll, browserVisibility, curveOf, millisecondsOf, roomOnScreen } from "./browser-window"
import type { Seen } from "./transcript/visibility"

const shownAs = (state: DocumentVisibilityState): void => void Object.defineProperty(document, "visibilityState", { configurable: true, get: () => state })

test("a pane uses its own screen height even when the host of the layout test is shorter", () => {
  const pane = document.createElement("div")
  pane.style.overflowY = "auto"
  Object.defineProperty(pane, "clientHeight", { value: 860 })
  const canvas = document.createElement("div")
  pane.append(canvas)
  document.body.append(pane)
  const rooms: (number | null)[] = []
  try {
    for (const height of [681, 900]) {
      const stop = roomOnScreen(() => height)(canvas, (room) => rooms.push(room))
      stop()
    }
    expect(rooms).toEqual([681, 860])
  } finally {
    pane.remove()
  }
})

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

test("an element no class of this window made, as a page's frame holds, is placed by its own offsets", () => {
  const body = { offsetParent: null, offsetTop: 0, offsetLeft: 0, offsetWidth: 800, offsetHeight: 3000 }
  const section = { offsetParent: body, offsetTop: 860, offsetLeft: 8, offsetWidth: 784, offsetHeight: 300 }
  const risks = { offsetParent: section, offsetTop: 40, offsetLeft: 16, offsetWidth: 600, offsetHeight: 120 }
  const box = browserScroll.box(risks as unknown as HTMLElement, body as unknown as HTMLElement)
  expect(box).toEqual({ x: 24, y: 900, width: 600, height: 120 })
})
