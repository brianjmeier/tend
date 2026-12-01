import { z } from "zod/v4"

import { all, given, isTone, isWords, quoted, read, TONE_NAMES, wordsIn, wrong, type Read, type Tone } from "../../given"
import { lines, part, words } from "../../part"
import { SIGNED } from "./table.signature"

export const CELL_WORDS = 12

export const TABLE_ROWS = 200

export type Cell = { readonly words: string; readonly tone: Tone | null }

export type Row = { readonly where: string; readonly cells: readonly Cell[] }

export type Group = { readonly name: string; readonly rows: readonly Row[] }

export type Rows = { readonly kind: "rows"; readonly rows: readonly Row[] } | { readonly kind: "groups"; readonly groups: readonly Group[] }

const cellWords = (said: string, tone: Tone | null, where: string): Read<Cell> => (wordsIn(said) > CELL_WORDS ? wrong(`a cell holds at most ${CELL_WORDS} words, and ${quoted(said)} in ${where} holds ${wordsIn(said)}`) : read({ words: said, tone }))

const cellOf = (value: unknown, where: string): Read<Cell> => {
  if (isWords(value)) return cellWords(value, null, where)
  if (Array.isArray(value) && value.length === 2 && isWords(value[0]) && isTone(value[1])) return cellWords(value[0], value[1], where)
  return wrong(`a cell of ${where} is words, or words and a tone written ["words", "good"] with a tone of ${TONE_NAMES}, and this one is ${JSON.stringify(value)}`)
}

const rowOf = (value: unknown, where: string): Read<Row> => {
  if (!Array.isArray(value) || value.length === 0) return wrong(`${where} is a list of cells, as ["KIT-1", "Ships Monday"], and this one is ${JSON.stringify(value)}`)
  const cells = all(value.map((cell) => cellOf(cell, where)))
  return cells.kind === "read" ? read({ where, cells: cells.value }) : cells
}

type Grouped = readonly [string, readonly unknown[]]

const isGroup = (value: unknown): value is Grouped => Array.isArray(value) && value.length === 2 && isWords(value[0]) && Array.isArray(value[1]) && value[1].every(Array.isArray)

const groupOf = ([name, given]: Grouped): Read<Group> => {
  if (given.length === 0) return wrong(`the group ${name} holds no row`)
  const rows = all(given.map((row, at) => rowOf(row, `row ${at + 1} of ${name}`)))
  return rows.kind === "read" ? read({ name, rows: rows.value }) : rows
}

const twice = (names: readonly string[]): string | undefined => names.find((name, at) => names.indexOf(name) !== at)

export const rowsIn = (shaped: Rows): readonly Row[] => (shaped.kind === "rows" ? shaped.rows : shaped.groups.flatMap((group) => group.rows))

const counted = (shaped: Rows): Read<Rows> => {
  const count = rowsIn(shaped).length
  return count > TABLE_ROWS ? wrong(`a table holds at most ${TABLE_ROWS} rows, and this one holds ${count}`) : read(shaped)
}

const groupsOf = (value: readonly Grouped[]): Read<Rows> => {
  const named = twice(value.map(([name]) => name))
  if (named !== undefined) return wrong(`two groups are called ${named}: give each group its own name`)
  const groups = all(value.map(groupOf))
  return groups.kind === "read" ? counted({ kind: "groups", groups: groups.value }) : groups
}

export const rowsOf = (value: unknown): Read<Rows> => {
  if (!Array.isArray(value) || value.length === 0) return wrong("a table holds at least one row")
  const groups = value.filter(isGroup)
  if (groups.length === value.length) return groupsOf(groups)
  if (groups.length > 0) return wrong('rows holds rows, or groups written ["Kitchen", [rows]], and not both side by side')
  const rows = all(value.map((row, at) => rowOf(row, `row ${at + 1}`)))
  return rows.kind === "read" ? counted({ kind: "rows", rows: rows.value }) : rows
}

const columnsOf = (value: unknown): Read<readonly string[]> => (Array.isArray(value) && value.length > 0 && value.every((heading) => isWords(heading) && heading.length > 0) ? read(value) : wrong("a table has at least one column, each a heading of words"))

const cellsWord = (count: number): string => (count === 1 ? "1 cell" : `${count} cells`)

const unmatched = (columns: readonly unknown[], shaped: Rows): readonly string[] =>
  rowsIn(shaped)
    .filter((row) => row.cells.length !== columns.length)
    .map((row) => `${row.where} has ${cellsWord(row.cells.length)}, and the table has ${columns.length} columns: give each row one cell for each column`)

export const Table = part({
  name: "Table",
  description: `Rows of short cells under column headings, for many like things and what happens to each. Rows may be grouped, each group written ["name", [rows]] and folded behind its name and the count Tend counts; opensFirst opens the first group. A cell is words, at most ${CELL_WORDS}, or ["words", tone] with a tone of ${TONE_NAMES}; at most ${TABLE_ROWS} rows. Put a Legend beside it when cells carry tones.`,
  props: z
    .object({ name: words, columns: given(columnsOf), rows: given(rowsOf), opensFirst: z.boolean() })
    .superRefine((props, context) => {
      const shaped = rowsOf(props.rows)
      if (shaped.kind === "read") unmatched(props.columns, shaped.value).forEach((message) => context.addIssue({ code: "custom", message }))
    }),
  controls: {},
  signed: SIGNED,
  sample: {
    text: lines(
      'root = Stack("stack", [tickets, machines])',
      'tickets = Table("Tickets this week", ["Ticket", "What happens"], [kitchen, garden], true)',
      'kitchen = ["Kitchen", [["KIT-4", ["Lands today", "good"]], ["KIT-7", ["Held by a failing check", "warn"]], ["KIT-9", "Moves to next week"]]]',
      'garden = ["Garden", [["GDN-2", ["Waits on your answer", "waits"]], ["GDN-3", "Closed as done"]]]',
      'machines = Table("Machines", ["Machine", "Where", "State"], [["Mossbank", "This Mac", ["Linked", "good"]], ["Fernhill", "A machine in the cloud this Mac reaches over its link", "Asleep"]], false)',
    ),
    narrow: true,
  },
})
