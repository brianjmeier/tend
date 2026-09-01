/** Bun's durable relay-fence authority. Kept out of the shared relay core so
 * the Cloudflare Worker never imports Bun's SQLite runtime. */

import { Database } from "bun:sqlite"
import { closeSync, constants, lstatSync, openSync } from "node:fs"
import { dirname, isAbsolute } from "node:path"

import { HOME_ID_PATTERN } from "./frames"
import {
  isImmediateHomeFenceSuccessor,
  sameHomeFence,
  type HomeFence,
  type HomeFenceAuthentication,
  type HomeFenceStore,
} from "./home-fence"

const SCHEMA_VERSION = 1
const HOME_FENCES_SCHEMA = `CREATE TABLE home_fences (
  home_id TEXT PRIMARY KEY
    CHECK(length(home_id) = 26 AND home_id NOT GLOB '*[^a-z2-7]*'),
  generation INTEGER NOT NULL CHECK(generation >= 0),
  secret_digest TEXT NOT NULL
    CHECK(length(secret_digest) = 64 AND secret_digest NOT GLOB '*[^0-9a-f]*')
) STRICT`

type FenceRow = {
  homeId: string
  generation: number
  secretDigest: string
}

type SchemaRow = {
  type: string
  name: string
  tableName: string
  sql: string | null
}

export type SqliteHomeFenceStore = HomeFenceStore & {
  close(): void
}

const assertPrivateDirectory = (path: string): void => {
  const stat = lstatSync(dirname(path))
  if (!stat.isDirectory()) throw new Error("relay fence parent is not a directory")
  if (typeof process.getuid === "function" && stat.uid !== process.getuid()) {
    throw new Error("relay fence parent is not owned by this user")
  }
  if ((stat.mode & 0o022) !== 0) throw new Error("relay fence parent is writable by another user")
}

const assertPrivateRegistry = (path: string): { dev: number; ino: number } => {
  const stat = lstatSync(path)
  if (!stat.isFile() || stat.nlink !== 1) throw new Error("relay fence registry is not a private regular file")
  if (typeof process.getuid === "function" && stat.uid !== process.getuid()) {
    throw new Error("relay fence registry is not owned by this user")
  }
  if ((stat.mode & 0o077) !== 0) throw new Error("relay fence registry is readable or writable by another user")
  return { dev: stat.dev, ino: stat.ino }
}

const createRegistryFile = (path: string): boolean => {
  try {
    const descriptor = openSync(
      path,
      constants.O_CREAT |
        constants.O_EXCL |
        constants.O_NOFOLLOW |
        constants.O_RDWR,
      0o600,
    )
    closeSync(descriptor)
    return true
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "EEXIST") return false
    throw error
  }
}

const decodeFence = (row: FenceRow): HomeFence => {
  if (
    typeof row.homeId !== "string" ||
    !HOME_ID_PATTERN.test(row.homeId) ||
    typeof row.generation !== "number" ||
    !Number.isSafeInteger(row.generation) ||
    row.generation < 0 ||
    typeof row.secretDigest !== "string" ||
    !/^[0-9a-f]{64}$/.test(row.secretDigest)
  ) {
    throw new Error("relay fence registry contains an invalid owner")
  }
  return { homeId: row.homeId, generation: row.generation, secretDigest: row.secretDigest }
}

const assertCanonicalSchema = (database: Database): void => {
  const schema = database
    .query<SchemaRow, []>(`
      SELECT type, name, tbl_name AS tableName, sql
      FROM sqlite_schema
      WHERE tbl_name = 'home_fences'
      ORDER BY type, name
    `)
    .all()
  const expected: SchemaRow[] = [
    {
      type: "index",
      name: "sqlite_autoindex_home_fences_1",
      tableName: "home_fences",
      sql: null,
    },
    { type: "table", name: "home_fences", tableName: "home_fences", sql: HOME_FENCES_SCHEMA },
  ]
  if (JSON.stringify(schema) !== JSON.stringify(expected)) {
    throw new Error("relay fence registry has a noncanonical schema")
  }

  const integrityCheck = database
    .query<{ integrity_check: string }, []>("PRAGMA integrity_check('home_fences')")
    .all()
  if (integrityCheck.length !== 1 || integrityCheck[0]?.integrity_check !== "ok") {
    throw new Error("relay fence registry failed its integrity check")
  }
}

export const openSqliteHomeFenceStore = (path: string): SqliteHomeFenceStore => {
  if (!isAbsolute(path)) throw new Error("relay fence registry path must be absolute")
  assertPrivateDirectory(path)
  const created = createRegistryFile(path)
  const identity = assertPrivateRegistry(path)
  const database = new Database(path, { create: false, readwrite: true, strict: true })
  let open = true

  try {
    database.exec("PRAGMA busy_timeout = 5000")
    database.exec("PRAGMA journal_mode = DELETE")
    database.exec("PRAGMA synchronous = EXTRA")
    const afterOpen = assertPrivateRegistry(path)
    if (afterOpen.dev !== identity.dev || afterOpen.ino !== identity.ino) {
      throw new Error("relay fence registry changed while opening")
    }

    const version = database.query<{ user_version: number }, []>("PRAGMA user_version").get()?.user_version
    if (created) {
      if (version !== 0) throw new Error("new relay fence registry has an unexpected schema")
      database.transaction(() => {
        database.exec(HOME_FENCES_SCHEMA)
        database.exec(`PRAGMA user_version = ${SCHEMA_VERSION}`)
      }).exclusive()
    } else if (version !== SCHEMA_VERSION) {
      throw new Error("relay fence registry has an unsupported schema")
    }

    assertCanonicalSchema(database)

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
    const authenticateOrRegister = database.transaction((candidate: HomeFence): HomeFenceAuthentication => {
      const standing = find.get(candidate.homeId)
      if (standing === null) {
        if (candidate.generation !== 0) return { kind: "refused" }
        insert.run(candidate.homeId, candidate.generation, candidate.secretDigest)
        return { kind: "accepted", fence: { ...candidate } }
      }
      const fence = decodeFence(standing)
      if (
        fence.generation !== candidate.generation ||
        fence.secretDigest !== candidate.secretDigest
      ) {
        return { kind: "refused" }
      }
      return { kind: "accepted", fence }
    })
    const rotate = database.transaction((
      current: HomeFence,
      successor: HomeFence,
    ): HomeFenceAuthentication => {
      if (!isImmediateHomeFenceSuccessor(current, successor)) return { kind: "refused" }
      const standingRow = find.get(current.homeId)
      if (standingRow === null) return { kind: "refused" }
      const standing = decodeFence(standingRow)
      if (sameHomeFence(standing, successor)) return { kind: "accepted", fence: standing }
      if (!sameHomeFence(standing, current)) return { kind: "refused" }
      const changed = update.run(
        successor.generation,
        successor.secretDigest,
        current.homeId,
        current.generation,
        current.secretDigest,
      )
      if (changed.changes !== 1) throw new Error("relay fence changed during rotation")
      return { kind: "accepted", fence: { ...successor } }
    })

    return {
      authenticateOrRegister: async (candidate) => {
        if (!open) throw new Error("relay fence registry is closed")
        return authenticateOrRegister.immediate(candidate)
      },
      rotate: async (current, successor) => {
        if (!open) throw new Error("relay fence registry is closed")
        return rotate.immediate(current, successor)
      },
      close: () => {
        if (!open) return
        open = false
        find.finalize()
        insert.finalize()
        update.finalize()
        database.close()
      },
    }
  } catch (error) {
    open = false
    database.close()
    throw error
  }
}
