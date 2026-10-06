import { afterEach, expect, test } from "bun:test"
import { Database } from "bun:sqlite"
import { chmod, mkdtemp, rm } from "node:fs/promises"
import { join } from "node:path"
import { tmpdir } from "node:os"
import { openSqliteHomeFenceStore } from "./home-fence-sqlite"
import { openSqliteMachineFenceRegistry } from "./machine-fence-sqlite"
import { createRelayCore } from "./relay-core"
import { homeIdFromSecret } from "../../packages/protocol/src/home-id"
import { sha256Hex } from "../../packages/protocol/src/frames"
const roots: string[] = []
afterEach(async () => { for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true }) })
const homeSchema = `CREATE TABLE home_fences (
  home_id TEXT PRIMARY KEY
    CHECK(length(home_id) = 26 AND home_id NOT GLOB '*[^a-z2-7]*'),
  generation INTEGER NOT NULL CHECK(generation >= 0),
  secret_digest TEXT NOT NULL
    CHECK(length(secret_digest) = 64 AND secret_digest NOT GLOB '*[^0-9a-f]*')
) STRICT`
const machineSchema = `CREATE TABLE machine_fences (
  installation_id TEXT NOT NULL
    CHECK(length(installation_id) = 26 AND installation_id NOT GLOB '*[^a-z2-7]*'),
  machine_route_id TEXT NOT NULL
    CHECK(length(machine_route_id) = 26 AND machine_route_id NOT GLOB '*[^a-z2-7]*'),
  generation INTEGER NOT NULL CHECK(generation >= 0),
  secret_digest TEXT NOT NULL
    CHECK(length(secret_digest) = 64 AND secret_digest NOT GLOB '*[^0-9a-f]*'),
  PRIMARY KEY (installation_id, machine_route_id)
) STRICT`
const files = async () => { const root = await mkdtemp(join(tmpdir(), "tend-owned-id-sqlite-")); roots.push(root); return { root, home: join(root, "homes.db"), machine: join(root, "machines.db") } }
const createV1 = async (path: string, schema: string) => { const db = new Database(path); db.exec(schema); db.exec("PRAGMA user_version = 1"); db.exec("CREATE TABLE migration_receipts (id TEXT PRIMARY KEY, body TEXT NOT NULL) STRICT"); db.query("INSERT INTO migration_receipts VALUES (?, ?)").run("existing-operation", '{"exact":"legacy receipt","generation":1}'); await chmod(path, 0o600); return db }

test("real v1 SQLite owners, rotated generations and unrelated receipts survive two new h2 home proofs", async () => {
  const path = await files(), a = "a".repeat(26), b = "b".repeat(26)
  const hd = await createV1(path.home, homeSchema), md = await createV1(path.machine, machineSchema)
  hd.query("INSERT INTO home_fences VALUES (?, ?, ?)").run(a, 0, "a".repeat(64)); hd.query("INSERT INTO home_fences VALUES (?, ?, ?)").run(b, 1, "b".repeat(64))
  md.query("INSERT INTO machine_fences VALUES (?, ?, ?, ?)").run(a, a, 1, "c".repeat(64)); md.query("INSERT INTO machine_fences VALUES (?, ?, ?, ?)").run(b, b, 0, "d".repeat(64))
  const beforeH = hd.query("SELECT * FROM home_fences ORDER BY home_id").all(), beforeM = md.query("SELECT * FROM machine_fences ORDER BY installation_id").all(); hd.close(); md.close()
  const homes = openSqliteHomeFenceStore(path.home), machines = openSqliteMachineFenceRegistry(path.machine)
  const core = createRelayCore({ homeFences: homes, machineFences: machines, machineEnrollment: machines })
  try {
    for (const secret of ["11".repeat(32), "22".repeat(32)]) {
      const id = await homeIdFromSecret(secret), socket = { send() {}, close() {} }, session = core.homeOpened(socket)
      await session.control(JSON.stringify({ t: "auth", hostId: id, secret }))
      expect(session.home?.id).toBe(id)
      expect(await homes.lookup(id)).toEqual({ homeId: id, generation: 0, secretDigest: await sha256Hex(secret) })
      expect(await machines.enroll({ installationId: id, machineRouteId: a, generation: 0, secretDigest: "e".repeat(64) })).toMatchObject({ kind: "accepted" })
    }
  } finally { core.stop(); homes.close(); machines.close() }
  for (const [file, table, before] of [[path.home, "home_fences", beforeH], [path.machine, "machine_fences", beforeM]] as const) {
    const db = new Database(file, { readonly: true })
    try {
      expect(db.query("PRAGMA user_version").get()).toEqual({ user_version: 2 })
      const rows = db.query(`SELECT * FROM ${table}`).all(); for (const row of before) expect(rows).toContainEqual(row)
      expect(db.query("SELECT * FROM migration_receipts").all()).toEqual([{ id: "existing-operation", body: '{"exact":"legacy receipt","generation":1}' }])
    } finally { db.close() }
  }
})

