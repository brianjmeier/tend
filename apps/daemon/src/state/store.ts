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
  type Database,
} from "../../../../packages/world/src/index";

type Schema = {
  readonly part: { readonly key: string; readonly value: string };
  readonly document: {
    readonly revision: number;
    readonly build: string | null;
  };
};

const VERSION = 1;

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
const SET_VERSION_QUERY =
  sql`pragma user_version = ${sql.lit(VERSION)}`.compile(built);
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
    database.run(SET_VERSION_QUERY);
  });

const storedIn = (database: Database): Stored => {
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

export const buildThatWrote = (database: Database): string | null => {
  const [document] = database.rows(
    SELECT_DOCUMENT_QUERY,
  ) as unknown as readonly { readonly build: string | null }[];
  return document?.build ?? null;
};

export const inspected = (database: Database): Readied => {
  const version = versionOf(database);
  if (version > VERSION) return { kind: "newer", version };
  if (version < VERSION)
    throw new DatabaseError(
      "unreadable",
      "the state database",
      `it is at version ${version}, not ${VERSION}`,
    );
  return { kind: "stored", stored: storedIn(database) };
};

export const readied = (database: Database): Readied => {
  database.run(WAL_QUERY);
  database.run(SYNC_QUERY);
  database.run(JOURNAL_LIMIT_QUERY);
  database.run(OVERWRITE_QUERY);
  if (versionOf(database) === 0) made(database);
  return inspected(database);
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
