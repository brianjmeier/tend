import { describe, expect, test } from "bun:test";

import { decodeWith } from "tend";

import { envNamesOf, recipeDecoder, seedLineOf } from "./checkout";

const EXAMPLE = {
  envFile: ".env",
  env: { SUPABASE_DB_URL: "{dbUrl}", DB_SSL: "false" },
  seed: ["bun", "run", "db:seed"],
  seedNeeds: "auth",
  seedRequires: "node_modules",
};

const ROLES = {
  ...EXAMPLE,
  otherEnvFiles: {
    "apps/web/.env.local": { DATABASE_URL: "{dbUrl:app_user}" },
  },
};

describe("the recipe of a leased checkout", () => {
  test("is handed to Leasehold as it was written, with other roles and env files or without", () => {
    expect(
      [EXAMPLE, ROLES].map((recipe) => decodeWith(recipeDecoder, recipe)),
    ).toEqual([
      { kind: "decoded", value: EXAMPLE },
      { kind: "decoded", value: ROLES },
    ]);
  });

  test("with a fixed login on the lease's port is refused, and the refusal says how to name the role", () => {
    const read = decodeWith(recipeDecoder, {
      ...EXAMPLE,
      env: { APP: "postgresql://app_user:fixed@localhost:{dbPort}/postgres" },
    });
    expect([read.kind, JSON.stringify(read).includes("{dbUrl:")]).toEqual([
      "refused",
      true,
    ]);
  });

  test("names the lines of every env file it writes", () => {
    expect(envNamesOf(ROLES)).toEqual([
      "SUPABASE_DB_URL",
      "DB_SSL",
      "DATABASE_URL",
    ]);
  });

  test("runs its seed with the lines of its own env file, whatever other files hold", () => {
    const line = "DB_SSL=false SUPABASE_DB_URL='{dbUrl}' bun run db:seed";
    expect([seedLineOf(EXAMPLE), seedLineOf(ROLES)]).toEqual([line, line]);
  });
});
