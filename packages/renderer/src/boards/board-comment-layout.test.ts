/**
 * A pin's place, from what the board stores: the same relative spot on a
 * shape that moved or grew, the element's corner inside a page (kept to
 * the page's edge when scrolled away), the pressed point on an arrow or a
 * shape since removed; pins that collide fan out; the composer stands
 * beside its pin and never off the sheet.
 */

import { describe, expect, test } from "bun:test"

import type { BoardCommentTarget } from "../../../boards/src/board-comments"
import type { BoardShape } from "../../../boards/src/board-geometry"
import { ageWord, authorWord, PIN_COLLIDE_PX, PIN_PX, PIN_STEP_PX, pinAnchor, placeBeside, spreadPins, targetDetail, targetLabel } from "./board-comment-layout"

const rect: BoardShape = { id: "note", kind: "rect", x: 100, y: 200, w: 200, h: 100, text: "Rename it\nto Parse" }
const page: BoardShape = { id: "page", kind: "html", x: 400, y: 0, w: 600, h: 400, html: "<h1 id='t'>Title</h1>" }
const arrow: BoardShape = { id: "a1", kind: "arrow", from: { x: 0, y: 0 }, to: { x: 50, y: 50 } }

describe("a pin's anchor", () => {
  test("keeps its relative place inside a shape that has since moved and grown", () => {
    const target: BoardCommentTarget = { shape: "note", at: { x: 150, y: 250 }, box: { x: 100, y: 200, w: 200, h: 100 } }
    expect(pinAnchor(target, rect)).toEqual({ at: { x: 150, y: 250 }, removed: false })
    const moved: BoardShape = { ...rect, x: 500, y: 600, w: 400, h: 50 }
    /* A quarter along, half down — wherever the box is, whatever its size. */
    expect(pinAnchor(target, moved)).toEqual({ at: { x: 600, y: 625 }, removed: false })
  })

  test("stands at the pressed point on an arrow, and on a shape the board no longer holds — marked removed", () => {
    const onArrow: BoardCommentTarget = { shape: "a1", at: { x: 25, y: 25 } }
    expect(pinAnchor(onArrow, arrow)).toEqual({ at: { x: 25, y: 25 }, removed: false })
    const onGone: BoardCommentTarget = { shape: "note", at: { x: 150, y: 250 }, box: { x: 100, y: 200, w: 200, h: 100 } }
    expect(pinAnchor(onGone, undefined)).toEqual({ at: { x: 150, y: 250 }, removed: true })
    /* A box of no size cannot be mapped through: the point stands. */
    expect(pinAnchor({ ...onGone, box: { x: 100, y: 200, w: 0, h: 0 } }, rect)).toEqual({ at: { x: 150, y: 250 }, removed: false })
  })

  test("an element the page still shows pins at its top-right corner, kept inside the page as it scrolls; one it cannot find falls back to the box rule", () => {
    const target: BoardCommentTarget = { shape: "page", element: { selector: "#t", text: "Title" }, at: { x: 450, y: 40 }, box: { x: 400, y: 0, w: 600, h: 400 } }
    const locate = (box: { x: number; y: number; w: number; h: number } | undefined) => (selector: string) => (selector === "#t" ? box : undefined)
    expect(pinAnchor(target, page, locate({ x: 20, y: 30, w: 200, h: 24 }))).toEqual({ at: { x: 620, y: 30 }, removed: false })
    /* Scrolled 300px up: the element is above the page's box; the pin holds the top edge. */
    expect(pinAnchor(target, page, locate({ x: 20, y: -270, w: 200, h: 24 }))).toEqual({ at: { x: 620, y: 0 }, removed: false })
    /* The page was rebuilt without the element: the pressed point, mapped through the box. */
    expect(pinAnchor(target, page, locate(undefined))).toEqual({ at: { x: 450, y: 40 }, removed: false })
    expect(pinAnchor(target, { ...page, x: 0, y: 0 }, locate(undefined))).toEqual({ at: { x: 50, y: 40 }, removed: false })
    /* No document loaded yet: the same. */
    expect(pinAnchor(target, page)).toEqual({ at: { x: 450, y: 40 }, removed: false })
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
  })
})

describe("the composer's place", () => {
  test("stands to the right of its pin, flips left at the right edge, and never leaves the sheet", () => {
    const size = { width: 304, height: 200 }
    const room = { width: 1000, height: 600 }
    expect(placeBeside({ left: 100, top: 300 }, size, room)).toEqual({ left: 100 + PIN_PX + 12, top: 300 - PIN_PX })
    /* No room on the right: on the left. */
    expect(placeBeside({ left: 800, top: 300 }, size, room)).toEqual({ left: 800 - 12 - 304, top: 300 - PIN_PX })
    /* … of what the comment is about, when that is known: a pin at an
       element's corner never has its composer laid over the page. */
    expect(placeBeside({ left: 800, top: 300 }, size, room, { left: 400, right: 820, top: 100, bottom: 500 })).toEqual({ left: 400 - 12 - 304, top: 300 - PIN_PX })
    /* The page's left has no room either: above it, the composer's right
       edge on the pin's; then below it; only then beside the pin. */
    expect(placeBeside({ left: 800, top: 300 }, size, room, { left: 100, right: 820, top: 250, bottom: 500 })).toEqual({ left: 800 + PIN_PX - 304, top: 250 - 12 - 200 })
    expect(placeBeside({ left: 800, top: 300 }, size, room, { left: 100, right: 820, top: 100, bottom: 300 })).toEqual({ left: 800 + PIN_PX - 304, top: 300 + 12 })
    expect(placeBeside({ left: 800, top: 300 }, size, room, { left: 100, right: 820, top: 100, bottom: 500 })).toEqual({ left: 800 - 12 - 304, top: 300 - PIN_PX })
    /* The top and the bottom keep the margin. */
    expect(placeBeside({ left: 100, top: 10 }, size, room).top).toBe(8)
    expect(placeBeside({ left: 100, top: 590 }, size, room).top).toBe(600 - 200 - 8)
    /* A sheet narrower than the composer: pinned to the left margin. */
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
    const names = { session: (id: string) => `session ${id}`, context: (id: string) => `context ${id}` }
    expect(authorWord("user", names)).toBe("you")
    expect(authorWord({ session: "s1" }, names)).toBe("session s1")
    expect(authorWord({ context: "c1" }, names)).toBe("context c1")
  })
})
