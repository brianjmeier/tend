import { describe, expect, test } from "bun:test";

import { decodeWith } from "tend";

import {
  NO_RECIPE,
  recipeDecoder,
  recipeRefuses,
  type EnvLine,
} from "./checkout";

const EXAMPLE = {
  envFile: ".env",
  env: { SUPABASE_DB_URL: "{dbUrl}", DB_SSL: "false" },
  seed: ["bun", "run", "db:seed"],
  seedNeeds: "auth",
  seedRequires: "node_modules",
};

const LINES: readonly EnvLine[] = [
  {
    name: "SUPABASE_DB_URL",
    value: "postgresql://postgres:postgres@127.0.0.1:55022/postgres",
  },
  { name: "DB_SSL", value: "false" },
];

describe("the recipe", () => {
  test("a port cannot be turned into a shared login for a seed or checkout", () => {
    for (const env of [
      { DB_URL: "postgresql://postgres:postgres@localhost:{dbPort}/postgres" },
      { DB_PORT: "{dbPort}" },
    ]) {
      expect(recipeRefuses({ ...EXAMPLE, env })).toContain("{dbUrl}");
    }
    expect(
      recipeRefuses({
        ...EXAMPLE,
        env: { DB_PORT: "{dbPort}", DB_URL: "{dbUrl}" },
      }),
    ).toBeNull();
  });

  test("accepts the default, which writes and seeds nothing, and the example", () => {
    expect([recipeRefuses(NO_RECIPE), recipeRefuses(EXAMPLE)]).toEqual([
      null,
      null,
    ]);
    const decoded = decodeWith(recipeDecoder, EXAMPLE);
    expect(decoded).toEqual({
      kind: "decoded",
      value: {
        ...EXAMPLE,
        env: LINES.map((line, at) => ({
          name: line.name,
          value: at === 0 ? "{dbUrl}" : "false",
        })),
        seedNeeds: "auth",
      },
    });
  });

  test("accepts env with no envFile, and seedNeeds or seedRequires with no seed", () => {
    expect(recipeRefuses({ ...EXAMPLE, envFile: "", seed: [] })).toBe(null);
  });

  test("names the first field that is wrong and says what it accepts", () => {
    const { seedRequires: _left, ...missing } = EXAMPLE;
    const said = [
      recipeRefuses("a .env"),
      recipeRefuses(missing),
      recipeRefuses({ ...EXAMPLE, envFile: "/etc/env" }),
      recipeRefuses({ ...EXAMPLE, envFile: "../other/.env" }),
      recipeRefuses({ ...EXAMPLE, env: ["SUPABASE_DB_URL"] }),
      recipeRefuses({ ...EXAMPLE, env: { "1BAD": "{dbUrl}" } }),
      recipeRefuses({ ...EXAMPLE, env: { "BAD-NAME": "x" } }),
      recipeRefuses({ ...EXAMPLE, env: { URL: "{dbHost}" } }),
      recipeRefuses({ ...EXAMPLE, env: { URL: "{dbUrl}\nEVIL=1" } }),
      recipeRefuses({ ...EXAMPLE, env: { PORT: 5432 } }),
      recipeRefuses({ ...EXAMPLE, seed: "bun run db:seed" }),
      recipeRefuses({ ...EXAMPLE, seed: ["bun", 1] }),
      recipeRefuses({ ...EXAMPLE, seed: ["bun", ""] }),
      recipeRefuses({ ...EXAMPLE, seedNeeds: "everything" }),
      recipeRefuses({ ...EXAMPLE, seedRequires: "/abs/node_modules" }),
      recipeRefuses({ ...EXAMPLE, seedRequire: "node_modules" }),
    ];
    expect(said).toEqual([
      "databases.checkout is an object with the fields envFile, env, seed, seedNeeds, seedRequires",
      'seedRequires is missing: seedRequires is a path inside your worktree the seed needs, such as "node_modules", that does not start with / and holds no "..", or "" for none',
      'envFile is a path inside your worktree, such as ".env", that does not start with / and holds no "..", or "" for none',
      'envFile is a path inside your worktree, such as ".env", that does not start with / and holds no "..", or "" for none',
      'env is an object of names to values, such as {"SUPABASE_DB_URL": "{dbUrl}"}, or {} for none',
      'env names "1BAD", which is not a name: a name is letters, digits and _, and does not start with a digit',
      'env names "BAD-NAME", which is not a name: a name is letters, digits and _, and does not start with a digit',
      "env.URL holds {dbHost}, which is no mark: the marks are {dbUrl}, {dbPort}, {apiUrl}, {anonKey}, {serviceRoleKey}",
      "env.URL holds a line break: each value is one line",
      'env.PORT is not text: each value is text, such as "{dbUrl}"',
      'seed is a list of the words of the command, such as ["bun", "run", "db:seed"], or [] for none',
      'seed is a list of the words of the command, such as ["bun", "run", "db:seed"], or [] for none',
      'seed is a list of the words of the command, such as ["bun", "run", "db:seed"], or [] for none',
      'seedNeeds is one of "db", "auth" or "full": the least a lease must ask for when there is a seed',
      'seedRequires is a path inside your worktree the seed needs, such as "node_modules", that does not start with / and holds no "..", or "" for none',
      "seedRequire is no field of databases.checkout: its fields are envFile, env, seed, seedNeeds, seedRequires",
    ]);
  });
});
