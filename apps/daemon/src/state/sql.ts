import { DummyDriver, Kysely, SqliteAdapter, SqliteIntrospector, SqliteQueryCompiler, sql, type Compilable } from "kysely"

import { DatabaseError, type Database } from "../../../../packages/world/src/index"

type Schema = {
  readonly part: { readonly key: string; readonly value: string }
  readonly document: { readonly only: number; readonly revision: number; readonly build: string | null }
}

export const VERSION = 1

const ONLY = 1

const built = new Kysely<Schema>({
  dialect: {
    createAdapter: () => new SqliteAdapter(),
    createDriver: () => new DummyDriver(),
    createIntrospector: (db) => new SqliteIntrospector(db),
    createQueryCompiler: () => new SqliteQueryCompiler(),
  },
})

const rowsOf = <Row>(database: Database, query: Compilable<Row>): readonly Row[] => database.rows(query.compile()) as unknown as readonly Row[]

export type StoredPart = { readonly key: string; readonly value: string }

export type Stored = { readonly revision: number; readonly build: string | null; readonly parts: readonly StoredPart[] }

export type Readied = { readonly kind: "stored"; readonly stored: Stored } | { readonly kind: "newer"; readonly version: number }

export type Landing = {
  readonly revision: number
  readonly build: string | null
  readonly upserts: ReadonlyMap<string, string>
  readonly deletes: ReadonlySet<string>
}

const versionOf = (database: Database): number => {
  const [row] = database.rows(sql`pragma user_version`.compile(built)) as unknown as readonly { readonly user_version: number }[]
  return row?.user_version ?? 0
}

const made = (database: Database): void =>
  database.atomically(() => {
    database.run(built.schema.createTable("part").addColumn("key", "text", (column) => column.primaryKey()).addColumn("value", "text", (column) => column.notNull()).compile())
    database.run(
      built.schema
        .createTable("document")
        .addColumn("only", "integer", (column) => column.primaryKey().check(sql`only = ${sql.lit(ONLY)}`))
        .addColumn("revision", "integer", (column) => column.notNull())
        .addColumn("build", "text")
        .compile(),
    )
    database.run(built.insertInto("document").values({ only: ONLY, revision: 0, build: null }).compile())
    database.run(sql`pragma user_version = ${sql.lit(VERSION)}`.compile(built))
  })

export const storedIn = (database: Database): Stored => {
  const [document] = rowsOf(database, built.selectFrom("document").select(["revision", "build"]).where("only", "=", ONLY))
  return { revision: document?.revision ?? 0, build: document?.build ?? null, parts: rowsOf(database, built.selectFrom("part").select(["key", "value"]).orderBy("key")) }
}

export const inspected = (database: Database): Readied => {
  const version = versionOf(database)
  if (version > VERSION) return { kind: "newer", version }
  if (version < VERSION) throw new DatabaseError("unreadable", "the state database", `it is at version ${version}, not ${VERSION}`)
  return { kind: "stored", stored: storedIn(database) }
}

export const readied = (database: Database): Readied => {
  database.run(sql`pragma journal_mode = wal`.compile(built))
  database.run(sql`pragma synchronous = full`.compile(built))
  const version = versionOf(database)
  if (version > VERSION) return { kind: "newer", version }
  if (version === 0) made(database)
  return { kind: "stored", stored: storedIn(database) }
}

const landIn = (database: Database, landing: Landing): void => {
  for (const [key, value] of landing.upserts) {
    database.run(
      built
        .insertInto("part")
        .values({ key, value })
        .onConflict((conflict) => conflict.column("key").doUpdateSet({ value: (row) => row.ref("excluded.value") }))
        .compile(),
    )
  }
  for (const key of landing.deletes) database.run(built.deleteFrom("part").where("key", "=", key).compile())
  database.run(built.updateTable("document").set({ revision: landing.revision, build: landing.build }).where("only", "=", ONLY).compile())
}

export const land = (database: Database, landing: Landing): void => database.atomically(() => landIn(database, landing))

export const replaced = (database: Database, stored: Stored): void =>
  database.atomically(() => {
    database.run(built.deleteFrom("part").compile())
    landIn(database, { revision: stored.revision, build: stored.build, upserts: new Map(stored.parts.map((part) => [part.key, part.value])), deletes: new Set() })
  })
