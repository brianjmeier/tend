import { describe, expect, test } from "bun:test";

import { onlyAdds, UNREADABLE } from "./only-adds";

const statement = (sql: string): string | null => {
  const read = onlyAdds(sql);
  return read.kind === "adds" ? null : read.statement;
};

describe("a migration that only adds", () => {
  test.each([
    [
      "a new table",
      "create table shelf (id int primary key, name text not null);",
    ],
    [
      "a new table with its index, row rules, policy and grant",
      `-- The shelf; drop table is only a word here.
       CREATE TABLE public.shelf (id int, "Name" text default 'a; drop table b');
       CREATE UNIQUE INDEX shelf_name ON shelf ("Name");
       ALTER TABLE shelf ENABLE ROW LEVEL SECURITY;
       CREATE POLICY own ON public.shelf FOR SELECT USING (id = 1);
       GRANT SELECT, INSERT ON TABLE shelf TO reader;`,
    ],
    [
      "a column that may be empty",
      "ALTER TABLE shelf ADD COLUMN IF NOT EXISTS lid text;",
    ],
    [
      "columns with one fixed value",
      "alter table shelf add column lid boolean not null default false, add column w numeric(4, 2) default 1.5, add column at timestamp with time zone default now();",
    ],
    [
      "an index that locks nothing",
      "create index concurrently lids on shelf (lid)",
    ],
    [
      "a new type, in a transaction with a lock limit",
      "begin; set local lock_timeout = '2s'; create type lid as enum ('on', 'off'); commit;",
    ],
  ])("%s", (_name, sql) => {
    expect(statement(sql)).toBeNull();
  });
});

describe("a migration that may do more", () => {
  test.each([
    ["dropping a table", "drop table shelf"],
    ["dropping a column", "alter table shelf drop column lid"],
    [
      "dropping beside adding",
      "alter table shelf add column a text, drop column b",
    ],
    ["a change of type", "alter table shelf alter column lid type int"],
    ["a rename", "alter table shelf rename to shelves"],
    ["changing rows", "update shelf set lid = ''"],
    ["adding rows", "insert into shelf values (1)"],
    ["emptying", "truncate shelf"],
    [
      "a column old rows cannot fill",
      "alter table shelf add column lid text not null",
    ],
    [
      "a column worked out for each row",
      "alter table shelf add column lid uuid default gen_random_uuid()",
    ],
    ["a counting column", "alter table shelf add column n bigserial"],
    ["a checked column", "alter table shelf add column n int check (n > 0)"],
    [
      "a column that points at another table",
      "alter table shelf add column n int references lid (id)",
    ],
    [
      "an index that locks a table with rows",
      "create index lids on shelf (lid)",
    ],
    [
      "a unique index that may fail",
      "create unique index concurrently lids on shelf (lid)",
    ],
    [
      "who may read a table that was there",
      "create policy all_of_it on shelf for select using (true)",
    ],
    ["a grant on a table that was there", "grant select on shelf to anon"],
    [
      "row rules on a table that was there",
      "alter table shelf enable row level security",
    ],
    ["a table filled from another", "create table a as select * from b"],
    [
      "a table that joins one that was there",
      "create table a partition of b for values in (1)",
    ],
    ["a function", "create function f() returns int as '' language sql"],
    ["a new value in a type", "alter type lid add value ''"],
  ])("%s", (_name, sql) => {
    expect(statement(sql)).toBe(sql);
  });

  test("an index on a table made only if it was not there counts as one that was there", () => {
    expect(
      statement(
        "create table if not exists shelf (id int); create index i on shelf (id);",
      ),
    ).toBe("create index i on shelf (id)");
  });

  test("the first statement that does more is the one named, after any that only add", () => {
    expect(
      statement("create table a (id int);\n/* tidy */ drop   table\n b;"),
    ).toBe("drop table b");
  });

  test.each([
    ["nothing at all", "-- soon"],
    ["a block of code", "do $$ begin drop table a; end $$;"],
    [
      "a comment MySQL runs",
      "create table a (id int); /*!50000 drop table b */",
    ],
    ["a comment inside a comment", "/* a /* b */ drop table c; */"],
    [
      "an escaped quote",
      "create table a (n text default E'\\'; drop table b; --');",
    ],
    ["a quote left open", "create table a (n text default 'x);"],
    ["a command of psql", "\\i other.sql"],
  ])("%s is never called adding", (_name, sql) => {
    expect(statement(sql)).toBe(UNREADABLE);
  });
});
