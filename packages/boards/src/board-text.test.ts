import { decodeBoardShape } from "./board-geometry"
import { describe, expect, test } from "bun:test"

import {
  BOARD_BOX_TEXT_INSET_PX,
  BOARD_LABEL_CHAR_PX,
  BOARD_TEXT_LINE_OF,
  BOARD_TEXT_SIZE_PX,
  TEXT_SHAPE_MAX_WIDTH_PX,
  boxTextLines,
  fitBoxToText,
  boxTextFits,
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

describe("fitBoxToText", () => {
  const box = (over: Partial<BoardBoxShape> = {}): BoardBoxShape => {
    const made = decodeBoardShape({
    id: "b",
    kind: "rect",
    x: 0,
    y: 0,
    w: 160,
    h: 60,
    ...over,
  }, "box", reason => { throw new Error(reason) })
    if (made.kind !== "rect" && made.kind !== "ellipse" && made.kind !== "diamond") throw new Error("Expected a box")
    return made
  }

  test("a paragraph grows the box's height, keeping its width", () => {
    const prose =
      "the daemon fits the box to the words the author wrote so a long label is never a refusal"
    const fitted = fitBoxToText(box({ text: prose }))
    expect(fitted.w).toBe(160)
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

  test("a box going to a board keeps the plain box layout; only a session link reserves the state row", () => {
    const words = { w: 60, h: 40, text: "row seven explainer" }
    expect(fitBoxToText(box({ ...words, link: { to: { session: "worker", board: "b-x" } } }))).toEqual(
      { ...fitBoxToText(box(words)), link: { to: { session: "worker", board: "b-x" } } },
    )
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

describe("wrapping once per revision", () => {
  test("a box's lines are wrapped once: the same shape object answers the identical lines", () => {
    const shape: BoardBoxShape = { id: "b", kind: "rect", x: 0, y: 0, w: 160, h: 60, text: "rank\nby project" }
    const first = boxTextLines(shape)
    for (let paint = 0; paint < 50; paint += 1) expect(boxTextLines(shape)).toBe(first)
    expect(first).toEqual(["rank", "by project"])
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

describe("text fits inside every box kind", () => {
  const decision = { id: "d", x: 0, y: 0, w: 320, h: 60, text: "Triggering event carries releaseStage beta?" }

  test("a diamond grows until its words sit inside the diamond, not the box around it", () => {
    const drawn = { ...decision, kind: "diamond" as const }
    expect(boxTextFits(drawn)).toBe(false)
    const fitted = fitBoxToText(drawn)
    expect(boxTextFits(fitted)).toBe(true)
    expect(boxTextLines(fitted).join("")).toBe(decision.text)
  })
  test("an ellipse grows until its words sit inside the ellipse", () => {
    expect(boxTextFits(fitBoxToText({ ...decision, kind: "ellipse", w: 200, h: 40 }))).toBe(true)
  })
  test("one short line through the middle has most of a small diamond's width", () => {
    const small = { id: "c", kind: "diamond" as const, x: 0, y: 0, w: 100, h: 40, text: "green?" }
    expect(boxTextLines(small)).toEqual(["green?"])
    expect(fitBoxToText(small)).toBe(small)
  })
  test("a diamond that already holds its words is left as drawn", () => {
    const roomy = { ...decision, kind: "diamond" as const, w: 760, h: 160 }
    expect(fitBoxToText(roomy)).toBe(roomy)
  })
})
