import { describe, expect, test } from "bun:test"

import { noteAt, pressAt, roomOf } from "./quote"

const VIEW = { left: 0, top: 0, right: 1000, bottom: 700 }

describe("where Comment and its note box stand", () => {
  test("Comment stands just after and above the selection when there is room", () => {
    expect(pressAt({ left: 100, top: 200, right: 300, bottom: 220 }, { width: 120, height: 28 }, VIEW)).toEqual({ left: 306, top: 166 })
  })

  test("a line selected to the window's right edge keeps Comment inside the window", () => {
    expect(pressAt({ left: 400, top: 200, right: 1000, bottom: 220 }, { width: 120, height: 28 }, VIEW)).toEqual({ left: 872, top: 166 })
  })

  test("the note box opens below the selection, ending at its right edge, when it fits", () => {
    expect(noteAt({ left: 100, top: 200, right: 500, bottom: 220 }, { width: 360, height: 160 }, VIEW)).toEqual({ left: 140, top: 226 })
  })

  test("near the window's bottom the box opens above the selection, and never past either edge", () => {
    expect([noteAt({ left: 100, top: 600, right: 500, bottom: 620 }, { width: 360, height: 160 }, VIEW), noteAt({ left: 0, top: 10, right: 40, bottom: 690 }, { width: 360, height: 160 }, VIEW)]).toEqual([{ left: 140, top: 434 }, { left: 8, top: 8 }])
  })

  test("in a chat pane narrower than the window, Comment and the note box stay inside the pane", () => {
    const room = roomOf({ left: 300, top: 40, right: 700, bottom: 900 }, { width: 1000, height: 700 })
    expect(room).toEqual({ left: 300, top: 40, right: 700, bottom: 700 })
    expect([pressAt({ left: 400, top: 200, right: 700, bottom: 220 }, { width: 120, height: 28 }, room), noteAt({ left: 310, top: 200, right: 340, bottom: 220 }, { width: 360, height: 160 }, room)]).toEqual([
      { left: 572, top: 166 },
      { left: 308, top: 226 },
    ])
  })
})
