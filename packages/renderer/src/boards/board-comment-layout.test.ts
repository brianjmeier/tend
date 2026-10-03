
import { describe, expect, test } from "bun:test"

import type { BoardCommentTarget } from "../../../boards/src/board-comments"
import type { BoardShape } from "../../../boards/src/board-geometry"
import { ageWord, authorWord, elementDrifted, PIN_COLLIDE_PX, PIN_PX, PIN_STEP_PX, PIN_STEP_TOUCH_PX, pinAnchor, placeBeside, spreadPins, targetDetail, targetLabel } from "./board-comment-layout"

const rect: BoardShape = { id: "note", kind: "rect", x: 100, y: 200, w: 200, h: 100, text: "Rename it\nto Parse" }
const page: BoardShape = { id: "page", kind: "html", x: 400, y: 0, w: 600, h: 400, html: "<h1 id='t'>Title</h1>" }
const arrow: BoardShape = { id: "a1", kind: "arrow", from: { x: 0, y: 0 }, to: { x: 50, y: 50 } }

describe("a pin's anchor", () => {
  test("keeps its relative place inside a shape that has since moved and grown", () => {
    const target: BoardCommentTarget = { shape: "note", at: { x: 150, y: 250 }, box: { x: 100, y: 200, w: 200, h: 100 } }
    expect(pinAnchor(target, rect)).toEqual({ at: { x: 150, y: 250 }, removed: false, stale: false })
    const moved: BoardShape = { ...rect, x: 500, y: 600, w: 400, h: 50 }
    expect(pinAnchor(target, moved)).toEqual({ at: { x: 600, y: 625 }, removed: false, stale: false })
  })

  test("stands at the pressed point on an arrow, and on a shape the board no longer holds — marked removed", () => {
    const onArrow: BoardCommentTarget = { shape: "a1", at: { x: 25, y: 25 } }
    expect(pinAnchor(onArrow, arrow)).toEqual({ at: { x: 25, y: 25 }, removed: false, stale: false })
    const onGone: BoardCommentTarget = { shape: "note", at: { x: 150, y: 250 }, box: { x: 100, y: 200, w: 200, h: 100 } }
    expect(pinAnchor(onGone, undefined)).toEqual({ at: { x: 150, y: 250 }, removed: true, stale: false })
    expect(pinAnchor({ ...onGone, box: { x: 100, y: 200, w: 0, h: 0 } }, rect)).toEqual({ at: { x: 150, y: 250 }, removed: false, stale: false })
  })

  test("an element the page still shows pins at the point pressed inside it, following the element as the page scrolls or lays it elsewhere, kept inside the page; one it cannot find falls back to the box rule", () => {
    const measured = { x: 20, y: 30, w: 200, h: 24 }
    const target: BoardCommentTarget = { shape: "page", element: { selector: "#t", text: "Title", box: measured }, at: { x: 450, y: 40 }, box: { x: 400, y: 0, w: 600, h: 400 } }
    const locate = (box: { x: number; y: number; w: number; h: number } | undefined) => (selector: string) => (selector === "#t" ? box : undefined)
    expect(pinAnchor(target, page, locate(measured))).toEqual({ at: { x: 450, y: 40 }, removed: false, stale: false })
    expect(pinAnchor(target, page, locate({ x: 120, y: 80, w: 300, h: 24 }))).toEqual({ at: { x: 550, y: 90 }, removed: false, stale: false })
    expect(pinAnchor(target, page, locate({ x: 20, y: 30, w: 16, h: 24 }))).toEqual({ at: { x: 436, y: 40 }, removed: false, stale: false })
    expect(pinAnchor(target, page, locate({ x: 20, y: -270, w: 200, h: 24 }))).toEqual({ at: { x: 450, y: 0 }, removed: false, stale: false })
    const unmeasured: BoardCommentTarget = { ...target, element: { selector: "#t", text: "Title" } }
    expect(pinAnchor(unmeasured, page, locate(measured))).toEqual({ at: { x: 450, y: 40 }, removed: false, stale: false })
    expect(pinAnchor(unmeasured, page, locate({ x: 120, y: 80, w: 300, h: 24 }))).toEqual({ at: { x: 520, y: 80 }, removed: false, stale: false })
    expect(pinAnchor(target, page, locate(undefined))).toEqual({ at: { x: 450, y: 40 }, removed: false, stale: false })
    expect(pinAnchor(target, { ...page, x: 0, y: 0 }, locate(undefined))).toEqual({ at: { x: 50, y: 40 }, removed: false, stale: false })
    expect(pinAnchor(target, page)).toEqual({ at: { x: 450, y: 40 }, removed: false, stale: false })
  })

  test("a positional selector that now finds an element with other words is stale: the pressed point through the box, marked; an id finds its element whatever it says now", () => {
    const positional: BoardCommentTarget = {
      shape: "page", element: { selector: "html > body:nth-of-type(1) > p:nth-of-type(2)", text: "Second paragraph", box: { x: 0, y: 100, w: 600, h: 20 } },
      at: { x: 500, y: 100 }, box: { x: 400, y: 0, w: 600, h: 400 },
    }
    const other = { x: 0, y: 300, w: 600, h: 20, text: "A footnote" }
    expect(pinAnchor(positional, page, () => other)).toEqual({ at: { x: 500, y: 100 }, removed: false, stale: true })
    expect(pinAnchor(positional, { ...page, x: 0 }, () => other)).toEqual({ at: { x: 100, y: 100 }, removed: false, stale: true })
    expect(pinAnchor(positional, page, () => ({ ...other, text: "Second paragraph" }))).toEqual({ at: { x: 500, y: 300 }, removed: false, stale: false })
    expect(pinAnchor(positional, page, () => ({ x: 0, y: 300, w: 600, h: 20 }))).toEqual({ at: { x: 500, y: 300 }, removed: false, stale: false })
    expect(elementDrifted(positional.element!, other)).toBe(true)
    const byId: BoardCommentTarget = { ...positional, element: { selector: "#t", text: "Good ideas need room.", box: { x: 0, y: 100, w: 600, h: 20 } } }
    expect(pinAnchor(byId, page, () => ({ ...other, text: "Ideas need room." }))).toEqual({ at: { x: 500, y: 300 }, removed: false, stale: false })
    expect(elementDrifted(byId.element!, { ...other, text: "Ideas need room." })).toBe(false)
  })
})

