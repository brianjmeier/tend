import {
  DummyDriver,
  Kysely,
  SqliteAdapter,
  SqliteIntrospector,
  SqliteQueryCompiler,
  sql,
} from "kysely";

import {
  DatabaseError,
  thrownWords,
  type Database,
} from "../../../../packages/world/src/index";

type Schema = {
  readonly part: { readonly key: string; readonly value: string };
  readonly document: {
    readonly revision: number;
    readonly build: string | null;
  };
};

export type Step = (database: Database) => void;

const FIRST = 1;

// Before the first step that changes the part or document table ships: the copy kept for the older build
// (`keptBefore`, state/index.ts) is read whole with this build's queries before any step runs, and the
// staged check does not take that path. Read the copy in its own format, or have the staged check run it,
// or every update from an older format fails to start.
export const STEPS: readonly Step[] = [];

const latestOf = (steps: readonly Step[]): number => FIRST + steps.length;

export const WAL_KEPT_BYTES = 1 << 20;

const built = new Kysely<Schema>({
  dialect: {
    createAdapter: () => new SqliteAdapter(),
    createDriver: () => new DummyDriver(),
    createIntrospector: (db) => new SqliteIntrospector(db),
    createQueryCompiler: () => new SqliteQueryCompiler(),
  },
});

const VERSION_QUERY = sql`pragma user_version`.compile(built);
const WAL_QUERY = sql`pragma journal_mode = wal`.compile(built);
const SYNC_QUERY = sql`pragma synchronous = normal`.compile(built);
const OVERWRITE_QUERY = sql`pragma secure_delete = on`.compile(built);
const JOURNAL_LIMIT_QUERY =
  sql`pragma journal_size_limit = ${sql.lit(WAL_KEPT_BYTES)}`.compile(built);
const CREATE_PART_QUERY = built.schema
  .createTable("part")
  .addColumn("key", "text", (column) => column.primaryKey())
  .addColumn("value", "text", (column) => column.notNull())
  .compile();
const CREATE_DOCUMENT_QUERY = built.schema
  .createTable("document")
  .addColumn("revision", "integer", (column) => column.notNull())
  .addColumn("build", "text")
  .compile();
const INSERT_DOCUMENT_QUERY = built
  .insertInto("document")
  .values({ revision: 0, build: null })
  .compile();
const setVersion = (version: number) =>
  sql`pragma user_version = ${sql.lit(version)}`.compile(built);
const SELECT_DOCUMENT_QUERY = built
  .selectFrom("document")
  .select(["revision", "build"])
  .compile();
const SELECT_PARTS_QUERY = built
  .selectFrom("part")
  .select(["key", "value"])
  .orderBy("key")
  .compile();
const UPSERT_PART_SQL = built
  .insertInto("part")
  .values({ key: "", value: "" })
  .onConflict((conflict) =>
    conflict
      .column("key")
      .doUpdateSet({ value: (row) => row.ref("excluded.value") }),
  )
  .compile().sql;
const DELETE_PART_SQL = built
  .deleteFrom("part")
  .where("key", "=", "")
  .compile().sql;
const UPDATE_DOCUMENT_SQL = built
  .updateTable("document")
  .set({ revision: 0, build: null })
  .compile().sql;

type StoredPart = { readonly key: string; readonly value: string };

export type Stored = {
  readonly revision: number;
  readonly build: string | null;
  readonly parts: readonly StoredPart[];
};

export type Readied =
  | { readonly kind: "stored"; readonly stored: Stored }
  | { readonly kind: "newer"; readonly version: number };

type Landing = {
  readonly revision: number;
  readonly build: string | null;
  readonly upserts: ReadonlyMap<string, string>;
  readonly deletes: ReadonlySet<string>;
};

const versionOf = (database: Database): number => {
  const [row] = database.rows(VERSION_QUERY) as unknown as readonly {
    readonly user_version: number;
  }[];
  return row?.user_version ?? 0;
};

const made = (database: Database): void =>
  database.atomically(() => {
    database.run(CREATE_PART_QUERY);
    database.run(CREATE_DOCUMENT_QUERY);
    database.run(INSERT_DOCUMENT_QUERY);
    database.run(setVersion(FIRST));
  });

const climbed = (database: Database, steps: readonly Step[]): void => {
  const from = versionOf(database);
  const to = latestOf(steps);
  let at = from;
  try {
    database.atomically(() => {
      for (; at < to; at += 1) steps[at - FIRST]!(database);
      database.run(setVersion(to));
    });
  } catch (error) {
    throw new Error(
      `the state database could not be brought from state version ${from} to ${to}: its step from ${at} to ${at + 1} failed: ${thrownWords(error)}`,
    );
  }
};

export const storedIn = (database: Database): Stored => {
  const [document] = database.rows(
    SELECT_DOCUMENT_QUERY,
  ) as unknown as readonly {
    readonly revision: number;
    readonly build: string | null;
  }[];
  if (document === undefined)
    throw new DatabaseError(
      "unreadable",
      "the state database",
      "it has no document row",
    );
  return {
    revision: document.revision,
    build: document.build,
    parts: database.rows(
      SELECT_PARTS_QUERY,
    ) as unknown as readonly StoredPart[],
  };
};

export type Written = {
  readonly revision: number;
  readonly build: string | null;
};

export const writtenIn = (database: Database): Written | null => {
  const [document] = database.rows(
    SELECT_DOCUMENT_QUERY,
  ) as unknown as readonly Written[];
  return document ?? null;
};

export type Standing =
  | { readonly kind: "newer"; readonly version: number }
  | { readonly kind: "older"; readonly version: number }
  | { readonly kind: "current" };

export const standingThrough =
  (steps: readonly Step[]) =>
  (database: Database): Standing => {
    const version = versionOf(database);
    if (version > latestOf(steps)) return { kind: "newer", version };
    return version < latestOf(steps)
      ? { kind: "older", version }
      : { kind: "current" };
  };

export const inspected = (database: Database): Readied => {
  const standing = standingThrough(STEPS)(database);
  if (standing.kind === "newer") return standing;
  if (standing.kind === "older")
    throw new DatabaseError(
      "unreadable",
      "the state database",
      `it is at version ${standing.version}, not ${latestOf(STEPS)}`,
    );
  return { kind: "stored", stored: storedIn(database) };
};

export const preparedThrough =
  (steps: readonly Step[]) =>
  (database: Database): Standing => {
    database.run(WAL_QUERY);
    database.run(SYNC_QUERY);
    database.run(JOURNAL_LIMIT_QUERY);
    database.run(OVERWRITE_QUERY);
    if (versionOf(database) === 0) made(database);
    return standingThrough(steps)(database);
  };

export const readiedThrough =
  (steps: readonly Step[]) =>
  (database: Database): Readied => {
    const standing = preparedThrough(steps)(database);
    if (standing.kind === "newer") return standing;
    if (standing.kind === "older") climbed(database, steps);
    return { kind: "stored", stored: storedIn(database) };
  };

export const land = (database: Database, landing: Landing): void =>
  database.atomically(() => {
    for (const [key, value] of landing.upserts)
      database.run({ sql: UPSERT_PART_SQL, parameters: [key, value] });
    for (const key of landing.deletes)
      database.run({ sql: DELETE_PART_SQL, parameters: [key] });
    database.run({
      sql: UPDATE_DOCUMENT_SQL,
      parameters: [landing.revision, landing.build],
    });
  });
