
import type { Database } from "bun:sqlite"

import {
  isValidMachineFence,
  machineFenceKey,
  type MachineFence,
  type MachineFenceRegistry,
} from "./machine-fence"
import {
  openSqliteOwnershipFenceRegistry,
  type SqliteSchemaRow,
} from "./ownership-fence-sqlite"

const SCHEMA_VERSION = 2
const LEGACY_MACHINE_FENCES_SCHEMA = `CREATE TABLE machine_fences (
  installation_id TEXT NOT NULL
    CHECK(length(installation_id) = 26 AND installation_id NOT GLOB '*[^a-z2-7]*'),
  machine_route_id TEXT NOT NULL
    CHECK(length(machine_route_id) = 26 AND machine_route_id NOT GLOB '*[^a-z2-7]*'),
  generation INTEGER NOT NULL CHECK(generation >= 0),
  secret_digest TEXT NOT NULL
    CHECK(length(secret_digest) = 64 AND secret_digest NOT GLOB '*[^0-9a-f]*'),
  PRIMARY KEY (installation_id, machine_route_id)
) STRICT`

const MACHINE_FENCES_SCHEMA = LEGACY_MACHINE_FENCES_SCHEMA.replace(
  "CHECK(length(installation_id) = 26 AND installation_id NOT GLOB '*[^a-z2-7]*')",
  "CHECK((length(installation_id) = 26 AND installation_id NOT GLOB '*[^a-z2-7]*') OR (length(installation_id) = 55 AND substr(installation_id, 1, 3) = 'h2-' AND substr(installation_id, 4) NOT GLOB '*[^a-z2-7]*' AND substr(installation_id, 55, 1) IN ('a', 'q')))",
)

type FenceRow = {
  installationId: string
  machineRouteId: string
  generation: number
  secretDigest: string
}

export type SqliteMachineFenceRegistry = MachineFenceRegistry & {
  close(): void
}

const expectedSchema: readonly SqliteSchemaRow[] = [
  {
    type: "index",
    name: "sqlite_autoindex_machine_fences_1",
    tableName: "machine_fences",
    sql: null,
  },
  {
    type: "table",
    name: "machine_fences",
    tableName: "machine_fences",
    sql: MACHINE_FENCES_SCHEMA,
  },
]

const statements = (database: Database) => {
  const find = database.query<FenceRow, [string, string]>(`
    SELECT
      installation_id AS installationId,
      machine_route_id AS machineRouteId,
      generation,
      secret_digest AS secretDigest
    FROM machine_fences
    WHERE installation_id = ? AND machine_route_id = ?
  `)
  const insert = database.query<void, [string, string, number, string]>(`
    INSERT INTO machine_fences (
      installation_id,
      machine_route_id,
      generation,
      secret_digest
    ) VALUES (?, ?, ?, ?)
  `)
  const update = database.query<
    void,
    [number, string, string, string, number, string]
  >(`
    UPDATE machine_fences
    SET generation = ?, secret_digest = ?
    WHERE installation_id = ?
      AND machine_route_id = ?
      AND generation = ?
      AND secret_digest = ?
  `)
  return {
    find: (candidate: MachineFence): MachineFence | undefined => {
      const row = find.get(
        candidate.installationId,
        candidate.machineRouteId,
      )
      return row === null ? undefined : { ...row }
    },
    insert: (candidate: MachineFence) => {
      insert.run(
        candidate.installationId,
        candidate.machineRouteId,
        candidate.generation,
        candidate.secretDigest,
      )
    },
    update: (current: MachineFence, successor: MachineFence) => update.run(
      successor.generation,
      successor.secretDigest,
      current.installationId,
      current.machineRouteId,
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

export const openSqliteMachineFenceRegistry = (
  path: string,
): SqliteMachineFenceRegistry => {
  const registry = openSqliteOwnershipFenceRegistry<MachineFence>({
    path,
    schemaVersion: SCHEMA_VERSION,
    tableName: "machine_fences",
    createSchema: MACHINE_FENCES_SCHEMA,
    expectedSchema,
    legacySchema: {
      version: 1,
      expectedSchema: expectedSchema.map(row => row.sql === null ? row : { ...row, sql: LEGACY_MACHINE_FENCES_SCHEMA }),
      columns: ['installation_id', 'machine_route_id', 'generation', 'secret_digest'],
      readAll: database => database.query<FenceRow, []>('SELECT installation_id AS installationId, machine_route_id AS machineRouteId, generation, secret_digest AS secretDigest FROM machine_fences ORDER BY installation_id, machine_route_id').all(),
    },
    keyOf: machineFenceKey,
    isValid: isValidMachineFence,
    statements,
  })
  return {
    enroll: registry.enroll,
    authenticateExisting: registry.authenticateExisting,
    rotate: registry.rotate,
    close: registry.close,
  }
}
