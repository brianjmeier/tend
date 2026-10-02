import type { BoardPatchInput, BoardReadBoard } from "../../../tend/src/handle"
import {
  BOARD_COLORS, BOARD_MAX_OPS_PER_PATCH, BOARD_MAX_SHAPES, BOARD_MAX_TEXT_CHARS, type BoardColor,
} from "../../../boards/src/board-geometry"
import {
  BOARD_BOX_TEXT_INSET_PX, BOARD_TEXT_LINE_OF, BOARD_TEXT_SIZE_PX,
  boardTextWidth, fitBoxToText, textShapeLines,
} from "../../../boards/src/board-text"
import { occupiedBy } from "./occupied-space"
import { checkDestination, reserverOver, vacantExtent } from "./drawing-guards"
import {
  identifier, type Box, type Destination, type Extent, type Point, type Shape,
} from "./mermaid-flowchart"

export type TableCell = { text: string; color: BoardColor | null }

/** The table itself, wherever it lands. */
export type TableGrid = {
  /** The table's id: every shape id derives from it. Collisions refuse, never overwrite. */
  namespace: string
  header: readonly string[]
  rows: readonly (readonly TableCell[])[]
  /** Each column as wide as its widest words up to a cap, or the widths given. */
  widths: "fit" | readonly number[]
}

export type TableInput = TableGrid & {
  destination: Destination
  /** Full current destination read; use revision 0 and [] only for a new board. */
  board: BoardReadBoard
  origin: Point
}

type Label = Extract<Shape, { kind: "text" }>

const refuse = (detail: string): never => { throw new Error(`Table: ${detail}`) }
const isFinitePlace = (...values: number[]): boolean => values.every(Number.isFinite)

const INSET = 2 * BOARD_BOX_TEXT_INSET_PX
/** The narrowest and shortest cell: one short word on one line. */
export const TABLE_CELL_MIN = { w: 64, h: 32 } as const
/** How wide a fitted column grows before its words wrap. */
export const TABLE_FIT_MAX_WIDTH = 240
/** Space between neighbouring cells, so each cell's colour reads on its own outline. */
export const TABLE_CELL_GAP = 4
/** Space between the header's labels and the first row: past the board's
 *  text gap, so the daemon leaves the labels where they were drawn. */
export const TABLE_HEADER_GAP = 10

const longestLine = (text: string): number => boardTextWidth(text) + INSET
const longestWord = (text: string): number =>
  Math.max(0, ...text.split(/\s+/u).filter(word => word.length > 0).map(boardTextWidth)) + INSET
const isBlank = (text: string): boolean => text.trim() === ""
/** Where each of `sizes` starts when they stand in a line from `from`, a gap apart. */
const startsOf = (sizes: readonly number[], from: number): number[] =>
  sizes.map((_, index) => sizes.slice(0, index).reduce((at, size) => at + size + TABLE_CELL_GAP, from))

function checkTable(input: TableGrid): void {
  const { header, rows, widths } = input
  if (header.length === 0) refuse("the header names at least one column.")
  if (rows.length === 0) refuse("a table holds at least one row.")
  rows.forEach((row, index) => {
    if (row.length !== header.length) refuse(`row ${index + 1} holds ${row.length} cells; the header names ${header.length} columns.`)
  })
  if (widths !== "fit") {
    if (widths.length !== header.length) refuse(`${widths.length} widths were given for ${header.length} columns.`)
    widths.forEach((width, index) => {
      if (!Number.isFinite(width) || width <= 0) refuse(`column ${index + 1}'s width must be a positive number.`)
    })
  }
  header.forEach((label, column) => {
    if (label.length > BOARD_MAX_TEXT_CHARS) refuse(`header ${column + 1} runs past ${BOARD_MAX_TEXT_CHARS} characters.`)
  })
  rows.forEach((row, index) => row.forEach((cell, column) => {
    if (cell.text.length > BOARD_MAX_TEXT_CHARS) refuse(`row ${index + 1}, column ${column + 1} runs past ${BOARD_MAX_TEXT_CHARS} characters.`)
    if (cell.color !== null && !BOARD_COLORS.includes(cell.color)) {
      refuse(`row ${index + 1}, column ${column + 1}'s colour must be one of ${BOARD_COLORS.join(", ")}.`)
    }
  }))
}

/** A column's width: fitted to its widest line up to the cap, or as given,
 *  and never narrower than its longest word, so no word is split and the
 *  daemon's re-fit leaves every cell as drawn. */
