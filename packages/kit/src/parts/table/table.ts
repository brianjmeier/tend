import { z } from "zod/v4";

import { CELL_WORDS } from "../../../../protocol/src/described";

import {
  all,
  thisOneIs,
  given,
  isToned,
  isWords,
  longWordBesideLinks,
  NAME_WORDS,
  nameWrong,
  quoted,
  WORD_CHARS,
  read,
  STATE_WORDS,
  statedOf,
  TONE_NAMES,
  wordsIn,
  wrong,
  type Read,
  type Tone,
} from "../../given";
import { bothWidths, part, words } from "../../part";
import { SIGNED } from "./table.signature";

export { CELL_WORDS };

export const TABLE_ROWS = 200;

export const TABLE_COLUMNS = 8;

export type Cell = { readonly words: string; readonly tone: Tone | null };

export type Row = { readonly where: string; readonly cells: readonly Cell[] };

export type Group = { readonly name: string; readonly rows: readonly Row[] };

export type Rows =
  | { readonly kind: "rows"; readonly rows: readonly Row[] }
  | { readonly kind: "groups"; readonly groups: readonly Group[] };

const cellWords = (
  said: string,
  tone: Tone | null,
  where: string,
): Read<Cell> => {
  if (wordsIn(said) > CELL_WORDS)
    return wrong(
      `a cell holds at most ${CELL_WORDS} words, and ${quoted(said)} in ${where} holds ${wordsIn(said)}`,
    );
  const long = longWordBesideLinks(said, `a cell in ${where} has`);
  return long.length > 0 ? wrong(...long) : read({ words: said, tone });
};

const cellOf = (value: unknown, where: string): Read<Cell> => {
  if (isWords(value)) return cellWords(value, null, where);
  if (isToned(value))
    return statedOf(value[0], value[1], `in ${where}`, "a cell without a tone");
  return wrong(
    thisOneIs(
      `a cell of ${where} is words, or a state of a few words and its tone written ["merged", "good"] with a tone of ${TONE_NAMES}`,
      value,
    ),
  );
};

const rowOf = (value: unknown, where: string): Read<Row> => {
  if (!Array.isArray(value) || value.length === 0)
    return wrong(
      thisOneIs(
        `${where} is a list of cells, as ["KIT-1", "Ships Monday"]`,
        value,
      ),
    );
  const cells = all(value.map((cell) => cellOf(cell, where)));
  return cells.kind === "read" ? read({ where, cells: cells.value }) : cells;
};

type Grouped = readonly [string, readonly unknown[]];

const isGroup = (value: unknown): value is Grouped =>
  Array.isArray(value) &&
  value.length === 2 &&
  isWords(value[0]) &&
  Array.isArray(value[1]) &&
  value[1].every(Array.isArray);

const groupOf = ([name, given]: Grouped): Read<Group> => {
  if (given.length === 0) return wrong(`the group ${name} holds no row`);
  const named = nameWrong(name, "a group's name");
  if (named.length > 0) return wrong(...named);
  const rows = all(
    given.map((row, at) => rowOf(row, `row ${at + 1} of ${name}`)),
  );
  return rows.kind === "read" ? read({ name, rows: rows.value }) : rows;
};

const twice = (names: readonly string[]): string | undefined =>
  names.find((name, at) => names.indexOf(name) !== at);

export const rowsIn = (shaped: Rows): readonly Row[] =>
  shaped.kind === "rows"
    ? shaped.rows
    : shaped.groups.flatMap((group) => group.rows);

const counted = (shaped: Rows): Read<Rows> => {
  const count = rowsIn(shaped).length;
  return count > TABLE_ROWS
    ? wrong(
        `a table holds at most ${TABLE_ROWS} rows, and this one holds ${count}`,
      )
    : read(shaped);
};

const groupsOf = (value: readonly Grouped[]): Read<Rows> => {
  const named = twice(value.map(([name]) => name));
  if (named !== undefined)
    return wrong(
      `two groups are called ${named}: give each group its own name`,
    );
  const groups = all(value.map(groupOf));
  return groups.kind === "read"
    ? counted({ kind: "groups", groups: groups.value })
    : groups;
};

