import type { BoardPatchInput, BoardReadBoard } from "../../../tend/src/handle"
import {
  BOARD_COLORS, BOARD_MAX_OPS_PER_PATCH, BOARD_MAX_SHAPES, BOARD_MAX_TEXT_CHARS, type BoardColor,
} from "../../../boards/src/board-geometry"
import { BOARD_BOX_TEXT_INSET_PX, boardTextWidth, fitBoxToText } from "../../../boards/src/board-text"
import { occupiedBy } from "./occupied-space"
import { checkDestination, reserverOver, vacantExtent } from "./drawing-guards"
import {
  identifier, type Destination, type Extent, type Point, type Shape,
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

type Cell = Extract<Shape, { kind: "rect" }>

const refuse = (detail: string): never => { throw new Error(`Table: ${detail}`) }
const isFinitePlace = (...values: number[]): boolean => values.every(Number.isFinite)

const INSET = 2 * BOARD_BOX_TEXT_INSET_PX
/** The narrowest and shortest cell: one short word on one line. */
export const TABLE_CELL_MIN = { w: 64, h: 32 } as const
/** How wide a fitted column grows before its words wrap. */
export const TABLE_FIT_MAX_WIDTH = 240
/** How far a coloured cell's mark stands inside the cell's edges. */
export const TABLE_MARK_INSET = 4

const MARK_ROOM = 2 * TABLE_MARK_INSET
const longestLine = (text: string): number => boardTextWidth(text) + INSET
const longestWord = (text: string): number =>
  Math.max(0, ...text.split(/\s+/u).filter(word => word.length > 0).map(boardTextWidth)) + INSET
const isBlank = (text: string): boolean => text.trim() === ""
const isMarked = (cell: TableCell): cell is { text: string; color: BoardColor } => cell.color !== null
/** Where each of `sizes` starts when they stand edge to edge from `from`. */
const startsOf = (sizes: readonly number[], from: number): number[] =>
  sizes.map((_, index) => sizes.slice(0, index).reduce((at, size) => at + size, from))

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
 *  and never narrower than its longest word with room for a mark around it,
 *  so no word is split and the daemon's re-fit leaves every cell as drawn. */
function widthsOf(input: TableGrid): number[] {
  return input.header.map((label, column) => {
    const texts = [label, ...input.rows.map(row => row[column]!.text)]
    const word = Math.max(...texts.map(longestWord)) + MARK_ROOM
    const asked = input.widths === "fit"
      ? Math.min(TABLE_FIT_MAX_WIDTH, Math.max(...texts.map(longestLine)) + MARK_ROOM)
      : input.widths[column]!
    return Math.ceil(Math.max(TABLE_CELL_MIN.w, asked, word))
  })
}

const fittedHeight = (text: string, w: number, least: number): number =>
  fitBoxToText({ id: "measure", kind: "rect", x: 0, y: 0, w, h: least, text }).h

const cellHeight = (text: string, w: number): number =>
  isBlank(text) ? TABLE_CELL_MIN.h : fittedHeight(text, w, TABLE_CELL_MIN.h)

/** A coloured cell's mark: a rounded box in the cell's colour holding its
 *  words, as wide as they are, inside the cell's neutral square. */
const markSize = (text: string, cellW: number): { w: number; h: number } => {
  const room = cellW - MARK_ROOM
  if (isBlank(text)) return { w: room, h: TABLE_CELL_MIN.h - MARK_ROOM }
  const w = Math.ceil(Math.min(room, longestLine(text)))
  return { w, h: fittedHeight(text, w, 1) }
}

const rowHeight = (cell: TableCell, w: number): number =>
  isMarked(cell) ? Math.max(TABLE_CELL_MIN.h, markSize(cell.text, w).h + MARK_ROOM) : cellHeight(cell.text, w)

const square = (id: string, x: number, y: number, w: number, h: number, text: string): Cell => ({
  id, kind: "rect", x, y, w, h, corners: "square", ...(isBlank(text) ? {} : { text }),
})

/** The table laid out from (0,0): a header band of square cells, then each
 *  row's square cells, all edge to edge, each coloured cell's mark on top. */
function layoutTable(input: TableGrid): { shapes: Cell[]; w: number; h: number } {
  const widths = widthsOf(input)
  const lefts = startsOf(widths, 0)
  const band = Math.max(...input.header.map((label, column) => cellHeight(label, widths[column]!)))
  const heights = input.rows.map(row => Math.max(...row.map((cell, column) => rowHeight(cell, widths[column]!))))
  const tops = startsOf(heights, band)

  const heads = input.header.map((label, column) => square(`${input.namespace}:head:${column}`, lefts[column]!, 0, widths[column]!, band, label))
  const cells = input.rows.flatMap((row, index) => row.flatMap((cell, column): Cell[] => {
    const x = lefts[column]!, y = tops[index]!, w = widths[column]!, h = heights[index]!
    const at = `${index}:${column}`
    if (!isMarked(cell)) return [square(`${input.namespace}:cell:${at}`, x, y, w, h, cell.text)]
    const mark = markSize(cell.text, w)
    return [
      square(`${input.namespace}:cell:${at}`, x, y, w, h, ""),
      {
        id: `${input.namespace}:mark:${at}`, kind: "rect",
        x: x + Math.floor((w - mark.w) / 2), y: y + Math.floor((h - mark.h) / 2), w: mark.w, h: mark.h,
        color: cell.color, ...(isBlank(cell.text) ? {} : { text: cell.text }),
      },
    ]
  }))
  return {
    shapes: [...heads, ...cells],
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

/** A table as native shapes on one grid, in one group: square cells edge to
 *  edge in the board's ink, a header band over the rows, every cell of a row
 *  sharing its height and every cell of a column its width; a coloured cell
 *  wears its colour on a rounded mark inside it. Ids are
 *  `<namespace>:head:<column>`, `<namespace>:cell:<row>:<column>` and
 *  `<namespace>:mark:<row>:<column>`, the group `<namespace>:table`, so the
 *  same input draws the same table. */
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

  const marked = input.rows.flat().filter(isMarked).length
  const drawn = input.header.length + input.rows.length * input.header.length + marked
  if (drawn > BOARD_MAX_OPS_PER_PATCH) refuse(`${drawn} shapes would exceed ${BOARD_MAX_OPS_PER_PATCH} operations in one patch; split the table.`)
  if (board.shapes.length + drawn > BOARD_MAX_SHAPES) refuse(`${drawn} more shapes would exceed the board's ${BOARD_MAX_SHAPES}.`)
  const reserve = reserverOver(board.shapes.map(shape => shape.id), refuse)
  const group = `${input.namespace}:table`
  if (board.shapes.some(shape => shape.group === group)) refuse(`the group ${group} is already drawn. Choose another namespace.`)

  const laid = layoutTable(input)
  const extent = { x: input.origin.x, y: input.origin.y, w: laid.w, h: laid.h }
  const clear = vacantExtent(extent, occupiedBy(board.shapes), "TD", refuse)
  if (!isFinitePlace(clear.x + laid.w, clear.y + laid.h)) refuse("layout coordinates overflow.")
  const shapes: Shape[] = laid.shapes.map(shape => ({ ...shape, id: reserve(shape.id), x: shape.x + clear.x, y: shape.y + clear.y, group }))
  return {
    basedOnRevision: board.revision,
    patch: { ...input.destination, ops: shapes.map(shape => ({ op: "add", shape })) },
    extent: clear,
    origin: { x: clear.x, y: clear.y },
  }
}
