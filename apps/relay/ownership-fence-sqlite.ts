
import { Database } from "bun:sqlite"
import { closeSync, constants, lstatSync, openSync } from "node:fs"
import { dirname, isAbsolute } from "node:path"

import {
  isImmediateOwnershipFenceSuccessor,
  sameOwnershipFence,
  type OwnershipFence,
  type OwnershipFenceAuthentication,
  type OwnershipFenceRegistry,
} from "./ownership-fence"

export type SqliteSchemaRow = {
  type: string
  name: string
  tableName: string
  sql: string | null
}

type FenceStatements<Fence> = {
  find(candidate: Fence): Fence | undefined
  insert(candidate: Fence): void
  update(current: Fence, successor: Fence): number
  close(): void
}

export type SqliteOwnershipFenceOptions<Fence extends OwnershipFence> = {
  readonly path: string
  readonly schemaVersion: number
  readonly tableName: string
  readonly createSchema: string
  readonly expectedSchema: readonly SqliteSchemaRow[]
  readonly keyOf: (fence: Fence) => string
  readonly isValid: (value: unknown) => value is Fence
  readonly statements: (database: Database) => FenceStatements<Fence>
  readonly legacySchema?: {
    readonly version: number
    readonly expectedSchema: readonly SqliteSchemaRow[]
    readonly columns: readonly string[]
    readonly readAll: (database: Database) => readonly Fence[]
  }
}

export type SqliteOwnershipFenceRegistry<Fence extends OwnershipFence> =
  OwnershipFenceRegistry<Fence> & { close(): void }

const assertPrivateDirectory = (path: string): void => {
  const stat = lstatSync(dirname(path))
  if (!stat.isDirectory()) throw new Error("relay fence parent is not a directory")
  if (typeof process.getuid === "function" && stat.uid !== process.getuid()) {
    throw new Error("relay fence parent is not owned by this user")
  }
  if ((stat.mode & 0o022) !== 0) {
    throw new Error("relay fence parent is writable by another user")
  }
}