test("unknown schemas and corrupt legacy owners refuse before any authority rewrite", async () => {
  for (const corruption of ["schema", "generation"] as const) {
    const path = await files(), db = await createV1(path.home, homeSchema)
    db.query("INSERT INTO home_fences VALUES (?, ?, ?)").run("a".repeat(26), corruption === "generation" ? Number.MAX_SAFE_INTEGER + 1 : 0, "a".repeat(64))
    if (corruption === "schema") db.exec("CREATE TRIGGER unknown_owner_mutator AFTER INSERT ON home_fences BEGIN UPDATE home_fences SET generation = generation + 1; END")
    const rows = db.query("SELECT * FROM home_fences").all(); db.close()
    expect(() => openSqliteHomeFenceStore(path.home)).toThrow(/schema|invalid owner/i)
    const saved = new Database(path.home, { readonly: true }); try { expect(saved.query("PRAGMA user_version").get()).toEqual({ user_version: 1 }); expect(saved.query("SELECT * FROM home_fences").all()).toEqual(rows); expect(saved.query("SELECT * FROM migration_receipts").all()).toHaveLength(1) } finally { saved.close() }
  }
})

import { openSqliteOwnershipFenceRegistry } from "./ownership-fence-sqlite"
import { isValidHomeFence, type HomeFence } from "./home-fence"

test("real SQLite failure after table copy rolls back schema, owner rows and receipt rows atomically", async () => {
  const path = await files(), db = await createV1(path.home, homeSchema)
  db.query("INSERT INTO home_fences VALUES (?, ?, ?)").run("a".repeat(26), 1, "a".repeat(64))
  db.query("INSERT INTO home_fences VALUES (?, ?, ?)").run("b".repeat(26), 0, "b".repeat(64))
  const rows = db.query("SELECT * FROM home_fences ORDER BY home_id").all(), schema = db.query("SELECT type,name,tbl_name,sql FROM sqlite_schema ORDER BY name").all(); db.close()
  const modern = homeSchema.replace("CHECK(length(home_id) = 26 AND home_id NOT GLOB '*[^a-z2-7]*')", "CHECK((length(home_id) = 26 AND home_id NOT GLOB '*[^a-z2-7]*') OR (length(home_id) = 55 AND substr(home_id, 1, 3) = 'h2-' AND substr(home_id, 4) NOT GLOB '*[^a-z2-7]*' AND substr(home_id, 55, 1) IN ('a', 'q')))")
  const expected = (sql: string) => [{ type: "index", name: "sqlite_autoindex_home_fences_1", tableName: "home_fences", sql: null }, { type: "table", name: "home_fences", tableName: "home_fences", sql }]
  let reads = 0, copied = false
  expect(() => openSqliteOwnershipFenceRegistry<HomeFence>({ path: path.home, schemaVersion: 2, tableName: "home_fences", createSchema: modern, expectedSchema: expected(modern), keyOf: value => value.homeId, isValid: isValidHomeFence,
    legacySchema: { version: 1, expectedSchema: expected(homeSchema), columns: ["home_id", "generation", "secret_digest"], readAll: current => {
      const values = current.query<HomeFence, []>("SELECT home_id AS homeId,generation,secret_digest AS secretDigest FROM home_fences ORDER BY home_id").all()
      if (++reads === 2) { expect(current.query("SELECT * FROM home_fences ORDER BY home_id").all()).toEqual(rows); copied = true; throw new Error("injected failure after actual owner copy") }
      return values
    } }, statements: () => { throw new Error("migration must fail before statements") },
  })).toThrow("injected failure after actual owner copy")
  expect(copied).toBe(true)
  const saved = new Database(path.home, { readonly: true })
  try {
    expect(saved.query("PRAGMA user_version").get()).toEqual({ user_version: 1 })
    expect(saved.query("SELECT * FROM home_fences ORDER BY home_id").all()).toEqual(rows)
    expect(saved.query("SELECT type,name,tbl_name,sql FROM sqlite_schema ORDER BY name").all()).toEqual(schema)
    expect(saved.query("SELECT * FROM migration_receipts").all()).toEqual([{ id: "existing-operation", body: '{"exact":"legacy receipt","generation":1}' }])
  } finally { saved.close() }
})
