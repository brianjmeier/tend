import { expect, test } from "bun:test";

import { staticNote } from "../../packages/kit/src/describer";
import { seededRandom } from "../../packages/world/src/fake";
import { schemaPicture } from "./schema-picture";
import { statementsIn } from "./statements";

const MIGRATIONS = 600;

const seeded = (seed: number) => {
  const random = seededRandom(BigInt(seed));
  return (below: number): number => {
    const bytes = new Uint8Array(4);
    random.fill(bytes);
    return new DataView(bytes.buffer).getUint32(0, true) % below;
  };
};

const NAMES = [
  "a",
  "b",
  "public.a",
  "s.a",
  '" "',
  '"A"',
  '"a""b"',
  '"a b c d e f"',
  `"a b ${"x".repeat(40)} c d"`,
  "z".repeat(40),
  "z".repeat(63),
];

const TYPES = [
  "int",
  "text[] default array['a', 'b'] not null",
  "timestamp with time zone",
  "uuid primary key references b (id)",
  "mood unique",
];

const migrationFrom = (seed: number): string => {
  const next = seeded(seed);
  const one = (all: readonly string[]): string => all[next(all.length)]!;
  const name = () => one(NAMES);
  const statement = (): string =>
    one([
      `create table ${name()} (${name()} ${one(TYPES)}, ${name()} ${one(TYPES)})`,
      `create table ${name()} (id int)`,
      `alter table ${name()} add column ${name()} ${one(TYPES)}`,
      `alter table ${name()} drop column ${one(["id", name()])}`,
      `alter table ${name()} rename to ${name()}`,
      `alter table ${name()} rename column ${name()} to ${name()}`,
      `alter table ${name()} add foreign key (${name()}) references ${name()} (${name()})`,
      `alter table ${name()} ${one(["enable", "disable"])} row level security`,
      `drop table ${name()} cascade`,
      `create type mood as enum ('', 'a', 'a b c d e f')`,
      `create policy ${name()} on ${name()} to ${name()} using (${one(["true", "a = ''"])})`,
      `drop policy ${name()} on ${name()}`,
      `grant select, insert on ${name()} to ${name()}`,
      `create or replace function ${name()}() returns int language sql as $$ ; $$`,
      `create trigger ${name()} after insert on ${name()} for each row execute function ${name()}()`,
      `update ${name()} set a = 1`,
      `do $$ begin end $$`,
    ]);
  return Array.from({ length: 1 + next(14) }, statement).join(";\n");
};

test("every migration draws, whatever its names and whatever it undoes", () => {
  const refused = Array.from({ length: MIGRATIONS }, (_, seed) =>
    migrationFrom(seed + 1),
  ).filter((sql) => {
    const { visual, policies } = schemaPicture([
      { path: "db/7.sql", statements: statementsIn(sql), onlyAdds: false },
    ]);
    const parts = [visual, policies].filter((part) => part !== null);
    return (
      staticNote(`root = Stack("stack", [${parts.join(", ")}])`).kind !==
      "drawn"
    );
  });
  expect(refused.slice(0, 1)).toEqual([]);
});
