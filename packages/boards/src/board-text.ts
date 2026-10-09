
import { isBoxKind, linkedSession, type BoardRecord, type BoardShape, type BoardTextSize } from "./board-geometry"

export type BoardBoxShape = Extract<BoardShape, { kind: "rect" | "ellipse" | "diamond" }>
export type BoardTextShape = Extract<BoardShape, { kind: "text" }>

export const BOARD_BOX_TEXT_INSET_PX = 8

export const BOARD_LABEL_CHAR_PX = 7

export const BOARD_TEXT_SIZE_PX: Record<BoardTextSize, number> = { s: 12, m: 16, l: 24 }

export const BOARD_TEXT_LINE_OF = (px: number): number => Math.round((px * 14) / BOARD_TEXT_SIZE_PX.s)

export const TEXT_SHAPE_MAX_WIDTH_PX = 320

export const BOARD_LINK_TITLE = { insetX: 10, insetY: 8, px: 12.5, line: 17.5, stateRoom: 19.1 } as const

const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" })
const segmentsOf = (text: string): string[] => Array.from(graphemes.segment(text), (part) => part.segment)
export const boardTextColumns = (text: string): number => segmentsOf(text).reduce(
  (columns, part) => columns + (part === "\t" ? 4 - columns % 4 : 1), 0,
)

export const boardTextWidth = (text: string): number =>
  Math.max(...text.split("\n").map(line => boardTextColumns(line))) * BOARD_LABEL_CHAR_PX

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

const insetOf = (shape: BoardBoxShape): number => linkedSession(shape.link) !== null ? BOARD_LINK_TITLE.insetX : BOARD_BOX_TEXT_INSET_PX

const lineHeightOf = (shape: BoardBoxShape): number => linkedSession(shape.link) !== null ? BOARD_LINK_TITLE.line : BOARD_TEXT_LINE_OF(BOARD_TEXT_SIZE_PX.s)

const widthAtBlockEdge = (shape: BoardBoxShape, blockHeight: number): number => {
  const w = Math.abs(shape.w)
  const reach = Math.min(1, blockHeight / Math.max(1, Math.abs(shape.h)))
  if (shape.kind === "diamond") return w * (1 - reach)
  if (shape.kind === "ellipse") return w * Math.sqrt(1 - reach * reach)
  return w
}

const roomFor = (shape: BoardBoxShape, lineCount: number): number =>
  Math.max(0, widthAtBlockEdge(shape, lineCount * lineHeightOf(shape)) - insetOf(shape) * 2)

const wrapInBox = (shape: BoardBoxShape, text: string): string[] => {
  const px = linkedSession(shape.link) !== null ? BOARD_LINK_TITLE.px : BOARD_TEXT_SIZE_PX.s
  const scale = BOARD_TEXT_SIZE_PX.s / px
  let lines = wrapBoardText(text, roomFor(shape, 1) * scale)
  for (let pass = 0; pass < 6; pass++) {
    const next = wrapBoardText(text, roomFor(shape, lines.length) * scale)
    if (next.length === lines.length) return next
    lines = next
  }
  return lines
}

export const boxTextLines: (shape: BoardBoxShape) => readonly string[] = wrappedOnce((shape) => {
  if (shape.text === undefined || shape.text === "") return []
  return wrapInBox(shape, shape.text)
})

export const boxTextFits = (shape: BoardBoxShape): boolean => {
  const lines = boxTextLines(shape)
  if (lines.length === 0) return true
  const char = BOARD_LABEL_CHAR_PX * (linkedSession(shape.link) !== null ? BOARD_LINK_TITLE.px / BOARD_TEXT_SIZE_PX.s : 1)
  const widest = Math.max(...lines.map((line) => boardTextColumns(line) * char))
  const block = lines.length * lineHeightOf(shape)
  return widest <= roomFor(shape, lines.length) + 0.5 && block + insetOf(shape) * 2 <= Math.abs(shape.h) + 0.5
}

export const textShapeLines: (shape: BoardTextShape) => readonly string[] = wrappedOnce((shape) =>
  wrapBoardText(
    shape.text,
    ((shape.wrapWidth ?? TEXT_SHAPE_MAX_WIDTH_PX) * BOARD_TEXT_SIZE_PX.s) /
      BOARD_TEXT_SIZE_PX[shape.size ?? "s"],
  ),
)

export const fitBoxToText = (shape: BoardBoxShape): BoardBoxShape => {
  if (shape.text === undefined || shape.text === "") return shape
  if (shape.w <= 0 || shape.h <= 0) return shape
  const linked = linkedSession(shape.link) !== null
  const inset = insetOf(shape) * 2
  const char = BOARD_LABEL_CHAR_PX * (linked ? BOARD_LINK_TITLE.px / BOARD_TEXT_SIZE_PX.s : 1)
  const words = shape.text.split(/\s+/u).filter((word) => word.length > 0)
  const longest = words.reduce((widest, word) => Math.max(widest, boardTextColumns(word)), 0)
  if (shape.kind === "rect") {
    const w = Math.max(shape.w, longest * char + inset)
    const lines = boxTextLines({ ...shape, w })
    const h = Math.max(
      shape.h,
      lines.length * lineHeightOf(shape) + (linked ? BOARD_LINK_TITLE.insetY * 2 + BOARD_LINK_TITLE.stateRoom : inset),
    )
    return w === shape.w && h === shape.h ? shape : { ...shape, w, h }
  }
  let grown: BoardBoxShape = { ...shape, w: Math.max(shape.w, Math.ceil(longest * char + inset)) }
  for (let step = 0; !boxTextFits(grown) && step < 60; step++) {
    grown = grown.h * 1.6 < grown.w
      ? { ...grown, h: Math.ceil(grown.h * 1.12) }
      : { ...grown, w: Math.ceil(grown.w * 1.12) }
  }
  return grown.w === shape.w && grown.h === shape.h ? shape : grown
}

export const fitBoardBoxes = (board: BoardRecord): BoardRecord => {
  let changed = false
  const shapes = board.shapes.map((shape) => {
    if (!isBoxKind(shape.kind)) return shape
    const fitted = fitBoxToText(shape as BoardBoxShape)
    if (fitted !== shape) changed = true
    return fitted
  })
  return changed ? { ...board, shapes } : board
}
