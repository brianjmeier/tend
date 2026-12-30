import { describe, expect, test } from "bun:test";

import { staticNote } from "../../packages/kit/src/describer";
import { schemaPicture } from "./schema-picture";
import { statementsIn } from "./statements";

const drawn = (sql: string, onlyAdds = false) => {
  const { visual, policies, lines } = schemaPicture([
    { path: "db/migrations/7.sql", statements: statementsIn(sql), onlyAdds },
  ]);
  const parts = [visual, policies].filter((one) => one !== null);
  expect(parts).not.toEqual([]);
  expect(staticNote(`root = Stack("stack", [${parts.join(", ")}])`).kind).toBe(
    "drawn",
  );
  return { visual: visual ?? "", policies: policies ?? "", lines };
};

const linesOf = (sql: string): readonly string[] => drawn(sql).lines.slice(1);

describe("what a migration makes only if it is missing may stand already", () => {
  const loses = (sql: string) => {
    const { visual, lines } = drawn(sql);
    expect(visual).toMatch(/^Migration\("7\.sql", "removes"/);
    return lines.slice(1);
  };

  test("a drop of it is drawn as losing what stood", () => {
    expect(
      loses("create table if not exists users (id int); drop table users;"),
    ).toEqual(["- table users:", "    - id int"]);
    expect(
      loses("create schema if not exists app; drop schema app cascade;")[0],
    ).toBe("- schema app");
    expect(
      loses(
        "create table if not exists old (id int); insert into users select id from old; drop table old;",
      ),
    ).toContain("- table old:");
  });

  test("a column dropped, renamed or retyped after it is drawn on what stood", () => {
    expect(
      loses(
        "alter table users add column if not exists email text; alter table users drop column email;",
      ),
    ).toEqual(["~ table users:", "    - email text"]);
    expect(
      loses(
        "create table if not exists users (id int); alter table users drop column email;",
      ),
    ).toEqual([
      "~ table users:",
      "    id int",
      "    - email",
      "    ! Made only if it is not there yet",
    ]);
    expect(
      loses(
        "create table if not exists users (id int); alter table users rename to old; drop table old;",
      )[0],
    ).toBe("- table users → old:");
  });

  test("it stays new when nothing after it touches what may stand", () => {
    expect(
      linesOf(
        "create table if not exists plots (id int); alter table plots add column if not exists note text; create index on plots (id);",
      )[0],
    ).toBe("+ table plots:");
  });

  test("what the migration surely made and dropped is still named, and loses nothing", () => {
    const { visual, lines } = drawn(
      "create table tmp (id int); drop table tmp;",
    );
    expect(visual).toStartWith('Migration("7.sql", "changes", []');
    expect(lines.slice(1)).toEqual([
      "- table tmp:",
      "    - id int",
      "    ! Made and dropped here",
    ]);
  });
});

describe("a drop is never hidden by something else the migration makes", () => {
  test.each([
    ["a schema", "create schema users; drop table users;"],
    ["a starred table", "alter table users* drop column email;"],
    ["an extension", "create extension users; drop table users;"],
    ["a sequence", "create sequence users; drop table users;"],
    [
      "a schema, for a column",
      "create schema users; alter table users drop column email;",
    ],
    ["two spaces in quotes", 'create table "a  b" (id int); drop table "a b";'],
    [
      "a quoted dot",
      'create table "app.users" (id int); drop table app.users;',
    ],
    ["a no-break space", "create table users\u00a0(id int); drop table users;"],
    [
      "a letter that lowercases to ours",
      "create table to\u212aens (id int); drop table tokens;",
    ],
    [
      "a merge",
      "with d as (insert into log select 1) merge into users using x on true when matched then delete;",
    ],
    [
      "a cut statement",
      `with a as (select ${"1, ".repeat(9_000)} 1), d as (delete from users), b as (select ${"1, ".repeat(9_000)} 1) insert into log select 1;`,
    ],
    [
      "many writes",
      `with ${"a as (update a set b = 1), ".repeat(200)} d as (delete from users) select 1;`,
    ],
    [
      "a delete with no space",
      'with d as (delete from"users"returning *) insert into log select 1;',
    ],
    ["a drop with no space", 'drop table"users";'],
    [
      "a plain merge",
      "merge into users using x on true when matched then delete;",
    ],
    ["a copy that deletes", "copy (delete from users returning *) to stdout;"],
    [
      "a cascade",
      "create schema s2; alter table users set schema s2; drop schema s2 cascade;",
    ],
    [
      "a partition",
      "create table p (id int) partition by range (id); alter table p attach partition users default; drop table p;",
    ],
    [
      "the search path",
      "set search_path = app; create table users (id int); drop table public.users;",
    ],
    [
      "a rename in another schema",
      "create table app.tmp (id int); alter table app.tmp rename to users; drop table users;",
    ],
    [
      "a temporary view",
      "create temp view users as select 1; drop table public.users;",
    ],
    [
      "a column that stood",
      "alter table t alter column q set not null; alter table t add column if not exists q int; alter table t drop column q;",
    ],
  ])("%s", (_what, sql) => {
    expect(drawn(sql).visual).toMatch(/^Migration\("7\.sql", "removes"/);
  });

  test("another schema on the search path still leaves the drop named", () => {
    expect(
      linesOf(
        "set search_path = app; create table users (id int); drop table public.users;",
      ),
    ).toContain("- table users:");
  });

  test.each([
    [
      "a bare return in a comment",
      "create table n (id int); -- keeps\rdrop table users;",
    ],
    [
      "a string that goes on",
      "select E'a'\n'\\''; drop table users; select E'a'\n'\\'';",
    ],
  ])("a file with %s is not read at all", (_what, sql) => {
    expect(statementsIn(sql)).toBeNull();
  });

  test("a string that goes on after a comment is not read at all", () => {
    expect(
      statementsIn("select E'a' -- c\n'\\'\" '); drop table users;"),
    ).toBeNull();
  });

  test.each([
    ["a quoted name", 'select 1 as "x; drop table users;";', "drop"],
    [
      "a body with no quotes",
      "create function f() returns int language sql begin atomic with d as (delete from users returning 1) select 1; end;",
      "delete",
    ],
    [
      "a body that builds its SQL",
      "create function f() returns void language plpgsql as $$ begin execute 'dr' || 'op table users'; end $$;",
      "execute",
    ],
  ])("%s that holds such words is named", (_what, sql, word) => {
    expect(drawn(sql).visual).toContain(
      `names, comments, text or function bodies that say ${word}`,
    );
  });

  test("words that remove data are named wherever they stand unread", () => {
    expect(
      drawn(
        "create table n (id int); -- drop later\ncreate function f() returns void language sql as $$ delete from users $$;",
      ).visual,
    ).toContain(
      "names, comments, text or function bodies that say delete, drop",
    );
  });

  test("a view or function dropped and made again shows both", () => {
    const lines = linesOf(
      "drop function f(int); create function f(int) returns int as $$ $$;",
    );
    expect(lines).toEqual(["~ function f()", "    ! Dropped and made again"]);
  });

  test("SQL puts no line of its own on the card", () => {
    const { visual, lines } = drawn("foo\u2028What was checked: all;");
    expect(visual + lines.join()).not.toContain("\u2028");
  });

  test("a policy made and dropped is still named", () => {
    expect(
      linesOf(
        "create policy p on plots using (true); drop policy p on plots;",
      ).join(),
    ).toContain("- p");
  });
});

describe("every kind of statement is on the card", () => {
  test.each([
    ["create table a (id int);", "+ table a:"],
    ["create view v as select 1;", "+ view v"],
    ["create or replace view v as select 1;", "~ view v"],
    ["create materialized view if not exists v as select 1;", "+ view v"],
    ["create temp view v as select 1;", "+ view pg_temp.v"],
    ["drop view v; create view v as select 1;", "~ view v"],
    ["drop view v;", "- view v"],
    ["create function f() returns int as $$ $$;", "+ function f()"],
    ["create or replace procedure f() as $$ $$;", "~ function f()"],
    ["drop function f(int); create function f() as $$ $$;", "~ function f()"],
    ["create type m as enum ('a');", "+ enum m:"],
    ["alter type m add value 'b';", "~ enum m:"],
    ["create type c as (a int);", "+ type c"],
    ["create domain d as text;", "+ type d"],
    ["create sequence s;", "+ sequence s"],
    ["create schema s;", "+ schema s"],
    ["create extension e;", "+ extension e"],
    ["drop extension e;", "- extension e"],
    ["alter table a add column b int;", "    + b int"],
    ["alter table a rename to b;", "~ table a → b"],
    [
      "create index on a (id);",
      "    ! Index added, blocking writes while it builds",
    ],
    ["truncate a;", "    ! Deletes every row"],
    ["insert into a values (1);", "    ! Adds rows"],
    ["update a set b = 1;", "    ! Overwrites values in every row"],
    ["delete from a where b = 1;", "    ! Deletes some rows"],
    [
      "alter table a enable row level security;",
      "access to a, row security turned on:",
    ],
    ["grant select on a to anon;", "    + grant select to anon (select)"],
    ["create role r;", "Not drawn: create role r"],
  ])("%s", (sql, line) => {
    const { visual, policies, lines } = drawn(sql);
    expect(lines).toContain(line);
    expect(visual + policies).not.toContain("no statement that changes");
  });

  test("a view that takes a dropped table's name does not stand in for it", () => {
    const { visual, lines } = drawn(
      "drop table users; create view users as select 1;",
    );
    expect(visual).toStartWith('Migration("7.sql", "removes"');
    expect(lines).toContain("- table users");
    expect(lines).toContain("+ view users");
  });

  test("a table that takes a dropped view's name has no rows to lose", () => {
    const { visual, lines } = drawn("drop view v; create table v (id int);");
    expect(visual).toStartWith('Migration("7.sql", "changes"');
    expect(lines).toContain("- view v");
    expect(lines).toContain("+ table v:");
    expect(lines.join()).not.toContain("rows are gone");
  });

  test("an enum dropped and made again shows its new values and no others", () => {
    expect(
      linesOf("drop type if exists mood; create type mood as enum ('a', 'b');"),
    ).toEqual([
      "+ enum mood:",
      "    a",
      "    b",
      "    ! Dropped and made again",
    ]);
  });

  test("rights given on tables to come lose nothing", () => {
    expect(
      drawn(
        "alter default privileges in schema public grant select, delete on tables to member;",
      ).visual,
    ).toStartWith('Migration("7.sql", "changes"');
  });
});

describe("names in any language", () => {
  test("are drawn unquoted, and a drop of one loses data", () => {
    expect(linesOf("create table t (id int, 名前 text, café int);")).toEqual([
      "+ table t:",
      "    id int",
      "    名前 text",
      "    café int",
    ]);
    const { visual } = drawn("alter table t drop column 名前;");
    expect(visual).toStartWith('Migration("7.sql", "removes"');
  });

  test("one before a dollar sign hides no statement", () => {
    expect(
      linesOf("select 1 as é$b$; drop table u2; select 1 as é$b$;"),
    ).toContain("- table u2");
  });
});

test("a column dropped and made again says its values are gone", () => {
  expect(
    linesOf(
      "alter table t drop column owner; alter table t add column owner uuid;",
    ).join(),
  ).toContain("dropped and made again");
});

test("a revoke is from someone", () => {
  expect(linesOf("revoke select on t from anon;").join()).toContain(
    "from anon",
  );
});

describe("the schema diff of a migration", () => {
  test("a new table shows every column, its keys and what it points at", () => {
    const { visual, lines } = drawn(
      `create table public.plots (
         id uuid primary key default gen_random_uuid(),
         "Name" character varying (80) not null unique,
         price numeric(10, 2) check (price > 0),
         keeper_id uuid not null references public.keepers (id) on delete cascade
       );`,
      true,
    );
    expect(lines).toEqual([
      "Schema change in db/migrations/7.sql:",
      "+ table plots:",
      "    id uuid PK",
      "    Name varchar(80) UQ",
      "    price numeric(10, 2)",
      "    keeper_id uuid FK",
      "table keepers:",
      "    id",
      "+ plots → keepers (keeper_id)",
    ]);
    expect(visual).toStartWith('Migration("7.sql", "adds", []');
    expect(visual).toContain(
      'Edge("t0", "t1", "keeper_id", "solid", "", "added")',
    );
  });

  test("a changed table marks only the columns that differ", () => {
    const { visual, lines } = drawn(
      `alter table only plots
         add column note text,
         drop column if exists owner cascade,
         alter column size set data type bigint using size::bigint,
         alter column kind set not null,
         rename column a to b;`,
    );
    expect(lines.slice(1)).toEqual([
      "~ table plots:",
      "    + note text",
      "    - owner",
      "    ~ size → bigint",
      "    ~ kind → required",
      "    ~ a → b renamed",
    ]);
    expect(visual).toStartWith('Migration("7.sql", "removes", []');
    expect(visual).toContain('["other columns","unchanged",""]');
  });

  test("a table with a key of two columns that are also references shows both", () => {
    const { visual } = drawn(
      `create table on_plot (
         plot uuid references plots, crop uuid, primary key (plot, crop),
         constraint c foreign key (crop) references crops (id));`,
    );
    expect(visual).toContain('["plot","uuid","PK FK"],["crop","uuid","PK FK"]');
    expect(visual.match(/Edge\(/g)).toHaveLength(2);
  });

  test("a column of an enum the migration makes points at its values", () => {
    const { visual } = drawn(
      "create type mood as enum ('glad', 'sad'); alter table plots add mood public.mood;",
    );
    expect(visual).toContain(
      '[["glad","",""],["sad","",""]], "enum", "added")',
    );
    expect(visual).toContain('Edge("t1", "t0", "mood", "dashed", "", "added")');
  });

  test.each([
    ["delete from plots;", "    ! Deletes every row", "removes"],
    ["delete from plots where id = 1;", "    ! Deletes some rows", "removes"],
    [
      "truncate table plots, crops cascade;",
      "    ! Deletes every row",
      "removes",
    ],
    ["drop table if exists plots;", "- table plots", "removes"],
    ["drop type mood cascade;", "- type mood", "removes"],
    ["drop view shown;", "- view shown", "changes"],
    [
      "update plots set a = 1;",
      "    ! Overwrites values in every row",
      "changes",
    ],
    [
      "with old as (delete from plots where a returning *) insert into kept select * from old;",
      "    ! Deletes some rows",
      "removes",
    ],
    [
      "insert into plots values (1) on conflict (id) do update set a = 2;",
      "    ! Adds rows, or overwrites ones already there",
      "changes",
    ],
    [
      "create index on plots (a);",
      "    ! Index added, blocking writes while it builds",
      "changes",
    ],
    ["create index concurrently on plots (a);", "    ! Index added", "changes"],
    [
      "alter table plots add column a int not null;",
      "    ! a has no default, so this fails if there are rows",
      "changes",
    ],
    [
      "create trigger t after insert or update of a on plots for each row execute function log_it();",
      "+ plots → log_it() (on insert/update)",
      "changes",
    ],
    [
      "create or replace function f(a int) returns int language sql as $$ delete from plots $$;",
      "~ function f()",
      "changes",
    ],
  ] as const)("%s", (sql, line, risk) => {
    const { visual, lines } = drawn(sql);
    expect(lines).toContain(line);
    expect(visual).toStartWith(`Migration("7.sql", "${risk}"`);
  });

  test("policies stand apart from the tables, each with who, what and which rows", () => {
    const { visual, policies, lines } = drawn(
      `create table notes (id int);
       alter table notes enable row level security, force row level security;
       create policy "read own" on notes for select to member, guide using (owner = me() and kind in ('a', 'b)'));
       create policy staff on notes to staff using (true) with check (kind = 'c');
       create policy fence on notes as restrictive for delete using (false);`,
    );
    expect(visual).not.toContain("olicy");
    expect(policies).toBe(
      `Policies([["notes","turned on",[["read own","member, guide",["select"],"owner = me() and kind in ('a', 'b)')","added"],["staff","staff",["select","insert","update","delete"],"every row, and after a write kind = 'c'","added"],["fence (narrows the others)","everyone",["delete"],"false","added"]]]])`,
    );
    expect(lines).toContain("access to notes, row security turned on:");
    expect(lines).toContain(
      "    + read own to member, guide (select) on owner = me() and kind in ('a', 'b)')",
    );
  });

  test.each([
    [
      "a policy dropped to be made again is one changed policy",
      "drop policy if exists own on plots; create policy own on plots for select using (true);",
      '[["plots","",[["own","everyone",["select"],"every row","changed"]]]]',
    ],
    [
      "a dropped policy is gone",
      "drop policy own on plots;",
      '[["plots","",[["own","",[],"","removed"]]]]',
    ],
    [
      "an altered policy says only what it states",
      "alter policy own on plots to keeper;",
      '[["plots","",[["own","keeper",[],"","changed"]]]]',
    ],
    [
      "row security that is turned off stands out alone",
      "alter table plots disable row level security;",
      '[["plots","turned off",[]]]',
    ],
    [
      "a grant and a revoke",
      "revoke all privileges on plots from public; grant select (id, name), insert on plots to anon;",
      '[["plots","",[["revoke all","everyone",["select","insert","update","delete"],"","removed"],["grant select (id, name), insert","anon",["select","insert"],"only id, name","added"]]]]',
    ],
    [
      "a new table with no row security beside one with policies",
      "create table a (id int); create policy own on b using (true);",
      '[["b","",[["own","everyone",["select","insert","update","delete"],"every row","added"]]],["a","off",[]]]',
    ],
  ])("%s", (_name, sql, policies) => {
    expect(drawn(sql).policies).toBe(`Policies(${policies})`);
  });

  test("a migration that touches only policies draws no tables", () => {
    expect(drawn("create policy own on plots using (true);").visual).toBe("");
  });

  test("a table dropped and made again says its rows are gone", () => {
    const { visual, lines } = drawn(
      "drop table plots; create table plots (id int);",
    );
    expect(lines).toContain(
      "    ! Dropped and made again, so its rows are gone",
    );
    expect(visual).toStartWith('Migration("7.sql", "removes"');
  });

  test("what cannot be drawn is named, never dropped", () => {
    expect(
      linesOf(
        "begin; do $$ begin end $$; do $$ begin end $$; select cron.schedule('a', 'b', 'c'); alter table plots cluster on a; commit;",
      ),
    ).toEqual([
      "table plots",
      "Not drawn: DO block ×2",
      "Not drawn: select cron.schedule('', '', '')",
      "Not drawn: alter table plots cluster on a",
    ]);
  });

  test("a file Tend cannot read whole is named beside the ones it draws", () => {
    const { visual, lines } = schemaPicture([
      {
        path: "db/1.sql",
        statements: ["create table a (id int)"],
        onlyAdds: true,
      },
      { path: "db/0.sql", statements: null, onlyAdds: false },
    ]);
    expect(visual).toStartWith(
      'Migration("2 migrations", "changes", ["db/0.sql, not a new file Tend can read whole"], [Entity(',
    );
    expect(lines[1]).toBe(
      "Not drawn: db/0.sql, not a new file Tend can read whole",
    );
  });

  test.each([
    [
      "names that are blank",
      `create table " " (" " int); create type e as enum ('', 'a b c d e f');`,
    ],
    [
      "names alike once shortened",
      `create table ${"a".repeat(50)}1 (id int); create table ${"a".repeat(50)}2 (id int); create table "Plots" (id int); create table plots (id int);`,
    ],
    [
      "two triggers alike",
      "create trigger a after insert on t for each row execute function f(); create trigger b after insert on t for each row execute function f();",
    ],
    [
      "a column with every key",
      "create table a (id int primary key unique references b (id));",
    ],
    [
      "a role with a long name",
      `grant select on a to ${"r".repeat(60)}; revoke all on a from b;`,
    ],
    [
      "a table that points at itself twice",
      "create table a (id int, up int references a (id), down int references a (id));",
    ],
    ["nothing at all", "begin; commit;"],
    [
      "a new table left with no columns",
      "create table t (id int); alter table t drop column id;",
    ],
    [
      "a policy and a table with blank names",
      'create policy " " on plots using (true); alter table " " enable row level security;',
    ],
    [
      "a name whose last kept word is as long as a word may be",
      `create table t ("a b ${"x".repeat(40)} c d" int);`,
    ],
  ])("%s still draw", (_name, sql) => {
    const { visual, policies } = drawn(sql);
    expect(visual + policies).toMatch(/^(?:Migration|Policies)\(/);
  });

  test("a name with a quote in it is one table, in the tables and in the policies", () => {
    const { visual, policies } = drawn(
      `create table "a""b" (id int); create policy own on "a""b" using (true);`,
    );
    expect(visual).toContain(String.raw`"a\"b"`);
    expect(policies).toBe(
      String.raw`Policies([["a\"b","off",[["own","everyone",["select","insert","update","delete"],"every row","added"]]]])`,
    );
  });

  test("a table keeps its policies when it is renamed", () => {
    const { visual, policies } = drawn(
      "create table a (id int); alter table a enable row level security; alter table a rename to b; create policy own on b using (true);",
    );
    expect(visual).toContain(
      'Entity("t0", "b", [["id","int",""]], "", "added")',
    );
    expect(policies).toStartWith('Policies([["b","turned on",[["own"');
    expect(policies.match(/"turned on"|"off"/g)).toHaveLength(1);
  });

  test("tables that trade places are each drawn", () => {
    expect(
      linesOf(
        "alter table plots rename to plots_old; alter table plots_new rename to plots; drop table plots_old;",
      ),
    ).toEqual(["- table plots → plots_old", "~ table plots_new → plots"]);
    expect(
      linesOf("drop table plots; alter table plots_new rename to plots;"),
    ).toEqual(["~ table plots_new → plots", "- table plots"]);
  });

  test("a list as a default is part of its column", () => {
    const { lines } = drawn(
      "alter table plots add column tags text[] default array['a', 'b'] not null, add column n int;",
    );
    expect(lines.slice(1)).toEqual([
      "~ table plots:",
      "    + tags text[]",
      "    + n int",
    ]);
  });

  test.each([
    [
      "a condition inside a value narrows nothing",
      "update plots set name = (select name from keepers where id = 1);",
      "    ! Overwrites values in every row",
    ],
    [
      "a condition beside a value narrows",
      "update plots set name = (select name from keepers) where id = 1;",
      "    ! Overwrites values in some rows",
    ],
    [
      "a condition after a write inside it narrows only its own",
      "with old as (delete from plots returning *) update kept set a = 1 where id = 1;",
      "    ! Deletes every row",
    ],
  ])("%s", (_name, sql, line) => {
    expect(linesOf(sql)).toContain(line);
  });

  test("a column called update is no table", () => {
    expect(linesOf("insert into a select x as update from b;")).toEqual([
      "table a",
      "    ! Adds rows",
    ]);
  });

  test("a column dropped and added again has changed, and what it held is lost", () => {
    const { visual, lines } = drawn(
      "alter table plots drop column c; alter table plots add column c uuid;",
    );
    expect(lines).toContain("    ~ c uuid");
    expect(visual).toStartWith('Migration("7.sql", "removes"');
  });

  test.each([
    [
      "a renamed column is the same column to what comes after it",
      "alter table plots rename column a to b; alter table plots alter column b type bigint; alter table plots alter column b set not null;",
      ["~ table plots:", "    ~ a → b → bigint, required"],
    ],
    [
      "a column added, renamed and dropped is named as made and dropped",
      "alter table plots add column x int not null; alter table plots rename column x to y; alter table plots drop column y;",
      ["~ table plots:", "    - y int", "    ! y is made and dropped here"],
    ],
    [
      "a new column whose type is changed is only new",
      "alter table plots add column x int; alter table plots alter column x type bigint; alter table plots alter column x set not null;",
      ["~ table plots:", "    + x bigint"],
    ],
    [
      "a table made and dropped is named as made and dropped",
      "create table scratch (id int); drop table scratch; create table kept (id int);",
      [
        "- table scratch:",
        "    - id int",
        "    ! Made and dropped here",
        "+ table kept:",
        "    id int",
      ],
    ],
    [
      "a policy that narrows, made and dropped, is named as made and dropped",
      "create policy p on plots as restrictive using (a); drop policy p on plots; create table kept (id int);",
      [
        "+ table kept:",
        "    id int",
        "access to plots:",
        "    - p (narrows the others) to everyone (select, insert, update, delete) on a",
        "access to kept, row security off:",
      ],
    ],
    [
      "a renamed policy is the same policy to what comes after it",
      "alter policy p on plots rename to q; alter policy q on plots to keeper;",
      ["access to plots:", "    ~ p → q to keeper"],
    ],
  ])("%s", (_name, sql, lines) => {
    expect(linesOf(sql)).toEqual(lines);
  });

  test("a column added and dropped again is named as made and dropped", () => {
    const { visual, lines } = drawn(
      "alter table plots add column c uuid not null references keepers (id); alter table plots drop column c;",
    );
    expect(lines.slice(1)).toEqual([
      "~ table plots:",
      "    - c uuid FK",
      "    ! c is made and dropped here",
      "table keepers:",
      "    id",
    ]);
    expect(visual).toStartWith('Migration("7.sql", "changes"');
  });

  test("a migration with thousands of statements says how much it leaves out, in the drawing and in words", () => {
    const grants = Array.from(
      { length: 3_000 },
      (_, at) =>
        `grant select on t${at % 30} to r${at}; select setval('s', ${at});`,
    );
    const { visual, policies, lines } = drawn(grants.join("\n"));
    expect(policies).toContain('["+80 more","",[],"","same"]');
    expect(visual).toContain("more statements");
    expect(lines.length).toBeLessThan(400);
    expect(lines.at(-1)).toMatch(/^… and \d+ more lines$/);
  });

  test("a migration too large to draw whole still draws, and names what is left out", () => {
    const columns = Array.from({ length: 40 }, (_, at) => `c${at} int`);
    const tables = Array.from(
      { length: 45 },
      (_, at) =>
        `create table t${at} (${columns.join(", ")}); alter table old${at} add ${"x".repeat(60)} text;`,
    );
    const { visual } = drawn(tables.join("\n"));
    expect(visual).toContain('["+17 more","",""]');
    expect(visual).toContain("more statements");
  });
});