const assertPrivateRegistry = (path: string): { dev: number; ino: number } => {
  const stat = lstatSync(path)
  if (!stat.isFile() || stat.nlink !== 1) {
    throw new Error("relay fence registry is not a private regular file")
  }
  if (typeof process.getuid === "function" && stat.uid !== process.getuid()) {
    throw new Error("relay fence registry is not owned by this user")
  }
  if ((stat.mode & 0o077) !== 0) {
    throw new Error("relay fence registry is readable or writable by another user")
  }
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

const assertCanonicalSchema = <Fence extends OwnershipFence>(
  database: Database,
  options: SqliteOwnershipFenceOptions<Fence>,
): void => {
  if (!/^[a-z][a-z0-9_]*$/.test(options.tableName)) {
    throw new Error("relay fence registry has an invalid table name")
  }
  const schema = database
    .query<SqliteSchemaRow, [string]>(`
      SELECT type, name, tbl_name AS tableName, sql
      FROM sqlite_schema
      WHERE tbl_name = ?
      ORDER BY type, name
    `)
    .all(options.tableName)
  if (JSON.stringify(schema) !== JSON.stringify(options.expectedSchema)) {
    throw new Error("relay fence registry has a noncanonical schema")
  }

  const integrityCheck = database
    .query<{ integrity_check: string }, []>(
      `PRAGMA integrity_check('${options.tableName}')`,
    )
    .all()
  if (integrityCheck.length !== 1 || integrityCheck[0]?.integrity_check !== "ok") {
    throw new Error("relay fence registry failed its integrity check")
  }
}

export const openSqliteOwnershipFenceRegistry = <
  Fence extends OwnershipFence,
>(
  options: SqliteOwnershipFenceOptions<Fence>,
): SqliteOwnershipFenceRegistry<Fence> => {
  if (!isAbsolute(options.path)) {
    throw new Error("relay fence registry path must be absolute")
  }
  assertPrivateDirectory(options.path)
  const created = createRegistryFile(options.path)
  const identity = assertPrivateRegistry(options.path)
  const database = new Database(options.path, {
    create: false,
    readwrite: true,
    strict: true,
  })
  let open = true
  let statements: FenceStatements<Fence> | undefined

  try {
    database.exec("PRAGMA busy_timeout = 5000")
    database.exec("PRAGMA journal_mode = DELETE")
    database.exec("PRAGMA synchronous = EXTRA")
    const afterOpen = assertPrivateRegistry(options.path)
    if (afterOpen.dev !== identity.dev || afterOpen.ino !== identity.ino) {
      throw new Error("relay fence registry changed while opening")
    }

    const version = database
      .query<{ user_version: number }, []>("PRAGMA user_version")
      .get()?.user_version
    if (created) {
      if (version !== 0) {
        throw new Error("new relay fence registry has an unexpected schema")
      }
      database.transaction(() => {
        database.exec(options.createSchema)
        database.exec(`PRAGMA user_version = ${options.schemaVersion}`)
      }).exclusive()
    } else if (version !== options.schemaVersion) {
      const legacy = options.legacySchema
      if (legacy === undefined || version !== legacy.version) throw new Error("relay fence registry has an unsupported schema")
      const columns = legacy.columns
      if (columns.length === 0 || columns.some(column => !/^[a-z][a-z0-9_]*$/.test(column))) throw new Error("relay fence migration columns are invalid")
      database.transaction(() => {
        assertCanonicalSchema(database, { ...options, expectedSchema: legacy.expectedSchema })
        const before = legacy.readAll(database)
        if (before.some(row => !options.isValid(row))) throw new Error("relay fence registry contains an invalid owner")
        const staging = `${options.tableName}_v1_owner_copy`
        database.exec(`ALTER TABLE ${options.tableName} RENAME TO ${staging}`)
        database.exec(options.createSchema)
        database.exec(`INSERT INTO ${options.tableName} (${columns.join(", ")}) SELECT ${columns.join(", ")} FROM ${staging}`)
        const after = legacy.readAll(database)
        if (JSON.stringify(before) !== JSON.stringify(after)) throw new Error("relay fence migration did not preserve every owner")
        database.exec(`DROP TABLE ${staging}`)
        database.exec(`PRAGMA user_version = ${options.schemaVersion}`)
        assertCanonicalSchema(database, options)
      }).exclusive()
    }

    assertCanonicalSchema(database, options)
    statements = options.statements(database)

    const standing = (candidate: Fence): Fence | undefined => {
      const found = statements?.find(candidate)
      if (found !== undefined && !options.isValid(found)) {
        throw new Error("relay fence registry contains an invalid owner")
      }
      if (
        found !== undefined &&
        options.keyOf(found) !== options.keyOf(candidate)
      ) {
        throw new Error("relay fence registry returned the wrong owner")
      }
      return found
    }
    const authenticateOrRegister = database.transaction(
      (candidate: Fence): OwnershipFenceAuthentication<Fence> => {
        if (!options.isValid(candidate)) return { kind: "refused" }
        const found = standing(candidate)
        if (found === undefined) {
          if (candidate.generation !== 0) return { kind: "refused" }
          statements!.insert(candidate)
          return { kind: "accepted", fence: { ...candidate } }
        }
        return sameOwnershipFence(found, candidate, options.keyOf)
          ? { kind: "accepted", fence: found }
          : { kind: "refused" }
      },
    )
    const enroll = database.transaction(
      (candidate: Fence): OwnershipFenceAuthentication<Fence> => {
        if (!options.isValid(candidate) || candidate.generation !== 0) {
          return { kind: "refused" }
        }
        const found = standing(candidate)
        if (found === undefined) {
          statements!.insert(candidate)
          return { kind: "accepted", fence: { ...candidate } }
        }
        return sameOwnershipFence(found, candidate, options.keyOf)
          ? { kind: "accepted", fence: found }
          : { kind: "refused" }
      },
    )
    const authenticateExisting = (
      candidate: Fence,
    ): OwnershipFenceAuthentication<Fence> => {
      if (!options.isValid(candidate)) return { kind: "refused" }
      const found = standing(candidate)
      return found !== undefined &&
        sameOwnershipFence(found, candidate, options.keyOf)
        ? { kind: "accepted", fence: found }
        : { kind: "refused" }
    }
    const rotate = database.transaction((
      current: Fence,
      successor: Fence,
    ): OwnershipFenceAuthentication<Fence> => {
      if (
        !options.isValid(current) ||
        !options.isValid(successor) ||
        !isImmediateOwnershipFenceSuccessor(
          current,
          successor,
          options.keyOf,
        )
      ) {
        return { kind: "refused" }
      }
      const found = standing(current)
      if (found === undefined) return { kind: "refused" }
      if (sameOwnershipFence(found, successor, options.keyOf)) {
        return { kind: "accepted", fence: found }
      }
      if (!sameOwnershipFence(found, current, options.keyOf)) {
        return { kind: "refused" }
      }
      if (statements!.update(current, successor) !== 1) {
        throw new Error("relay fence changed during rotation")
      }
      return { kind: "accepted", fence: { ...successor } }
    })

    const ensureOpen = () => {
      if (!open) throw new Error("relay fence registry is closed")
    }
    return {
      lookup: async candidate => { ensureOpen(); return options.isValid(candidate) ? standing(candidate) : undefined },
      authenticateOrRegister: async (candidate) => {
        ensureOpen()
        return authenticateOrRegister.immediate(candidate)
      },
      enroll: async (candidate) => {
        ensureOpen()
        return enroll.immediate(candidate)
      },
      authenticateExisting: async (candidate) => {
        ensureOpen()
        return authenticateExisting(candidate)
      },
      rotate: async (current, successor) => {
        ensureOpen()
        return rotate.immediate(current, successor)
      },
      close: () => {
        if (!open) return
        open = false
        statements?.close()
        database.close()
      },
    }
  } catch (error) {
    open = false
    statements?.close()
    database.close()
    throw error
  }
}
