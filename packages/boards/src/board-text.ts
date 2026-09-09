/**
 * Text inside a board box has no native SVG wrapping. Keep the line-breaking
 * deterministic so the live canvas and `board.read({ as: "image" })` paint the
 * same words without rewriting the authored text.
 *
 * The fit lives here too: a box GROWS to hold what was written in it, so a
 * long label is never a refusal and never crosses a stroke. Pure and
 * node-free — the daemon fits at patch time, the canvas fits optimistically,
 * and both land on the same numbers.
 */

import type { BoardShape, BoardTextSize } from "./board-geometry"

/** The kinds that are a box: the same four numbers, drawn differently. */
export type BoardBoxShape = Extract<BoardShape, { kind: "rect" | "ellipse" | "diamond" }>
export type BoardTextShape = Extract<BoardShape, { kind: "text" }>

/** The breathing room between a box's stroke and its label. */
export const BOARD_BOX_TEXT_INSET_PX = 8

/** Helvetica/Arial at the board label's 12px size is roughly this wide per
 * character. The estimate is deliberately conservative: a short line is
 * preferable to prose crossing a box's stroke. */
export const BOARD_LABEL_CHAR_PX = 7

/** A text shape's three sizes in board px. The one table: the canvas, the
 *  image and the fit all read the same numbers. */
export const BOARD_TEXT_SIZE_PX: Record<BoardTextSize, number> = { s: 12, m: 16, l: 24 }

/** ONE line-height rule for every text on a board. The canvas and the SVG
 *  paint the same words, so they step down the page by the same number of
 *  pixels — 14 at the label's 12px, scaled and rounded from there. */
export const BOARD_TEXT_LINE_OF = (px: number): number => Math.round((px * 14) / BOARD_TEXT_SIZE_PX.s)

/** How wide a free text shape's prose runs before it wraps, at the small
 *  size; a larger size wraps at the same width, so fewer characters fit. */
export const TEXT_SHAPE_MAX_WIDTH_PX = 320

const splitLongWord = (word: string, capacity: number): string[] => {
  const letters = Array.from(word)
  const pieces: string[] = []
  for (let start = 0; start < letters.length; start += capacity) {
    pieces.push(letters.slice(start, start + capacity).join(""))
  }
  return pieces
}

/** Wrap prose to a box's usable width while preserving explicit line breaks.
 * Words are kept whole when they fit; one word wider than the box is split so
 * it cannot reintroduce the overflow this layout prevents. */
export const wrapBoardText = (text: string, maxWidth: number): string[] => {
  const capacity = Math.max(1, Math.floor(maxWidth / BOARD_LABEL_CHAR_PX))
  const wrapped: string[] = []

  for (const explicitLine of text.split("\n")) {
    const words = explicitLine.trim().split(/\s+/u).filter((word) => word.length > 0)
    if (words.length === 0) {
      wrapped.push("")
      continue
    }

    let line = ""
    let lineLength = 0
    for (const word of words) {
      const wordLength = Array.from(word).length
      const candidateLength = lineLength + (line.length === 0 ? 0 : 1) + wordLength
      if (candidateLength <= capacity) {
        line = line.length === 0 ? word : `${line} ${word}`
        lineLength = candidateLength
        continue
      }
      if (line.length > 0) {
        wrapped.push(line)
        line = ""
        lineLength = 0
      }
      if (wordLength <= capacity) {
        line = word
        lineLength = wordLength
        continue
      }
      const pieces = splitLongWord(word, capacity)
      wrapped.push(...pieces.slice(0, -1))
      line = pieces.at(-1) ?? ""
      lineLength = Array.from(line).length
    }
    if (line.length > 0) wrapped.push(line)
  }

  return wrapped
}

/** The words inside a box, wrapped to its usable width — the exact call
 *  the canvas and the image both make. */
export const boxTextLines = (shape: BoardBoxShape): string[] =>
  shape.text === undefined || shape.text === ""
    ? []
    : wrapBoardText(
        shape.text,
        Math.max(0, Math.abs(shape.w) - BOARD_BOX_TEXT_INSET_PX * 2),
      )

/** A free text shape's prose, wrapped at TEXT_SHAPE_MAX_WIDTH_PX scaled to
 *  the shape's size; explicit line breaks are kept. */
export const textShapeLines = (shape: BoardTextShape): string[] =>
  wrapBoardText(
    shape.text,
    ((shape.wrapWidth ?? TEXT_SHAPE_MAX_WIDTH_PX) * BOARD_TEXT_SIZE_PX.s) /
      BOARD_TEXT_SIZE_PX[shape.size ?? "s"],
  )

/** The box GROWN so its text fits — never shrunk, so a box someone sized by
 *  hand keeps that size until the words outgrow it.
 *
 *  Width first, to the longest single word, so no word is ever split; then
 *  height, to the lines that wrap at that width. A box with no text, a box
 *  that already fits, and a box drawn backwards mid-gesture (a negative w or
 *  h) all come back as the very same object. */
export const fitBoxToText = (shape: BoardBoxShape): BoardBoxShape => {
  if (shape.text === undefined || shape.text === "") return shape
  if (shape.w <= 0 || shape.h <= 0) return shape
  const inset = BOARD_BOX_TEXT_INSET_PX * 2
  const words = shape.text.split(/\s+/u).filter((word) => word.length > 0)
  const longest = words.reduce((widest, word) => Math.max(widest, Array.from(word).length), 0)
  const w = Math.max(shape.w, longest * BOARD_LABEL_CHAR_PX + inset)
  const lines = wrapBoardText(shape.text, Math.max(0, w - inset))
  const h = Math.max(
    shape.h,
    lines.length * BOARD_TEXT_LINE_OF(BOARD_TEXT_SIZE_PX.s) + inset,
  )
  return w === shape.w && h === shape.h ? shape : { ...shape, w, h }
}