describe("pins that collide", () => {
  test("fan out to the right in order, and pins apart stay where they are", () => {
    const placed = spreadPins([
      { id: "a", left: 100, top: 100 },
      { id: "b", left: 104, top: 96 },
      { id: "c", left: 100 + PIN_STEP_PX + 2, top: 100 },
      { id: "d", left: 300, top: 300 },
    ])
    expect(placed.map((pin) => pin.left)).toEqual([100, 100 + PIN_STEP_PX, 100 + 2 * PIN_STEP_PX, 300])
    expect(placed[3]).toBe(placed[3])
    expect(PIN_COLLIDE_PX).toBeLessThan(PIN_STEP_PX)
    const touched = spreadPins([{ id: "a", left: 100, top: 100 }, { id: "b", left: 130, top: 100 }, { id: "c", left: 100, top: 160 }], PIN_STEP_TOUCH_PX)
    expect(touched.map((pin) => pin.left)).toEqual([100, 100 + PIN_STEP_TOUCH_PX, 100])
  })
})

describe("the composer's place", () => {
  test("stands to the right of its pin unless that lays it over what it is about, flips left at the right edge, and never leaves the sheet", () => {
    const size = { width: 304, height: 200 }
    const room = { width: 1000, height: 600 }
    expect(placeBeside({ left: 100, top: 300 }, size, room)).toEqual({ left: 100 + PIN_PX + 12, top: 300 - PIN_PX })
    expect(placeBeside({ left: 100, top: 300 }, size, room, { left: 50, right: 600, top: 280, bottom: 320 })).toEqual({ left: 8, top: 280 - 12 - 200 })
    expect(placeBeside({ left: 580, top: 300 }, size, room, { left: 50, right: 600, top: 280, bottom: 320 })).toEqual({ left: 580 + PIN_PX + 12, top: 300 - PIN_PX })
    expect(placeBeside({ left: 800, top: 300 }, size, room)).toEqual({ left: 800 - 12 - 304, top: 300 - PIN_PX })
    expect(placeBeside({ left: 800, top: 300 }, size, room, { left: 400, right: 820, top: 100, bottom: 500 })).toEqual({ left: 400 - 12 - 304, top: 300 - PIN_PX })
    expect(placeBeside({ left: 800, top: 300 }, size, room, { left: 100, right: 820, top: 250, bottom: 500 })).toEqual({ left: 800 + PIN_PX - 304, top: 250 - 12 - 200 })
    expect(placeBeside({ left: 800, top: 300 }, size, room, { left: 100, right: 820, top: 100, bottom: 300 })).toEqual({ left: 800 + PIN_PX - 304, top: 300 + 12 })
    expect(placeBeside({ left: 800, top: 300 }, size, room, { left: 100, right: 820, top: 100, bottom: 500 })).toEqual({ left: 800 - 12 - 304, top: 300 - PIN_PX })
    expect(placeBeside({ left: 700, top: 120 }, size, room, { left: 400, right: 900, top: 100, bottom: 140 })).toEqual({ left: 700 + PIN_PX - 304, top: 140 + 12 })
    const tall = { width: 304, height: 440 }
    const box = { left: 296, right: 472, top: 290, bottom: 374 }
    const placed = placeBeside({ left: 380, top: 340 }, tall, { width: 1000, height: 700 }, box)
    expect(placed).toEqual({ left: 472 + 12, top: 700 - 440 - 8 })
    expect(placed.left >= box.right || placed.left + tall.width <= box.left || placed.top >= box.bottom || placed.top + tall.height <= box.top).toBe(true)
    expect(placeBeside({ left: 780, top: 340 }, tall, { width: 1000, height: 700 }, { left: 696, right: 872, top: 290, bottom: 374 })).toEqual({ left: 696 - 12 - 304, top: 700 - 440 - 8 })
    expect(placeBeside({ left: 100, top: 10 }, size, room).top).toBe(8)
    expect(placeBeside({ left: 100, top: 590 }, size, room).top).toBe(600 - 200 - 8)
    expect(placeBeside({ left: 100, top: 300 }, size, { width: 300, height: 600 }).left).toBe(8)
  })
})

