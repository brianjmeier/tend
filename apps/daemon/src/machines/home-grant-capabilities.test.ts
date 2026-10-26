import { readFile, rm } from "node:fs/promises"
import { join } from "node:path"
import { afterEach, beforeEach, expect, test } from "bun:test"

import { createDaemonRuntime } from "../runtime/daemon-runtime"
import { createHomeGrantCapabilities } from "./home-grant-capabilities"
import { machineGrantDigest, type MachineGrantProjection } from "./machine-device-grants"
import { temporaryDirectories } from "../test-support/temporary-directories"

const temporary = temporaryDirectories()

let runtime: ReturnType<typeof createDaemonRuntime>
let directory: string
beforeEach(async () => { runtime = createDaemonRuntime(); directory = await temporary.create("tend-home-grant-") })
afterEach(async () => { await runtime.dispose(); await rm(directory, { recursive: true, force: true }) })

test("the home mints one private per-machine capability, persists it before answering, and reuses it after restart", async () => {
  const first = await createHomeGrantCapabilities({ scope: runtime.scope("services"), stateDirectory: directory, installationId: "a".repeat(26) })
  const token = await first.getOrCreate("brian@dev.internal")
  expect(token).toMatch(/^[0-9a-f]{64}$/)
  expect(await first.getOrCreate("brian@dev.internal")).toBe(token)
  expect(JSON.parse(await readFile(join(directory, "home-machine-grant-capabilities-v1.json"), "utf8"))).toMatchObject({
    version: 1, installationId: "a".repeat(26), machines: [{ machineId: "brian@dev.internal", token }],
  })
  const reopened = await createHomeGrantCapabilities({ scope: runtime.scope("services"), stateDirectory: directory, installationId: "a".repeat(26) })
  expect(await reopened.getOrCreate("brian@dev.internal")).toBe(token)
  await expect(createHomeGrantCapabilities({ scope: runtime.scope("services"), stateDirectory: directory, installationId: "c".repeat(26) })).rejects.toThrow(/installation/)
})

test("concurrent requests for one machine share the durable token and never mint a second authority", async () => {
  const store = await createHomeGrantCapabilities({ scope: runtime.scope("services"), stateDirectory: directory, installationId: "a".repeat(26) })
  const [first, second] = await Promise.all([store.getOrCreate("brian@dev.internal"), store.getOrCreate("brian@dev.internal")])
  expect(first).toBe(second)
  expect((JSON.parse(await readFile(join(directory, "home-machine-grant-capabilities-v1.json"), "utf8")) as { machines: unknown[] }).machines).toHaveLength(1)
})

test("mixed-case machine IDs persist in decoder order and survive reload", async () => {
  const store = await createHomeGrantCapabilities({ scope: runtime.scope("services"), stateDirectory: directory, installationId: "a".repeat(26) })
  const lower = await store.getOrCreate("a@dev.internal")
  const upper = await store.getOrCreate("Z@dev.internal")
  const saved = JSON.parse(await readFile(join(directory, "home-machine-grant-capabilities-v1.json"), "utf8")) as { machines: { machineId: string }[] }
  expect(saved.machines.map(machine => machine.machineId)).toEqual(["Z@dev.internal", "a@dev.internal"])
  const reopened = await createHomeGrantCapabilities({ scope: runtime.scope("services"), stateDirectory: directory, installationId: "a".repeat(26) })
  expect(await reopened.getOrCreate("Z@dev.internal")).toBe(upper)
  expect(await reopened.getOrCreate("a@dev.internal")).toBe(lower)
})

test("an enrolled machine stays pending until an exact durable revision and digest ACK, across restart", async () => {
  const installationId = "a".repeat(26), machineId = "brian@dev.internal"
  const store = await createHomeGrantCapabilities({ scope: runtime.scope("services"), stateDirectory: directory, installationId })
  await store.getOrCreate(machineId)
  const projection: MachineGrantProjection = { version: 1, installationId, machineId, revision: 3, grants: [] }
  expect(store.pendingFor(projection)).toBe(true)
  expect(await store.acknowledge(projection, { version: 1, revision: 2, digest: machineGrantDigest({ ...projection, revision: 2 }) })).toBe(false)
  expect(await store.acknowledge(projection, { version: 1, revision: 3, digest: "0".repeat(64) })).toBe(false)
  expect(store.pendingFor(projection)).toBe(true)
  expect(await store.acknowledge(projection, { version: 1, revision: 3, digest: machineGrantDigest(projection) })).toBe(true)
  expect(store.pendingFor(projection)).toBe(false)
  const reopened = await createHomeGrantCapabilities({ scope: runtime.scope("services"), stateDirectory: directory, installationId })
  expect(reopened.pendingFor(projection)).toBe(false)
  expect(reopened.pendingFor({ ...projection, revision: 4 })).toBe(true)
  expect(reopened.machineIds()).toEqual([machineId])
})

test("an uncertain home ACK-ledger write never clears pending after restart", async () => {
  const installationId = "a".repeat(26), machineId = "brian@dev.internal"
  const seeded = await createHomeGrantCapabilities({ scope: runtime.scope("services"), stateDirectory: directory, installationId })
  await seeded.getOrCreate(machineId)
  const projection: MachineGrantProjection = { version: 1, installationId, machineId, revision: 4, grants: [] }
  const uncertain = await createHomeGrantCapabilities({ scope: runtime.scope("services"), stateDirectory: directory, installationId,
    save: async () => { throw new Error("ACK save uncertain") },
  })
  await expect(uncertain.acknowledge(projection, { version: 1, revision: 4, digest: machineGrantDigest(projection) })).rejects.toThrow("ACK save uncertain")
  expect(uncertain.pendingFor(projection)).toBe(true)
  const restarted = await createHomeGrantCapabilities({ scope: runtime.scope("services"), stateDirectory: directory, installationId })
  expect(restarted.pendingFor(projection)).toBe(true)
})