function widthsOf(input: TableGrid): number[] {
  return input.header.map((label, column) => {
    const texts = [label, ...input.rows.map(row => row[column]!.text)]
    const word = Math.max(...texts.map(longestWord))
    const asked = input.widths === "fit"
      ? Math.min(TABLE_FIT_MAX_WIDTH, Math.max(...texts.map(longestLine)))
      : input.widths[column]!
    return Math.ceil(Math.max(TABLE_CELL_MIN.w, asked, word))
  })
}

const cellHeight = (text: string, w: number): number =>
  isBlank(text) ? TABLE_CELL_MIN.h : fitBoxToText({ id: "measure", kind: "rect", x: 0, y: 0, w, h: TABLE_CELL_MIN.h, text }).h

/** The table laid out from (0,0): the header's labels, then each row's cells. */
function layoutTable(input: TableGrid): { shapes: (Label | Box)[]; w: number; h: number } {
  const widths = widthsOf(input)
  const lefts = startsOf(widths, 0)
  const line = BOARD_TEXT_LINE_OF(BOARD_TEXT_SIZE_PX.s)

  const heads = input.header.flatMap((text, column) => {
    if (isBlank(text)) return []
    const label: Label = { id: `${input.namespace}:head:${column}`, kind: "text", x: lefts[column]! + BOARD_BOX_TEXT_INSET_PX, y: 0, text, wrapWidth: widths[column]! - INSET, bold: true }
    const h = textShapeLines(label).length * line
    return [{ label: { ...label, y: h / 2 }, h }]
  })
  const band = Math.max(0, ...heads.map(head => head.h))
  const heights = input.rows.map(row => Math.max(...row.map((cell, column) => cellHeight(cell.text, widths[column]!))))
  const tops = startsOf(heights, band === 0 ? 0 : band + TABLE_HEADER_GAP)

  const cells = input.rows.flatMap((row, index) => row.map((cell, column): Box => ({
    id: `${input.namespace}:cell:${index}:${column}`, kind: "rect", x: lefts[column]!, y: tops[index]!, w: widths[column]!, h: heights[index]!,
    ...(isBlank(cell.text) ? {} : { text: cell.text }), ...(cell.color === null ? {} : { color: cell.color }),
  })))
  return {
    shapes: [...heads.map(head => head.label), ...cells],
    w: lefts.at(-1)! + widths.at(-1)!,
    h: tops.at(-1)! + heights.at(-1)!,
  }
}

/** How much room a table takes, before it is placed anywhere. */
export function tableSize(input: TableGrid): { w: number; h: number } {
  checkTable(input)
  const { w, h } = layoutTable(input)
  return { w, h }
}

/** A table as native shapes on one grid: the header as bold labels over its
 *  columns, each cell a box sized so every cell of a row shares its height
 *  and every cell of a column its width. Ids are `<namespace>:head:<column>`
 *  and `<namespace>:cell:<row>:<column>`, so the same input draws the same table. */
export function boardTable(input: TableInput): {
  basedOnRevision: number; patch: BoardPatchInput; extent: Extent; origin: Point
} {
  const board = input.board
  if (!("shapes" in board)) return refuse("a full board read is required.")
  if (!Number.isSafeInteger(board.revision) || board.revision < 0) refuse("invalid board revision.")
  checkDestination(input.destination, refuse)
  if (!identifier.test(input.namespace)) refuse("namespace must be a letter followed by up to 23 letters, digits or underscores.")
  if (!isFinitePlace(input.origin.x, input.origin.y)) refuse("origin must be finite.")
  checkTable(input)

  const labelled = input.header.filter(label => !isBlank(label)).length
  const drawn = labelled + input.rows.length * input.header.length
  if (drawn > BOARD_MAX_OPS_PER_PATCH) refuse(`${drawn} shapes would exceed ${BOARD_MAX_OPS_PER_PATCH} operations in one patch; split the table.`)
  if (board.shapes.length + drawn > BOARD_MAX_SHAPES) refuse(`${drawn} more shapes would exceed the board's ${BOARD_MAX_SHAPES}.`)
  const reserve = reserverOver(board.shapes.map(shape => shape.id), refuse)

  const laid = layoutTable(input)
  const extent = { x: input.origin.x, y: input.origin.y, w: laid.w, h: laid.h }
  const clear = vacantExtent(extent, occupiedBy(board.shapes), "TD", refuse)
  if (!isFinitePlace(clear.x + laid.w, clear.y + laid.h)) refuse("layout coordinates overflow.")
  const shapes: Shape[] = laid.shapes.map(shape => ({ ...shape, id: reserve(shape.id), x: shape.x + clear.x, y: shape.y + clear.y }))
  return {
    basedOnRevision: board.revision,
    patch: { ...input.destination, ops: shapes.map(shape => ({ op: "add", shape })) },
    extent: clear,
    origin: { x: clear.x, y: clear.y },
  }
}