describe("the words", () => {
  test("a target reads as the element's words, the shape's first line, or its id; removed once gone", () => {
    expect(targetLabel({ shape: "page", element: { selector: "#t", text: "Title" }, at: { x: 0, y: 0 } }, page)).toBe("Title")
    expect(targetLabel({ shape: "page", element: { selector: "#t", text: "" }, at: { x: 0, y: 0 } }, page)).toBe("#t")
    expect(targetLabel({ shape: "note", at: { x: 0, y: 0 } }, rect)).toBe("Rename it")
    expect(targetLabel({ shape: "page", at: { x: 0, y: 0 } }, page)).toBe("page")
    expect(targetLabel({ shape: "note", at: { x: 0, y: 0 } }, undefined)).toBe("note · removed")
    expect(targetDetail({ shape: "page", element: { selector: "#t", text: "Title" }, at: { x: 0, y: 0 } }, page)).toBe("#t")
    expect(targetDetail({ shape: "note", at: { x: 0, y: 0 } }, rect)).toBe("note · rect")
    expect(targetDetail({ shape: "note", at: { x: 0, y: 0 } }, undefined)).toBe("note")
  })

  test("an age in the sheet's short voice, and an author by name", () => {
    const now = Date.parse("2026-09-23T12:00:00Z")
    expect(ageWord("2026-09-23T11:59:40Z", now)).toBe("just now")
    expect(ageWord("2026-09-23T11:55:00Z", now)).toBe("5m ago")
    expect(ageWord("2026-09-23T09:00:00Z", now)).toBe("3h ago")
    expect(ageWord("2026-09-20T12:00:00Z", now)).toBe("3d ago")
    expect(ageWord("nonsense", now)).toBe("")
    const names = { session: (id: string) => `session ${id}`, station: (id: string) => `station ${id}` }
    expect(authorWord("user", names)).toBe("you")
    expect(authorWord({ session: "s1" }, names)).toBe("session s1")
    expect(authorWord({ station: "c1" }, names)).toBe("station c1")
  })
})
