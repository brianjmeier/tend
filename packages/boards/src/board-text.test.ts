import { describe, expect, test } from "bun:test"

import {
  BOARD_BOX_TEXT_INSET_PX,
  BOARD_LABEL_CHAR_PX,
  BOARD_TEXT_LINE_OF,
  BOARD_TEXT_SIZE_PX,
  TEXT_SHAPE_MAX_WIDTH_PX,
  boxTextLines,
  fitBoxToText,
  textShapeLines,
  wrapBoardText,
  type BoardBoxShape,
} from "./board-text"

describe("wrapBoardText", () => {
  test("preserves repeated spaces, tabs and graphemes in visual line slices", () => {
    for (const text of ["  a  b  ", "a\tb", "👩‍💻é👩‍💻"]) {
      expect(wrapBoardText(text, 14).join("")).toBe(text)
    }
    expect(wrapBoardText("👩‍💻é", 7)).toEqual(["👩‍💻", "é"])
  })
  test("keeps explicit breaks and blank lines, and splits a word wider than the box", () => {
    expect(wrapBoardText("alpha beta\ngamma", 35)).toEqual(["alpha", " beta", "gamma"])
    expect(wrapBoardText("alpha\n\nbeta", 100)).toEqual(["alpha", "", "beta"])
    expect(wrapBoardText("abcdefghijk", 35)).toEqual(["abcde", "fghij", "k"])
  })
})

/* The fit: a box grows to hold what was written in it. Never shrinks — a
   box someone sized by hand keeps that size until the words outgrow it. */
describe("fitBoxToText", () => {
  const box = (over: Partial<BoardBoxShape> = {}): BoardBoxShape => ({
    id: "b",
    kind: "rect",
    x: 0,
    y: 0,
    w: 160,
    h: 60,
    ...over,
  })

  test("a paragraph grows the box's height, keeping its width", () => {
    const prose =
      "the daemon fits the box to the words the author wrote so a long label is never a refusal"
    const fitted = fitBoxToText(box({ text: prose }))
    expect(fitted.w).toBe(160)
    /* Five wrapped lines at the one line height, plus the inset above and
       below — the words no longer cross the stroke. */
    expect(boxTextLines(fitted).length).toBe(5)
    expect(fitted.h).toBe(5 * BOARD_TEXT_LINE_OF(BOARD_TEXT_SIZE_PX.s) + BOARD_BOX_TEXT_INSET_PX * 2)
    expect(fitted.h).toBeGreaterThan(60)
  })

  test("linked titles keep every source slice and reserve the state row", () => {
    const source = box({ w: 100, h: 40, text: "  title  words\nsecond\nthird", link: { session: "worker" } })
    const fitted = fitBoxToText(source)
    const lines = boxTextLines(fitted)
    expect(lines.join("")).toBe(source.text!.replaceAll("\n", ""))
    expect(fitted.h).toBeGreaterThanOrEqual(lines.length * 17.5 + 16 + 19.1)
  })

  test("one long word grows the width instead of being split", () => {
    const fitted = fitBoxToText(box({ w: 60, h: 40, text: "reconciliation" }))
    expect(fitted.w).toBe("reconciliation".length * BOARD_LABEL_CHAR_PX + BOARD_BOX_TEXT_INSET_PX * 2)
    expect(boxTextLines(fitted)).toEqual(["reconciliation"])
    expect(fitted.h).toBe(40)
  })

  test("a box that already fits, an empty one, and a backwards one come back untouched", () => {
    const roomy = box({ w: 400, h: 300, text: "go" })
    expect(fitBoxToText(roomy)).toBe(roomy)
    const bare = box({ w: 20, h: 10 })
    expect(fitBoxToText(bare)).toBe(bare)
    /* Mid-gesture the pen drags a rect out backwards; fitting it would
       fight the hand. */
    const backwards = box({ w: -160, h: -60, text: "a long label that would not fit" })
    expect(fitBoxToText(backwards)).toBe(backwards)
  })

  test("the fit never shrinks a box someone sized", () => {
    const wide = box({ w: 500, h: 400, text: "why this changed and what happens next" })
    expect(fitBoxToText(wide)).toEqual(wide)
  })
})

describe("textShapeLines", () => {
  const words = "the route is found once in the daemon so the canvas the image and the read-back agree"

  test("a free text wraps at the shared width, and a larger size fits fewer characters", () => {
    const small = textShapeLines({ id: "t", kind: "text", x: 0, y: 0, text: words })
    const large = textShapeLines({ id: "t", kind: "text", x: 0, y: 0, text: words, size: "l" })
    const widest = (lines: readonly string[]) => Math.max(...lines.map((line) => line.length))
    expect(widest(small)).toBeLessThanOrEqual(TEXT_SHAPE_MAX_WIDTH_PX / BOARD_LABEL_CHAR_PX)
    expect(widest(large)).toBeLessThanOrEqual(
      TEXT_SHAPE_MAX_WIDTH_PX / ((BOARD_LABEL_CHAR_PX * BOARD_TEXT_SIZE_PX.l) / BOARD_TEXT_SIZE_PX.s),
    )
    expect(large.length).toBeGreaterThan(small.length)
    expect(small.join("")).toBe(words)
  })

  test("explicit line breaks are kept", () => {
    expect(textShapeLines({ id: "t", kind: "text", x: 0, y: 0, text: "one\n\ntwo" })).toEqual([
      "one",
      "",
      "two",
    ])
  })
})

describe("BOARD_TEXT_LINE_OF", () => {
  test("one rule for both renderers: 14 at the label's size, scaled from there", () => {
    expect(BOARD_TEXT_LINE_OF(BOARD_TEXT_SIZE_PX.s)).toBe(14)
    expect(BOARD_TEXT_LINE_OF(BOARD_TEXT_SIZE_PX.m)).toBe(19)
    expect(BOARD_TEXT_LINE_OF(BOARD_TEXT_SIZE_PX.l)).toBe(28)
  })
})

/* A board revision hands the canvas and the image the same shape objects
   for every shape it did not touch, so their lines are wrapped once per
   revision, not once per paint (BD-05): the same shape answers the same
   lines, and only a shape the revision replaced is wrapped afresh. */
describe("wrapping once per revision", () => {
  test("a box's lines are wrapped once: the same shape object answers the identical lines", () => {
    const shape: BoardBoxShape = { id: "b", kind: "rect", x: 0, y: 0, w: 160, h: 60, text: "rank\nby project" }
    const first = boxTextLines(shape)
    for (let paint = 0; paint < 50; paint += 1) expect(boxTextLines(shape)).toBe(first)
    expect(first).toEqual(["rank", "by project"])
    /* A revision that replaced the shape wraps the new object on its own. */
    const replaced = { ...shape, w: 40 }
    expect(boxTextLines(replaced)).not.toBe(first)
    expect(boxTextLines(replaced)).toBe(boxTextLines(replaced))
  })

  test("a text shape's lines are wrapped once too", () => {
    const shape = { id: "t", kind: "text" as const, x: 0, y: 0, text: "model: sol, thinking high" }
    const first = textShapeLines(shape)
    expect(textShapeLines(shape)).toBe(first)
    expect(textShapeLines({ ...shape, size: "l" })).not.toBe(first)
  })
})