export const rowsOf = (value: unknown): Read<Rows> => {
  if (!Array.isArray(value) || value.length === 0)
    return wrong("a table holds at least one row");
  const groups = value.filter(isGroup);
  if (groups.length === value.length) return groupsOf(groups);
  if (groups.length > 0)
    return wrong(
      'rows holds rows, or groups written ["Kitchen", [rows]], and not both side by side',
    );
  const rows = all(value.map((row, at) => rowOf(row, `row ${at + 1}`)));
  return rows.kind === "read"
    ? counted({ kind: "rows", rows: rows.value })
    : rows;
};

const columnsOf = (value: unknown): Read<readonly string[]> => {
  if (
    !Array.isArray(value) ||
    value.length === 0 ||
    !value.every((heading) => isWords(heading) && heading.length > 0)
  )
    return wrong("a table has at least one column, each a heading of words");
  if (value.length > TABLE_COLUMNS)
    return wrong(
      `a table holds at most ${TABLE_COLUMNS} columns, and this one holds ${value.length}`,
    );
  const reasons = value.flatMap((heading: string) =>
    nameWrong(heading, "a column's heading"),
  );
  return reasons.length > 0 ? wrong(...reasons) : read(value);
};

const cellsWord = (count: number): string =>
  count === 1 ? "1 cell" : `${count} cells`;

const unmatched = (
  columns: readonly unknown[],
  shaped: Rows,
): readonly string[] =>
  rowsIn(shaped)
    .filter((row) => row.cells.length !== columns.length)
    .map(
      (row) =>
        `${row.where} has ${cellsWord(row.cells.length)}, and the table has ${columns.length} columns: give each row one cell for each column`,
    );

export const Table = part({
  name: "Table",
  description: `Rows of short cells under column headings, for many like things and what happens to each. Rows may be grouped, each group written ["name", [rows]] and folded behind its name and the count Tend counts; opensFirst opens the first group. A cell is words, at most ${CELL_WORDS}, or a state of at most ${STATE_WORDS} words with its tone, ["lands today", "good"], drawn as a chip in that tone, with a tone of ${TONE_NAMES}; a tone never stands alone, and the waits tone is only for what the person must answer, beside the Ask that asks it or a Fact(id, label, "garden.ask", "ask=<its id>", "state") that shows it, and a note with a waits state and neither is refused. At most ${TABLE_ROWS} rows and ${TABLE_COLUMNS} columns; a heading and a group's name at most ${NAME_WORDS} words; a word at most ${WORD_CHARS} characters, except a web address in a cell, which is drawn as a link.`,
  props: z
    .object({
      name: words,
      columns: given(columnsOf, '["Ticket", "What happens"]'),
      rows: given(rowsOf, '[["KIT-1", "Ships"]]'),
      opensFirst: z.boolean(),
    })
    .superRefine((props, context) => {
      const shaped = rowsOf(props.rows);
      if (shaped.kind === "read")
        unmatched(props.columns, shaped.value).forEach((message) =>
          context.addIssue({ code: "custom", message }),
        );
    }),
  controls: {},
  signed: SIGNED,
  sample: bothWidths(
    "stack",
    "tickets, gardens",
    'tickets = Table("Tickets this week", ["Ticket", "What happens"], [kitchen, orchard], true)',
    'kitchen = ["Kitchen", [["KIT-4", ["lands today", "good"]], ["KIT-7", ["failing check", "warn"]], ["KIT-9", "Moves to next week"]]]',
    'orchard = ["Orchard", [["ORC-2", ["on hold", "plain"]], ["ORC-3", "Closed as done"]]]',
    'gardens = Table("Gardens", ["Garden", "Who heads it", "State"], [["Mossbank", "Fern", ["working", "good"]], ["Fernhill", "Reed, who waits for a repository to be picked first", "Idle"]], false)',
  ),
});
