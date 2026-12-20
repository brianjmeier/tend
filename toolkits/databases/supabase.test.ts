import { describe, expect, test } from "bun:test";

import {
  activityOf,
  activityProbeOf,
  causeOf,
  configProblemOf,
  connectOf,
  contentPathsOf,
  databaseLinesOf,
  isPortTaken,
  migrationProblemOf,
  rewriteConfig,
  seedPathsOf,
} from "./supabase";

const RERUN =
  "Try rerunning the command with --debug to troubleshoot the error.";

const PULLED = Array.from(
  { length: 60 },
  (_, index) => `service-${index} Skipped - Image is already pulled.`,
);

describe("what supabase status says", () => {
  test("a renamed CLI's status is read under either name, and db reads only the database URL", () => {
    const status = JSON.parse(
      JSON.stringify({
        REST_URL: "http://127.0.0.1:55121/rest/v1",
        DB_URL: "postgresql://postgres:postgres@127.0.0.1:55122/postgres",
        PUBLISHABLE_KEY: "sb_publishable_x",
        SECRET_KEY: "sb_secret_y",
      }),
    );
    expect(connectOf(status, "full")).toEqual({
      needs: "full",
      apiUrl: "http://127.0.0.1:55121",
      dbUrl: "postgresql://postgres:postgres@127.0.0.1:55122/postgres",
      anonKey: "sb_publishable_x",
      serviceRoleKey: "sb_secret_y",
    });
    expect(
      connectOf(
        {
          API_URL: "http://a",
          DB_URL: "postgresql://d",
          ANON_KEY: "k",
          SERVICE_ROLE_KEY: "s",
        },
        "auth",
      ),
    ).toEqual({
      needs: "auth",
      apiUrl: "http://a",
      dbUrl: "postgresql://d",
      anonKey: "k",
      serviceRoleKey: "s",
    });
    expect(connectOf({ DB_URL: "postgresql://d" }, "db")).toEqual({
      needs: "db",
      dbUrl: "postgresql://d",
    });
  });

  test("a status that leaves out what is needed says what it did name", () => {
    expect(connectOf({ DB_URL: "postgresql://d" }, "full")).toBe(
      "supabase status did not name the API, its keys and the database URL (it named DB_URL)",
    );
    expect(connectOf({}, "db")).toBe(
      "supabase status did not name the database URL (it named nothing)",
    );
  });
});

describe("the activity probe", () => {
  test("reads the counters from template1 inside the container, for the database the URL names", () => {
    expect(
      activityProbeOf({
        needs: "db",
        dbUrl: "postgresql://postgres:postgres@127.0.0.1:55122/postgres",
      }),
    ).toEqual({
      sql: "select xact_commit + xact_rollback, numbackends from pg_stat_database where datname = 'postgres'",
    });
    expect(
      activityProbeOf({
        needs: "db",
        dbUrl: "postgresql://p:p@127.0.0.1:1/x;drop",
      }),
    ).toBe('the database name "x;drop" is not one whose counters are read');
  });

  test("parses psql's line of counters, and says what it got otherwise", () => {
    expect(activityOf("1234|2\n")).toEqual({
      transactions: 1234,
      connections: 2,
    });
    expect(activityOf("")).toBe(
      'pg_stat_database answered "", not its counters',
    );
  });
});

describe("what a failed start says", () => {
  test("the CLI's own error, past its warnings and image lines", () => {
    const stderr = [
      "Using workdir /pantry/1",
      "WARNING: The following container names are not valid to exclude: meta, inbucket, analytics",
      ...PULLED,
      "Applying migration 20261014030926_stage1.sql...",
      'ERROR: duplicate key value violates unique constraint "schema_migrations_pkey" (SQLSTATE 23505)',
      "At statement: 0",
      RERUN,
    ].join("\n");
    const said = causeOf(stderr);
    expect(
      said.startsWith(
        'Applying migration 20261014030926_stage1.sql...\nERROR: duplicate key value violates unique constraint "schema_migrations_pkey" (SQLSTATE 23505)\nAt statement: 0',
      ),
    ).toBe(true);
    expect(said).not.toContain("Skipped");
  });

  test("the database's own PANIC, FATAL and ERROR lines, never a client's", () => {
    const logs = [
      "2026-10-16 01:50:00.000 UTC [1] LOG:  starting PostgreSQL 17.6",
      '2026-10-26 15:20:03.000 UTC [88] postgres@postgres ERROR:  relation "x" does not exist at character 15',
      "2026-10-26 15:20:04.000 UTC [89] postgres@postgres FATAL:  terminating connection due to administrator command",
      "2026-10-16 01:50:01.000 UTC [1] FATAL:  could not map anonymous shared memory: Cannot allocate memory",
      '2026-10-26 15:20:01.000 UTC [12] ERROR:  could not extend file "base/5/1259": No space left on device',
      "2026-10-26 15:20:02.000 UTC [12] PANIC:  could not write to file",
    ].join("\n");
    expect(databaseLinesOf(logs)).toBe(
      [
        "2026-10-16 01:50:01.000 UTC [1] FATAL:  could not map anonymous shared memory: Cannot allocate memory",
        '2026-10-26 15:20:01.000 UTC [12] ERROR:  could not extend file "base/5/1259": No space left on device',
        "2026-10-26 15:20:02.000 UTC [12] PANIC:  could not write to file",
      ].join("\n"),
    );
    expect(
      databaseLinesOf(
        '2026-10-26 15:20:03.000 UTC [88] postgres@postgres ERROR:  relation "x" does not exist',
      ),
    ).toBe("");
  });

  test("a port already taken is told apart from any other failure", () => {
    expect(
      isPortTaken(
        [
          "Using workdir /pantry/1",
          "failed to start docker container: address already in use",
          RERUN,
        ].join("\n"),
      ),
    ).toBe(true);
    expect(
      isPortTaken("Bind for 0.0.0.0:55022 failed: port is already allocated"),
    ).toBe(true);
    expect(isPortTaken("ERROR: the migration broke")).toBe(false);
  });
});

