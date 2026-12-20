import { describe, expect, test } from "bun:test";

import { decodeWith } from "tend";

import {
  BLOCK_BEGIN,
  BLOCK_END,
  linesFor,
  NO_RECIPE,
  recipeDecoder,
  recipeRefuses,
  seedMissingWords,
  seedNeedsRefusal,
  withBlock,
  withoutBlock,
  type EnvLine,
  type Recipe,
} from "./checkout";

const EXAMPLE = {
  envFile: ".env",
  env: { SUPABASE_DB_URL: "{dbUrl}", DB_SSL: "false" },
  seed: ["bun", "run", "db:seed"],
  seedNeeds: "auth",
  seedRequires: "node_modules",
};

const recipe = (fields: Partial<Recipe>): Recipe => ({
  envFile: "",
  env: [],
  seed: [],
  seedNeeds: "db",
  seedRequires: "",
  ...fields,
});

const LINES: readonly EnvLine[] = [
  {
    name: "SUPABASE_DB_URL",
    value: "postgresql://postgres:postgres@127.0.0.1:55022/postgres",
  },
  { name: "DB_SSL", value: "false" },
];

const BLOCK = [
  BLOCK_BEGIN,
  "SUPABASE_DB_URL=postgresql://postgres:postgres@127.0.0.1:55022/postgres",
  "DB_SSL=false",
  BLOCK_END,
].join("\n");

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

  test("a seed refuses a lease that asks for less than it needs, in words", () => {
    const seeding = recipe({
      seed: ["bun", "run", "db:seed"],
      seedNeeds: "auth",
    });
    expect([
      seedNeedsRefusal(seeding, "db"),
      seedNeedsRefusal(seeding, "auth"),
      seedNeedsRefusal(seeding, "full"),
    ]).toEqual([
      "the seed here (bun run db:seed) needs auth: ask with needs auth or full",
      null,
      null,
    ]);
    expect(seedNeedsRefusal({ ...seeding, seedNeeds: "full" }, "auth")).toBe(
      "the seed here (bun run db:seed) needs full: ask with needs full",
    );
    expect(seedNeedsRefusal({ ...seeding, seed: [] }, "db")).toBe(null);
    expect(
      seedMissingWords(
        { ...seeding, seedRequires: "node_modules" },
        "/work/t1",
      ),
    ).toBe(
      "Your worktree /work/t1 has no node_modules, which the seed (bun run db:seed) needs. Make it, then ask again.",
    );
  });
});

describe("the lines for a lease", () => {
  const env: readonly EnvLine[] = [
    { name: "SUPABASE_DB_URL", value: "{dbUrl}" },
    { name: "DB_PORT", value: "{dbPort}" },
    { name: "API", value: "{apiUrl}/rest" },
    { name: "KEYS", value: "{anonKey}:{serviceRoleKey}" },
    { name: "DB_SSL", value: "false" },
  ];
  const dbUrl = "postgresql://postgres:postgres@127.0.0.1:55022/postgres";

  test("replace each mark from what connects, in the setting's order", () => {
    expect(
      linesFor(env, {
        needs: "auth",
        dbUrl,
        apiUrl: "http://127.0.0.1:55021",
        anonKey: "anon",
        serviceRoleKey: "secret",
      }),
    ).toEqual([
      { name: "SUPABASE_DB_URL", value: dbUrl },
      { name: "DB_PORT", value: "55022" },
      { name: "API", value: "http://127.0.0.1:55021/rest" },
      { name: "KEYS", value: "anon:secret" },
      { name: "DB_SSL", value: "false" },
    ]);
  });

  test("leave out an entry that uses a mark the lease does not have", () => {
    expect(
      linesFor(env, { needs: "db", dbUrl }).map((line) => line.name),
    ).toEqual(["SUPABASE_DB_URL", "DB_PORT", "DB_SSL"]);
  });
});

describe("the env file's text", () => {
  test("a block goes at the end of a file with other lines, keeping lines that set the same names", () => {
    const before = "# mine\nSUPABASE_DB_URL=postgresql://elsewhere\nOTHER=1\n";
    expect(withBlock(before, LINES)).toBe(`${before}${BLOCK}\n`);
  });

  test("a block makes up an empty file and a file that was not there", () => {
    expect(withBlock("", LINES)).toBe(`${BLOCK}\n`);
  });

  test("a file with no line break at its end gets one before the block, and loses it again", () => {
    const before = "OTHER=1";
    expect(withBlock(before, LINES)).toBe(`OTHER=1\n${BLOCK}`);
    expect(withoutBlock(withBlock(before, LINES))).toBe(before);
  });

  test("a block already there is replaced where it stands, and nothing else moves", () => {
    const before = `A=1\n${BLOCK}\nB=2\n`;
    const changed = withBlock(before, [
      { name: "SUPABASE_DB_URL", value: "postgresql://new" },
    ]);
    expect(changed).toBe(
      `A=1\n${BLOCK_BEGIN}\nSUPABASE_DB_URL=postgresql://new\n${BLOCK_END}\nB=2\n`,
    );
  });

  test("taking it out leaves the file as it was, byte for byte", () => {
    const files = [
      "# mine\r\nSUPABASE_DB_URL=x\r\n",
      "A=1\n\n\n",
      "A=1",
      "",
      "\n",
    ];
    expect(
      files.map((before) => withoutBlock(withBlock(before, LINES)) === before),
    ).toEqual([true, true, true, true, true]);
    expect(withoutBlock(`A=1\n${BLOCK}\nB=2\n`)).toBe("A=1\nB=2\n");
  });

  test("a file that was only the block holds nothing once it is out, and one with no block is untouched", () => {
    expect([withoutBlock(`${BLOCK}\n`), withoutBlock("A=1\n")]).toEqual([
      "",
      "A=1\n",
    ]);
  });

  test("a begin line with no end line is no block", () => {
    const broken = `${BLOCK_BEGIN}\nA=1\n`;
    expect(withoutBlock(broken)).toBe(broken);
    expect(withBlock(broken, LINES)).toBe(`${broken}${BLOCK}\n`);
    expect(withoutBlock(withBlock(broken, LINES))).toBe(broken);
  });
});
