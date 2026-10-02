import { expect, test } from "bun:test"
import type { BoardReadBoard } from "../../../tend/src/handle"
import { BOARD_MAX_OPS_PER_PATCH, BOARD_MAX_SHAPES, BOARD_MAX_TEXT_CHARS, decodeBoardShape, type BoardShape } from "../../../boards/src/board-geometry"
import { boardShapeBounds } from "../../../boards/src/board-layout"
import { boxTextLines } from "../../../boards/src/board-text"
import { applyBoardPatch } from "../../../../apps/daemon/src/sessions/session-boards"
import { boardTable, TABLE_FIT_MAX_WIDTH, type TableCell, type TableInput } from "./board-table"

type Cell = Extract<BoardShape, { kind: "rect" }>

const plain = (...texts: string[]): TableCell[] => texts.map(text => ({ text, color: null }))

const ledger = (overrides: Partial<TableInput> = {}): TableInput => ({
  destination: { station: "review", board: "pr" },
  board: { revision: 3, shapes: [] },
  namespace: "ledger",
  origin: { x: 100, y: 200 },
  header: ["Finding", "Round 1", "Round 2"],
  rows: [
    [{ text: "Cache key ignores the tenant, so two workspaces share one entry", color: null }, { text: "open", color: "amber" }, { text: "fixed", color: "green" }],
    [{ text: "Typo in the log line", color: null }, { text: "won't fix", color: "muted" }, { text: "", color: null }],
  ],
  widths: "fit",
  ...overrides,
})

const drawnOf = (input: TableInput) => boardTable(input).patch.ops.map(op => {
  if (op.op !== "add") throw new Error("A table only adds shapes")
  return decodeBoardShape(op.shape, "table", detail => { throw new Error(detail) })
})
const cellsOf = (shapes: BoardShape[]) => shapes.filter((shape): shape is Cell => shape.kind === "rect")
const byId = (shapes: BoardShape[], id: string) => cellsOf(shapes).find(shape => shape.id === id)!
const cell = (shapes: BoardShape[], row: number, column: number) => byId(shapes, `ledger:cell:${row}:${column}`)
const mark = (shapes: BoardShape[], row: number, column: number) => byId(shapes, `ledger:mark:${row}:${column}`)
const head = (shapes: BoardShape[], column: number) => byId(shapes, `ledger:head:${column}`)
const isInside = (inner: Cell, outer: Cell): boolean =>
  inner.x >= outer.x && inner.y >= outer.y && inner.x + inner.w <= outer.x + outer.w && inner.y + inner.h <= outer.y + outer.h

test("cells stand edge to edge: every column shares one left edge and width, every row one top edge and height", () => {
  const shapes = drawnOf(ledger())
  for (const column of [0, 1, 2]) {
    expect(new Set([0, 1].map(row => cell(shapes, row, column).x)).size).toBe(1)
    expect(new Set([0, 1].map(row => cell(shapes, row, column).w)).size).toBe(1)
  }
  for (const row of [0, 1]) {
    expect(new Set([0, 1, 2].map(column => cell(shapes, row, column).y)).size).toBe(1)
    expect(new Set([0, 1, 2].map(column => cell(shapes, row, column).h)).size).toBe(1)
  }
  const first = cell(shapes, 0, 0), second = cell(shapes, 0, 1), below = cell(shapes, 1, 0)
  expect(second.x).toBe(first.x + first.w)
  expect(below.y).toBe(first.y + first.h)
  expect(first.x).toBe(100)
})

test("the header is a band of square cells over the columns, sharing the first row's top edge", () => {
  const shapes = drawnOf(ledger())
  expect([0, 1, 2].map(column => head(shapes, column).text)).toEqual(["Finding", "Round 1", "Round 2"])
  for (const column of [0, 1, 2]) {
    const label = head(shapes, column), below = cell(shapes, 0, column)
    expect([label.x, label.w]).toEqual([below.x, below.w])
    expect(label.y + label.h).toBe(below.y)
    expect(label.y).toBe(200)
  }
  expect(shapes.some(shape => shape.kind === "text")).toBe(false)
})

test("every grid cell is square and in the board's ink; a colour rides a rounded mark inside its cell", () => {
  const shapes = drawnOf(ledger())
  const grid = cellsOf(shapes).filter(shape => !shape.id.includes(":mark:"))
  expect(grid).toHaveLength(9)
  expect(grid.every(shape => shape.corners === "square" && shape.color === undefined)).toBe(true)
  const open = mark(shapes, 0, 1)
  expect([open.color, open.text, open.corners]).toEqual(["amber", "open", undefined])
  expect(isInside(open, cell(shapes, 0, 1))).toBe(true)
  expect(cell(shapes, 0, 1).text).toBeUndefined()
  expect(mark(shapes, 0, 2).color).toBe("green")
  expect(mark(shapes, 1, 1).color).toBe("muted")
})

test("the whole table is one group, so it moves and selects as one", () => {
  const shapes = drawnOf(ledger())
  expect(new Set(shapes.map(shape => shape.group))).toEqual(new Set(["ledger:table"]))
  const grouped: BoardReadBoard = { revision: 1, shapes: [{ id: "other", kind: "rect", x: -900, y: -900, w: 10, h: 10, group: "ledger:table" }] }
  expect(() => boardTable(ledger({ board: grouped }))).toThrow("Table: the group ledger:table is already drawn")
})