describe("the folder a database is built from", () => {
  test("its project id and every port move into the block, each keeping its last two digits", () => {
    const config = [
      'project_id = "shop"',
      "[api]",
      "port = 54321",
      "[db]",
      "port = 54322",
      "shadow_port = 54320",
      "[inbucket]",
      "smtp_port = 54325 # mail",
    ].join("\n");
    expect(rewriteConfig(config, "databases-t-1", 3)).toBe(
      [
        'project_id = "databases-t-1"',
        "[api]",
        "port = 35321",
        "[db]",
        "port = 35322",
        "shadow_port = 35320",
        "[inbucket]",
        "smtp_port = 35325 # mail",
      ].join("\n"),
    );
  });

  test("a config whose project or a port the move did not reach is named, and one that does not read as TOML", () => {
    const moved = (config: string): string | null =>
      configProblemOf(
        rewriteConfig(config, "databases-t-1", 3),
        "databases-t-1",
        3,
      );
    const plain = [
      'project_id = "shop"',
      "[api]",
      "port = 54321",
      "[db]",
      "port = 54322",
      "[db.pooler]",
      "port = 54329",
    ].join("\n");
    expect(moved(plain) === null).toBe(true);
    expect(
      moved('"project_id" = "databases-t-2"\n[db]\nport = 54322\n'),
    ).toContain("does not name its project on a plain line");
    expect(moved("[db]\nport = 54322\n")).toContain(
      "does not name its project on a plain line",
    );
    expect(moved('project_id = "shop"\ndb = { port = 54322 }\n')).toContain(
      "sets db.port where the toolkit cannot move it",
    );
    expect(moved('project_id = "shop"\ndb.shadow_port = 54320\n')).toContain(
      "sets db.shadow_port where the toolkit cannot move it",
    );
    expect(moved('project_id = "shop"\n[db]\n"port" = 54322\n')).toContain(
      "sets db.port where the toolkit cannot move it",
    );
    expect(
      moved('project_id = "shop"\n[db]\nport = "env(DB_PORT)"\n'),
    ).toContain("sets db.port where the toolkit cannot move it");
    expect(moved('project_id = """\nshop"""\n')).toContain(
      "does not read as TOML",
    );
  });

  test("the seed files are the ones its config names, ./seed.sql when it names none", () => {
    expect(seedPathsOf("[db]\nport = 1\n")).toEqual(["./seed.sql"]);
    expect(
      seedPathsOf(
        "[db.seed]\nenabled = true\nsql_paths = [\"./seeds/*.sql\", './more.sql']\n[studio]\nport = 2\n",
      ),
    ).toEqual(["./seeds/*.sql", "./more.sql"]);
  });

  test("the templates it names outside supabase/ are copied too, and none outside the worktree", () => {
    expect(
      contentPathsOf(
        '[auth.email.template.invite]\ncontent_path = "./templates/invite.html"\ncontent_path = "./supabase/templates/a.html"\ncontent_path = "../secret.html"\ncontent_path = "/etc/passwd"\n',
      ),
    ).toEqual(["templates/invite.html"]);
  });

  test("two migrations of one version are named, with the newest version", () => {
    expect(
      migrationProblemOf([
        "20260101000000_a.sql",
        "20260102000000_b.sql",
        "notes.md",
      ]),
    ).toBeNull();
    const problem = migrationProblemOf([
      "20260101000000_b.sql",
      "20260101000000_a.sql",
      "20260102000000_c.sql",
    ]);
    expect(problem).toContain(
      "more than one migration with version 20260101000000: 20260101000000_a.sql and 20260101000000_b.sql",
    );
    expect(problem).toContain("the newest here is 20260102000000");
  });
});
