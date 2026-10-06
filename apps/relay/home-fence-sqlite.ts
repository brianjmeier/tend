
import type { Database } from "bun:sqlite"

import {
  isValidHomeFence,
  type HomeFence,
  type HomeFenceStore,
} from "./home-fence"
import {
  openSqliteOwnershipFenceRegistry,
  type SqliteSchemaRow,
} from "./ownership-fence-sqlite"

const SCHEMA_VERSION = 2
const LEGACY_HOME_FENCES_SCHEMA = `CREATE TABLE home_fences (
  home_id TEXT PRIMARY KEY
    CHECK(length(home_id) = 26 AND home_id NOT GLOB '*[^a-z2-7]*'),
  generation INTEGER NOT NULL CHECK(generation >= 0),
  secret_digest TEXT NOT NULL
    CHECK(length(secret_digest) = 64 AND secret_digest NOT GLOB '*[^0-9a-f]*')
) STRICT`

const HOME_FENCES_SCHEMA = LEGACY_HOME_FENCES_SCHEMA.replace(
  "CHECK(length(home_id) = 26 AND home_id NOT GLOB '*[^a-z2-7]*')",
  "CHECK((length(home_id) = 26 AND home_id NOT GLOB '*[^a-z2-7]*') OR (length(home_id) = 55 AND substr(home_id, 1, 3) = 'h2-' AND substr(home_id, 4) NOT GLOB '*[^a-z2-7]*' AND substr(home_id, 55, 1) IN ('a', 'q')))",
)

type FenceRow = {
  homeId: string
  generation: number
  secretDigest: string
}

export type SqliteHomeFenceStore = HomeFenceStore & {
  close(): void
}

const expectedSchema: readonly SqliteSchemaRow[] = [
  {
    type: "index",
    name: "sqlite_autoindex_home_fences_1",
    tableName: "home_fences",
    sql: null,
  },
  {
    type: "table",
    name: "home_fences",
    tableName: "home_fences",
    sql: HOME_FENCES_SCHEMA,
  },
]

const statements = (database: Database) => {
  const find = database.query<FenceRow, [string]>(`
    SELECT home_id AS homeId, generation, secret_digest AS secretDigest
    FROM home_fences
    WHERE home_id = ?
  `)
  const insert = database.query<void, [string, number, string]>(`
    INSERT INTO home_fences (home_id, generation, secret_digest)
    VALUES (?, ?, ?)
  `)
  const update = database.query<void, [number, string, string, number, string]>(`
    UPDATE home_fences
    SET generation = ?, secret_digest = ?
    WHERE home_id = ? AND generation = ? AND secret_digest = ?
  `)
  return {
    find: (candidate: HomeFence): HomeFence | undefined => {
      const row = find.get(candidate.homeId)
      return row === null ? undefined : { ...row }
    },
    insert: (candidate: HomeFence) => {
      insert.run(candidate.homeId, candidate.generation, candidate.secretDigest)
    },
    update: (current: HomeFence, successor: HomeFence) => update.run(
      successor.generation,
      successor.secretDigest,
      current.homeId,
      current.generation,
      current.secretDigest,
    ).changes,
    close: () => {
      find.finalize()
      insert.finalize()
      update.finalize()
    },
  }
}

export const openSqliteHomeFenceStore = (path: string): SqliteHomeFenceStore => {
  const registry = openSqliteOwnershipFenceRegistry<HomeFence>({
    path,
    schemaVersion: SCHEMA_VERSION,
    tableName: "home_fences",
    createSchema: HOME_FENCES_SCHEMA,
    expectedSchema,
    legacySchema: {
      version: 1,
      expectedSchema: expectedSchema.map(row => row.sql === null ? row : { ...row, sql: LEGACY_HOME_FENCES_SCHEMA }),
      columns: ['home_id', 'generation', 'secret_digest'],
      readAll: database => database.query<FenceRow, []>('SELECT home_id AS homeId, generation, secret_digest AS secretDigest FROM home_fences ORDER BY home_id').all(),
    },
    keyOf: (fence) => `home:${fence.homeId}`,
    isValid: isValidHomeFence,
    statements,
  })
  return {
    authenticateOrRegister: registry.authenticateOrRegister,
    lookup: homeId => registry.lookup({ homeId, generation: 0, secretDigest: "0".repeat(64) }),
    rotate: registry.rotate,
    close: registry.close,
  }
}