test("a long finding wraps at the fitted cap and its row grows; short columns stay narrow", () => {
  const shapes = drawnOf(ledger())
  const finding = cell(shapes, 0, 0), state = cell(shapes, 0, 1)
  expect(finding.w).toBe(TABLE_FIT_MAX_WIDTH)
  expect(boxTextLines(finding).length).toBeGreaterThan(1)
  expect(state.w).toBeLessThan(finding.w)
  expect(state.h).toBe(finding.h)
  expect(cell(shapes, 1, 0).h).toBeLessThan(finding.h)
})

test("every cell already fits its words, so the daemon's fit leaves the grid as drawn", () => {
  const plan = boardTable(ledger({ rows: [plain("supercalifragilisticexpialidocious-and-more", "a\nb\nc", "")] }))
  const applied = applyBoardPatch(undefined, "pr", plan.patch.ops, () => false, { create: true })!.pr!
  const sent = plan.patch.ops.flatMap(op => op.op === "add" ? [op.shape] : [])
  expect(applied.shapes).toEqual(sent as BoardShape[])
})

test("a blank header label or cell draws an empty square; plain cells hold their words in ink", () => {
  const shapes = drawnOf(ledger({ header: ["", "Option A"], rows: [[{ text: "Case 1", color: null }, { text: "wins", color: "green" }]] }))
  expect(head(shapes, 0).text).toBeUndefined()
  expect(cell(shapes, 0, 0).text).toBe("Case 1")
  expect(cell(shapes, 0, 0).color).toBeUndefined()
  expect(mark(shapes, 0, 1).text).toBe("wins")
  const plain = drawnOf(ledger())
  expect(cell(plain, 1, 2).text).toBeUndefined()
  expect(plain.some(shape => shape.id === "ledger:mark:1:2")).toBe(false)
})

test("given widths are kept, but a column never narrows past its longest word", () => {
  const shapes = drawnOf(ledger({ widths: [300, 50, 120] }))
  expect(cell(shapes, 0, 0).w).toBe(300)
  expect(cell(shapes, 0, 1).w).toBeGreaterThan(50)
  expect(cell(shapes, 0, 2).w).toBe(120)
})

test("the same input draws the same ids and geometry", () => {
  expect(boardTable(ledger())).toEqual(boardTable(ledger()))
  expect(drawnOf(ledger()).map(shape => shape.id)).toEqual([
    "ledger:head:0", "ledger:head:1", "ledger:head:2",
    "ledger:cell:0:0", "ledger:cell:0:1", "ledger:mark:0:1", "ledger:cell:0:2", "ledger:mark:0:2",
    "ledger:cell:1:0", "ledger:cell:1:1", "ledger:mark:1:1", "ledger:cell:1:2",
  ])
})

test("a table moves down past what is already drawn where it would land, and says where", () => {
  const board: BoardReadBoard = { revision: 4, shapes: [{ id: "plan", kind: "rect", x: 80, y: 180, w: 200, h: 100 }] }
  const plan = boardTable(ledger({ board }))
  expect(plan.origin.x).toBe(100)
  expect(plan.origin.y).toBeGreaterThan(280)
  expect(plan.basedOnRevision).toBe(4)
})

test("past the patch or board bounds it refuses, naming the bound, and never cuts rows", () => {
  const many = Array.from({ length: BOARD_MAX_OPS_PER_PATCH }, (_, index) => plain(`row ${index}`, "x", "y"))
  expect(() => boardTable(ledger({ rows: many }))).toThrow(`would exceed ${BOARD_MAX_OPS_PER_PATCH} operations in one patch; split the table`)
  const crowded: BoardReadBoard = { revision: 1, shapes: Array.from({ length: BOARD_MAX_SHAPES - 5 }, (_, index) => ({ id: `s${index}`, kind: "rect" as const, x: index * 10, y: -1000, w: 5, h: 5 })) }
  expect(() => boardTable(ledger({ board: crowded }))).toThrow(`would exceed the board's ${BOARD_MAX_SHAPES}`)
})

test("a ragged row, mismatched widths, an oversized cell or a taken id refuses before any shape", () => {
  expect(() => boardTable(ledger({ rows: [plain("only one")] }))).toThrow("row 1 holds 1 cells; the header names 3 columns")
  expect(() => boardTable(ledger({ widths: [100] }))).toThrow("1 widths were given for 3 columns")
  expect(() => boardTable(ledger({ widths: [100, 0, 100] }))).toThrow("column 2's width must be a positive number")
  expect(() => boardTable(ledger({ rows: [plain("a", "b", "c".repeat(BOARD_MAX_TEXT_CHARS + 1))] }))).toThrow("row 1, column 3 runs past")
  expect(() => boardTable(ledger({ header: [] }))).toThrow("the header names at least one column")
  expect(() => boardTable(ledger({ rows: [] }))).toThrow("a table holds at least one row")
  expect(() => boardTable(ledger({ namespace: "9bad" }))).toThrow("Table: namespace")
  const taken: BoardReadBoard = { revision: 1, shapes: [{ id: "ledger:cell:0:0", kind: "rect", x: -900, y: -900, w: 10, h: 10 }] }
  expect(() => boardTable(ledger({ board: taken }))).toThrow("Table: shape ID collision: ledger:cell:0:0")
})
