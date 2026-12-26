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
       CREATE TABLE shelf (id int, "Name" text default 'a; drop table b');
       CREATE UNIQUE INDEX shelf_name ON shelf ("Name");
       ALTER TABLE shelf ENABLE ROW LEVEL SECURITY;
       CREATE POLICY own ON shelf FOR SELECT USING (id = 1);
       GRANT SELECT, INSERT ON TABLE shelf TO reader;`,
    ],
    [
      "a column that may be empty",
      "ALTER TABLE shelf ADD COLUMN IF NOT EXISTS lid text;",
    ],
    [
      "columns with one fixed value",
      "alter table shelf add column lid boolean not null default false, add column w numeric default 1.5, add column at timestamp with time zone default now();",
    ],
    [
      "an index that locks nothing",
      "create index concurrently lids on shelf (lid)",
    ],
    [
      "a new type, in a transaction with a lock limit",
      "begin; set local lock_timeout = '2s'; create type lid as enum ('on', 'off'); commit;",
    ],
    [
      "a new table that points at another it makes",
      "create table a (id int primary key); create table b (a int primary key references a (id), b int references b (a));",
    ],
    [
      "a list of several rights on a table it makes",
      "create table a (id int); grant select, insert on a to reader, writer;",
    ],
    [
      "a table of lists, with and without a length",
      "create table a (id int, names text[], sizes int[3]);",
    ],
    [
      "columns of lists and JSON that start empty",
      "alter table shelf add column a jsonb not null default '{}'::jsonb, add column b json default '[]', add column c text[] not null default '{}'",
    ],
    [
      "the longest number each column of numbers takes",
      "alter table shelf add column a smallint default 9999, add column b int default -999999999, add column c bigint not null default 0",
    ],
    ["a new schema", "create schema if not exists shop;"],
    ["a new sequence", "create sequence shop.shelf_no;"],
    ["a new type", "create type lid as enum ('on', 'off');"],
    [
      "a table made only if it was not there",
      "create table if not exists shelf (id int);",
    ],
    [
      "row rules forced on a table it makes",
      "create table shelf (id int); alter table shelf force row level security;",
    ],
    [
      "a limit on how long a statement runs",
      "set statement_timeout to 5000; alter table shelf add column lid text;",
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
    [
      "a new table that points at one that was there",
      "create table a (id int references shelf (id))",
    ],
    [
      "a new table made like another",
      "create table a (like shelf including all)",
    ],
    ["a column of serial2", "alter table shelf add column n serial2"],
    ["a column of serial4", "alter table shelf add column n serial4"],
    ["a column of serial8", "alter table shelf add column n serial8"],
    [
      "a column of a type Tend does not know, which may check its rows",
      "alter table shelf add column n positive_int",
    ],
    [
      "a table named like one of Postgres's own",
      "create table pg_authid (id int)",
    ],
    [
      "a table named like one of Postgres's own, in quotes",
      'create table "pg_authid" (id int)',
    ],
    [
      "a pointer at a table of another database",
      "create table shelf (id int references db.public.shelf (id))",
    ],
    [
      "a table MySQL fills from another",
      "create table a (select * from customers)",
    ],
    [
      "a column that may not be empty and holds nothing",
      "alter table shelf add column n text not null default null",
    ],
    [
      "the same, the other way round",
      "alter table shelf add column n text default null not null",
    ],
    [
      "a number too long for its column",
      "alter table shelf add column n smallint default 99999",
    ],
    [
      "text for a column of numbers",
      "alter table shelf add column n int default ''",
    ],
    [
      "text that may be too long for its column",
      "alter table shelf add column n varchar(1) default ''",
    ],
    [
      "a table MySQL fills from another, by its name",
      "create table a (table customers)",
    ],
    ["a table filled from a list of values", "create table a (values (1))"],
    [
      "a number past what its column can count to",
      "alter table shelf add column n numeric(2, 1) default 100",
    ],
    ["text that is no JSON", "alter table shelf add column n jsonb default ''"],
    ["deleting rows", "delete from shelf"],
    [
      "a default for a column that was there",
      "alter table shelf alter column lid set default ''",
    ],
    [
      "a column that may no longer be empty",
      "alter table shelf alter column lid set not null",
    ],
    [
      "a new rule on a table's rows",
      "alter table shelf add constraint n check (n > 0)",
    ],
    ["dropping an index", "drop index lids"],
    ["dropping a policy", "drop policy own on shelf"],
    ["taking a right away", "revoke select on shelf from reader"],
    ["row rules turned off", "alter table shelf disable row level security"],
    ["a view", "create view lids as select lid from shelf"],
    [
      "a trigger",
      "create trigger t before insert on shelf execute function f()",
    ],
    ["an extension", "create extension vector"],
    ["a function", "create function f() returns int as '' language sql"],
    ["a new value in a type", "alter type lid add value ''"],
  ])("%s", (_name, sql) => {
    expect(statement(sql)).toBe(sql);
  });

  test.each([
    [
      "a grant that names a second table",
      "create table a (id int); grant select on a, customers to anon",
      "grant select on a, customers to anon",
    ],
    [
      "a grant on every table, after making one named all",
      'create table "all" (id int); grant select on all tables in schema public to anon',
      "grant select on all tables in schema public to anon",
    ],
    [
      "an index on another schema's table of a new one's name",
      'create table a (id int); create index i on a."shelf" (id)',
      'create index i on a."shelf" (id)',
    ],
    [
      "an index on a table of another schema, after a new one unqualified",
      "create table shelf (id int); create index i on public.shelf (id)",
      "create index i on public.shelf (id)",
    ],
  ])("%s", (_name, sql, asks) => {
    expect(statement(sql)).toBe(asks);
  });

  test("an index on a table made only if it was not there counts as one that was there", () => {
    expect(
      statement(
        "create table if not exists shelf (id int); create index i on shelf (id);",
      ),
    ).toBe("create index i on shelf (id)");
  });

  test.each([
    ["first", (bad: string, good: string) => `${bad}; ${good}; ${good};`],
    [
      "in the middle",
      (bad: string, good: string) => `${good}; ${bad}; ${good};`,
    ],
    ["last", (bad: string, good: string) => `${good}; ${good}; ${bad}`],
  ])("one bad statement %s makes the whole file ask", (_where, file) => {
    expect(
      statement(
        file("drop table lids", "alter table shelf add column lid text"),
      ),
    ).toBe("drop table lids");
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
    [
      "a comment a carriage return ends",
      "create table a (id int); -- note\rdrop table shelf;",
    ],
    [
      "a block of code under a tag that is not plain",
      "do $é$ begin drop table a; end $é$;",
    ],
    [
      "a block of code under a long tag",
      `do $${"t".repeat(90)}$ begin drop table a; end $${"t".repeat(90)}$;`,
    ],
    ["a letter outside ASCII in a name", "create table é (id int)"],
    [
      "a name in brackets, which SQLite reads as one",
      "create table a ([x'] int); drop table shelf; create table c ([y'] int)",
    ],
    [
      "a name spelled in code points",
      `create table a (id int references U&"z0073helf" UESCAPE 'z')`,
    ],
    ["a space that is not a plain one", "create table a\u00a0b (id int)"],
    [
      "a space that is not a plain one in a quoted name",
      'create table "a\u00a0b" (id int)',
    ],
    ["a quote left open", "create table a (n text default 'x);"],
    ["a command of psql", "\\i other.sql"],
  ])("%s is never called adding", (_name, sql) => {
    expect(statement(sql)).toBe(UNREADABLE);
  });
});
