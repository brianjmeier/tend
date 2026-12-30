import { describe, expect, test } from "bun:test";

import { statementsIn } from "./statements";

describe("the statements of a migration", () => {
  test.each([
    [
      "comments and text that hold a semicolon split nothing",
      "-- a; b\nselect 1; /* c; /* d; */ */ insert into a values ('x; y', 'it''s');",
      ["select 1", "insert into a values ('', '')"],
    ],
    [
      "a function's body is one piece, whatever its quotes are called",
      "create function f() returns void as $fn$ begin delete from a; end; $fn$ language plpgsql;\r\nselect 2",
      [
        "create function f() returns void as $$ language plpgsql",
        "select 2",
        "-- delete",
      ],
    ],
    [
      "a backslash ends no text unless the text says it escapes",
      String.raw`select 'a\'; select E'b\'; c';`,
      ["select ''", "select E''"],
    ],
    [
      "a name with dollars in it is not the start of a body",
      "select foo$bar$baz; select 2;",
      ["select foo$bar$baz", "select 2"],
    ],
    [
      "a parameter is not the start of a body",
      "select $1, a$b; select 2;",
      ["select $1, a$b", "select 2"],
    ],
    [
      "an enum keeps its values, and no other text is kept",
      "create type mood as enum ('glad', 'sad'); update a set b = 'private';",
      ["create type mood as enum ('glad', 'sad')", "update a set b = ''"],
    ],
  ])("%s", (_name, sql, found) => {
    expect(statementsIn(sql)).toEqual(found);
  });

  test.each([
    ["text", "select 'a"],
    ["a comment", "select 1; /* a"],
    ["a body", "do $$ begin"],
  ])("%s that never ends cannot be read", (_name, sql) => {
    expect(statementsIn(sql)).toBeNull();
  });
});

test("a trigger that says table many times is cut like any long statement", () => {
  const sql = `create trigger x after insert on t for each row ${"on table ".repeat(12_000)};`;
  expect(statementsIn(sql)![0]!.length).toBeLessThan(21_000);
});

test("thousands of comments after escaped text are each read once", () => {
  const line = `insert into t values (E'a' ${"-".repeat(60)}\n, 1);\n`;
  expect(statementsIn(line.repeat(3_000))).toHaveLength(3_000);
});
