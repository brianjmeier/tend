import { describe, expect, test } from "bun:test";

import { said } from "../../said";
import { inStack } from "../../test-support/stack";
import { NAME_WORDS, STATE_WORDS, WORD_CHARS } from "../../given";
import { CELL_WORDS, TABLE_COLUMNS, TABLE_ROWS } from "./table";

const table = (rows: string, opensFirst = "false") =>
  inStack(
    `Table("Tickets", ["Ticket", "What happens"], ${rows}, ${opensFirst})`,
  );

const words = (count: number): string =>
  Array.from({ length: count }, (_, at) => `w${at}`).join(" ");

const many = (count: number): string =>
  JSON.stringify(
    Array.from({ length: count }, (_, at) => [`KIT-${at}`, "Ships"]),
  );

describe("a Table", () => {
  test("takes rows of cells, a cell being words or a state of a few words with one of the kit's tones", () => {
    expect(
      said(
        table(
          '[["KIT-1", "Ships Monday"], ["KIT-2", ["Waits on review", "warn"]], ["KIT-3", ""]]',
        ),
      ),
    ).toEqual([]);
  });

  test("takes groups instead, each a name and its rows, and the first may open by itself", () => {
    expect(
      said(
        table(
          '[["Kitchen", [["KIT-1", "Ships"], ["KIT-2", ["Held", "waits"]]]], ["Garden", [["GDN-1", ["Done", "good"]]]]]',
          "true",
        ),
      ),
    ).toEqual([]);
  });

  test("a group may be its own statement", () => {
    expect(
      said(
        [
          'root = Stack("stack", [t])',
          't = Table("Tickets", ["Ticket", "What happens"], [kitchen], true)',
          'kitchen = ["Kitchen", [["KIT-1", "Ships"]]]',
        ].join("\n"),
      ),
    ).toEqual([]);
  });

  test(`refuses a cell of more than ${CELL_WORDS} words, saying how many it holds`, () => {
    expect(said(table(`[["KIT-1", "${words(CELL_WORDS)}"]]`))).toEqual([]);
    expect(said(table(`[["KIT-1", "${words(CELL_WORDS + 3)}"]]`))).toEqual([
      `In root, Table "rows": a cell holds at most ${CELL_WORDS} words, and "${words(CELL_WORDS + 3)}" in row 1 holds ${CELL_WORDS + 3}`,
    ]);
  });

  test(`refuses a state of more than ${STATE_WORDS} words and a tone with no words, since a colour never says a thing alone`, () => {
    expect(
      said(
        table(`[["Kitchen", [["KIT-1", ["${words(STATE_WORDS)}", "good"]]]]]`),
      ),
    ).toEqual([]);
    expect(
      said(
        table(
          `[["Kitchen", [["KIT-1", ["${words(STATE_WORDS + 2)}", "good"]]]]]`,
        ),
      ),
    ).toEqual([
      `In root, Table "rows": a state is at most ${STATE_WORDS} words, as "waits on you", and the state in row 1 of Kitchen holds ${STATE_WORDS + 2}: put longer words in a cell without a tone`,
    ]);
    expect(said(table('[["KIT-1", ["", "waits"]]]'))).toEqual([
      'In root, Table "rows": the state in row 1 is a tone with no words: a tone stands only beside its state in words, as ["merged", "good"]',
    ]);
  });

  test(`refuses more than ${TABLE_ROWS} rows, counted across its groups`, () => {
    expect(said(table(many(TABLE_ROWS)))).toEqual([]);
    expect(said(table(many(TABLE_ROWS + 1)))).toEqual([
      `In root, Table "rows": a table holds at most ${TABLE_ROWS} rows, and this one holds ${TABLE_ROWS + 1}`,
    ]);
    expect(
      said(table(`[["Kitchen", ${many(150)}], ["Garden", ${many(60)}]]`)),
    ).toEqual([
      `In root, Table "rows": a table holds at most ${TABLE_ROWS} rows, and this one holds 210`,
    ]);
  });

  test("refuses a row whose cells do not match the columns", () => {
    expect(said(table('[["KIT-1", "Ships", "Monday"]]'))).toEqual([
      "In root, Table row 1 has 3 cells, and the table has 2 columns: give each row one cell for each column",
    ]);
    expect(said(table('[["Kitchen", [["KIT-1"]]]]'))).toEqual([
      "In root, Table row 1 of Kitchen has 1 cell, and the table has 2 columns: give each row one cell for each column",
    ]);
  });

  test("refuses rows and groups side by side, an empty group, two groups of one name, and a tone the kit does not have", () => {
    expect(
      said(table('[["KIT-1", "Ships"], ["Kitchen", [["KIT-2", "Ships"]]]]')),
    ).toEqual([
      'In root, Table "rows": rows holds rows, or groups written ["Kitchen", [rows]], and not both side by side',
    ]);
    expect(said(table('[["Kitchen", []]]'))).toEqual([
      'In root, Table "rows": the group Kitchen holds no row',
    ]);
    expect(
      said(
        table(
          '[["Kitchen", [["KIT-1", "Ships"]]], ["Kitchen", [["KIT-2", "Ships"]]]]',
        ),
      ),
    ).toEqual([
      'In root, Table "rows": two groups are called Kitchen: give each group its own name',
    ]);
    expect(said(table('[["KIT-1", ["Ships", "blue"]]]'))).toEqual([
      'In root, Table "rows": a cell of row 1 is words, or a state of a few words and its tone written ["merged", "good"] with a tone of plain, good, warn or waits, and this one is ["Ships","blue"]',
    ]);
    expect(said(table("[]"))).toEqual([
      'In root, Table "rows": a table holds at least one row',
    ]);
  });

  test("refuses a table with no column", () => {
    expect(said(inStack('Table("Tickets", [], [["KIT-1"]], false)'))).toEqual([
      'In root, Table "columns": a table has at least one column, each a heading of words',
    ]);
  });
  test(`refuses more than ${TABLE_COLUMNS} columns, a heading or a group's name past ${NAME_WORDS} words, and a word past ${WORD_CHARS} characters in a cell, a heading or a group's name`, () => {
    const long = "w".repeat(WORD_CHARS + 1);
    const headings = (count: number): string =>
      JSON.stringify(Array.from({ length: count }, (_, at) => `H${at}`));
    const row = (count: number): string =>
      JSON.stringify([Array.from({ length: count }, () => "x")]);
    expect(
      said(
        inStack(
          `Table("Wide", ${headings(TABLE_COLUMNS)}, ${row(TABLE_COLUMNS)}, false)`,
        ),
      ),
    ).toEqual([]);
    expect(
      said(
        inStack(
          `Table("Wide", ${headings(TABLE_COLUMNS + 1)}, ${row(TABLE_COLUMNS + 1)}, false)`,
        ),
      ),
    ).toEqual([
      `In root, Table "columns": a table holds at most ${TABLE_COLUMNS} columns, and this one holds ${TABLE_COLUMNS + 1}`,
    ]);
    expect(
      said(inStack(`Table("T", ["${words(NAME_WORDS + 1)}"], [["x"]], false)`)),
    ).toEqual([
      `In root, Table "columns": a column's heading is at most ${NAME_WORDS} words, and "${words(NAME_WORDS + 1)}" holds ${NAME_WORDS + 1}`,
    ]);
    expect(said(inStack(`Table("T", ["${long}"], [["x"]], false)`))).toEqual([
      `In root, Table "columns": a word is at most ${WORD_CHARS} characters, and a column's heading has one of ${WORD_CHARS + 1}: say it in shorter words`,
    ]);
    expect(
      said(table(`[["${words(NAME_WORDS + 1)}", [["KIT-1", "Ships"]]]]`)),
    ).toEqual([
      `In root, Table "rows": a group's name is at most ${NAME_WORDS} words, and "${words(NAME_WORDS + 1)}" holds ${NAME_WORDS + 1}`,
    ]);
    expect(said(table(`[["${long}", [["KIT-1", "Ships"]]]]`))).toEqual([
      `In root, Table "rows": a word is at most ${WORD_CHARS} characters, and a group's name has one of ${WORD_CHARS + 1}: say it in shorter words`,
    ]);
    expect(said(table(`[["KIT-1", "Ships ${long}"]]`))).toEqual([
      `In root, Table "rows": a word is at most ${WORD_CHARS} characters, and a cell in row 1 has one of ${WORD_CHARS + 1}: say it in shorter words`,
    ]);
  });

  test(`takes a web address longer than ${WORD_CHARS} characters in a cell, since it is drawn as a link`, () => {
    const at = `https://shop.example/${"w".repeat(WORD_CHARS)}`;
    expect(said(table(`[["KIT-1", "${at}"]]`))).toEqual([]);
    expect(said(table(`[["KIT-1", "[the plan](${at})"]]`))).toEqual([]);
    expect(
      said(table(`[["KIT-1", "${"w".repeat(WORD_CHARS + 1)} ${at}"]]`)),
    ).toEqual([
      `In root, Table "rows": a word is at most ${WORD_CHARS} characters, and a cell in row 1 has one of ${WORD_CHARS + 1}: say it in shorter words`,
    ]);
    const refused = `In root, Table "rows": a word is at most ${WORD_CHARS} characters, and a cell in row 1 has one of `;
    for (const unlinked of [
      `demo/${at}`,
      `https://a.example/|${"w".repeat(WORD_CHARS + 1)}`,
    ])
      expect(said(table(`[["KIT-1", "${unlinked}"]]`))[0]).toStartWith(refused);
  });
});
