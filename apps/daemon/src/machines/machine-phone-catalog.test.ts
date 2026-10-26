import { expect, test } from "bun:test"
import { rm } from "node:fs/promises"
import { join } from "node:path"

import { machinePhoneCatalog } from "./machine-phone-catalog"
import { openMachineEndpointLedger, type MachineEndpointIntent } from "./machine-endpoint-ledger"
import { temporaryDirectories } from "../test-support/temporary-directories"

const temporary = temporaryDirectories()

const installationId = "a".repeat(26)
const awaiting = (machineId: string): MachineEndpointIntent => ({
  machineId, installationId, route: { kind: "awaiting" },
})
const recorded = (machineId: string, machineRouteId: string, fingerprint?: string): MachineEndpointIntent => ({
  machineId, installationId,
  route: fingerprint === undefined
    ? { kind: "recorded", machineRouteId }
    : { kind: "recorded", machineRouteId, fingerprint },
})

test("a machine line names only its route and omits an awaiting entry", async () => {
  const devbox = recorded("brian@devbox", "b".repeat(26), "e".repeat(32))
  const offline = awaiting("brian@offline")
  const seen: string[] = []
  const catalog = await machinePhoneCatalog({
    installationId, relayUrl: "wss://relay.test/hosts", intents: [devbox, offline],
    bindingFor: async (entry) => { seen.push(entry.machineId); return undefined },
  })
  expect(seen).toEqual(["brian@devbox"])
  expect(catalog).toEqual([{ machineId: "brian@devbox", routeId: "b".repeat(26),
    fingerprint: "e".repeat(32), line: `wss://relay.test/r/${"b".repeat(26)}/pipe` }])
  expect(catalog[0]?.line).not.toContain(installationId)
})

test("a seal binding for another route is never advertised", async () => {
  const devbox = recorded("brian@devbox", "b".repeat(26), "e".repeat(32))
  expect(await machinePhoneCatalog({
    installationId, relayUrl: "wss://relay.test/hosts", intents: [devbox],
    bindingFor: async () => ({ version: 1, machineId: devbox.machineId, installationId, machineRouteId: "c".repeat(26), fingerprint: "e".repeat(32), daemonInstanceId: "d-1" }),
  })).toEqual([])
})

test("a live binding cannot authorize an unpinned route or replace a saved pin", async () => {
  const unpinned = recorded("brian@new", "b".repeat(26))
  const changed = recorded("brian@changed", "c".repeat(26), "e".repeat(32))
  expect(await machinePhoneCatalog({ installationId, relayUrl: "wss://relay.test/hosts", intents: [unpinned, changed],
    bindingFor: async entry => ({ version: 1, machineId: entry.machineId, installationId,
      machineRouteId: "b".repeat(26), fingerprint: "f".repeat(32), daemonInstanceId: "d-2" }),
  })).toEqual([])
})

test("a recorded machine keeps its previously verified pin while temporarily offline", async () => {
  const devbox = recorded("brian@devbox", "b".repeat(26), "e".repeat(32))
  const catalog = await machinePhoneCatalog({ installationId, relayUrl: "wss://relay.test/hosts", intents: [devbox], bindingFor: async () => undefined })
  expect(catalog).toEqual([{ machineId: devbox.machineId, routeId: "b".repeat(26),
    fingerprint: "e".repeat(32), line: `wss://relay.test/r/${"b".repeat(26)}/pipe` }])
})

test("a pending activation is omitted even with a saved pin or a currently readable binding", async () => {
  const pending: MachineEndpointIntent = { machineId: "brian@pending", installationId,
    route: { kind: "recorded", machineRouteId: "b".repeat(26), fingerprint: "e".repeat(32), phoneActivationPending: true } }
  let reads = 0
  expect(await machinePhoneCatalog({ installationId, relayUrl: "wss://relay.test/hosts", intents: [pending],
    bindingFor: async () => { reads++; return { version: 1, machineId: pending.machineId, installationId,
      machineRouteId: "b".repeat(26), fingerprint: "e".repeat(32), daemonInstanceId: "d-2" } },
  })).toEqual([])
  expect(reads).toBe(0)
})

test("a re-enrolled machine's catalog line names only its new route", async () => {
  const stateDirectory = await temporary.create("tend-machine-catalog-")
  const machineId = "brian@devbox"
  const routeA = "b".repeat(26)
  const routeB = "c".repeat(26)
  try {
    const ledger = await openMachineEndpointLedger({ stateDirectory, installationId })
    await ledger.ensure(machineId)
    await ledger.recordRoute(machineId, routeA)
    await ledger.confirmBinding({ version: 1, machineId, installationId, machineRouteId: routeA,
      fingerprint: "e".repeat(32), daemonInstanceId: "d-1" })
    const pinned = await machinePhoneCatalog({ installationId, relayUrl: "wss://relay.test/hosts",
      intents: ledger.entries(), bindingFor: async () => undefined })
    expect(pinned.map(line => line.line)).toEqual([`wss://relay.test/r/${routeA}/pipe`])
    await ledger.recordRoute(machineId, routeB)
    expect(await machinePhoneCatalog({ installationId, relayUrl: "wss://relay.test/hosts",
      intents: ledger.entries(), bindingFor: async () => undefined })).toEqual([])
    await ledger.confirmBinding({ version: 1, machineId, installationId, machineRouteId: routeB,
      fingerprint: "f".repeat(32), daemonInstanceId: "d-2" })
    expect(await machinePhoneCatalog({ installationId, relayUrl: "wss://relay.test/hosts",
      intents: ledger.entries(), bindingFor: async () => undefined })).toEqual([
      { machineId, routeId: routeB, fingerprint: "f".repeat(32), line: `wss://relay.test/r/${routeB}/pipe` },
    ])
  } finally {
    await rm(stateDirectory, { recursive: true, force: true })
  }
})

test("a conflicting live binding cannot fall back to a saved pin", async () => {
  const devbox = recorded("brian@devbox", "b".repeat(26), "e".repeat(32))
  expect(await machinePhoneCatalog({
    installationId, relayUrl: "wss://relay.test/hosts", intents: [devbox],
    bindingFor: async () => ({ version: 1, machineId: devbox.machineId, installationId, machineRouteId: "c".repeat(26), fingerprint: "f".repeat(32), daemonInstanceId: "d-2" }),
  })).toEqual([])
})
