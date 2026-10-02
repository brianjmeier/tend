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

/** Authored linked titles share these dimensions with the card and image.
 * A state row remains below the title; live details never alter authored fit. */
export const BOARD_LINK_TITLE = { insetX: 10, insetY: 8, px: 12.5, line: 17.5, stateRoom: 19.1 } as const

const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" })
const segmentsOf = (text: string): string[] => Array.from(graphemes.segment(text), (part) => part.segment)
/** Approximate columns, not font metrics. Tabs use the same four-column stops
 * as the native editor; combining sequences remain one indivisible unit. */
export const boardTextColumns = (text: string): number => segmentsOf(text).reduce(
  (columns, part) => columns + (part === "\t" ? 4 - columns % 4 : 1), 0,
)

/** How wide a label's longest line runs at the label's size. */
export const boardTextWidth = (text: string): number =>
  Math.max(...text.split("\n").map(line => boardTextColumns(line))) * BOARD_LABEL_CHAR_PX

/** Source-preserving visual slices. Explicit newlines separate paragraphs;
 * whitespace stays in its original order, and no grapheme is cut in half.
 * Width remains an estimate; native soft wrapping can differ at thresholds. */
export const wrapBoardText = (text: string, maxWidth: number): string[] => {
  const capacity = Math.max(1, Math.floor(maxWidth / BOARD_LABEL_CHAR_PX))
  const wrapped: string[] = []
  for (const paragraph of text.split("\n")) {
    const parts = segmentsOf(paragraph)
    if (parts.length === 0) {
      wrapped.push("")
      continue
    }
    let start = 0
    while (start < parts.length) {
      let end = start
      let columns = 0
      let lastBreak = start
      while (end < parts.length) {
        const part = parts[end]!
        const width = part === "\t" ? 4 - columns % 4 : 1
        if (end > start && columns + width > capacity) break
        columns += width
        end++
        if (/\s/u.test(part)) lastBreak = end
      }
      if (end < parts.length && lastBreak > start) end = lastBreak
      wrapped.push(parts.slice(start, end).join(""))
      start = end
    }
  }
  return wrapped
}

/* Wrapped once per shape object (BD-05). A board revision hands the canvas
   and the image the very same shape objects for every shape it did not
   touch, so their lines are wrapped once per revision rather than once per
   paint; a shape a revision replaced is a new object and is wrapped on its
   own. Shapes are never written to, so what was wrapped stays true. */
const wrappedOnce = <Shape extends object>(wrap: (shape: Shape) => readonly string[]): ((shape: Shape) => readonly string[]) => {
  const held = new WeakMap<Shape, readonly string[]>()
  return (shape) => {
    const standing = held.get(shape)
    if (standing !== undefined) return standing
    const lines = wrap(shape)
    held.set(shape, lines)
    return lines
  }
}

/** The words inside a box, wrapped to its usable width — the exact call
 *  the canvas and the image both make. */
export const boxTextLines: (shape: BoardBoxShape) => readonly string[] = wrappedOnce((shape) => {
  if (shape.text === undefined || shape.text === "") return []
  const linked = shape.link !== undefined
  const inset = linked ? BOARD_LINK_TITLE.insetX : BOARD_BOX_TEXT_INSET_PX
  const px = linked ? BOARD_LINK_TITLE.px : BOARD_TEXT_SIZE_PX.s
  return wrapBoardText(shape.text, Math.max(0, Math.abs(shape.w) - inset * 2) * BOARD_TEXT_SIZE_PX.s / px)
})

/** A free text shape's prose, wrapped at TEXT_SHAPE_MAX_WIDTH_PX scaled to
 *  the shape's size; explicit line breaks are kept. */
export const textShapeLines: (shape: BoardTextShape) => readonly string[] = wrappedOnce((shape) =>
  wrapBoardText(
    shape.text,
    ((shape.wrapWidth ?? TEXT_SHAPE_MAX_WIDTH_PX) * BOARD_TEXT_SIZE_PX.s) /
      BOARD_TEXT_SIZE_PX[shape.size ?? "s"],
  ),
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
  const linked = shape.link !== undefined
  const inset = (linked ? BOARD_LINK_TITLE.insetX : BOARD_BOX_TEXT_INSET_PX) * 2
  const char = BOARD_LABEL_CHAR_PX * (linked ? BOARD_LINK_TITLE.px / BOARD_TEXT_SIZE_PX.s : 1)
  const words = shape.text.split(/\s+/u).filter((word) => word.length > 0)
  const longest = words.reduce((widest, word) => Math.max(widest, boardTextColumns(word)), 0)
  const w = Math.max(shape.w, longest * char + inset)
  const lines = boxTextLines({ ...shape, w })
  const h = Math.max(
    shape.h,
    lines.length * (linked ? BOARD_LINK_TITLE.line : BOARD_TEXT_LINE_OF(BOARD_TEXT_SIZE_PX.s)) +
      (linked ? BOARD_LINK_TITLE.insetY * 2 + BOARD_LINK_TITLE.stateRoom : inset),
  )
  return w === shape.w && h === shape.h ? shape : { ...shape, w, h }
}
