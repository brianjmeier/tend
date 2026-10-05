import { expect, test } from "bun:test"

import { machinePhoneCatalog } from "./machine-phone-catalog"
import type { MachineEndpointIntent } from "./machine-endpoint-ledger"

const installationId = "a".repeat(26)
const intent = (machineId: string, route: string, enrolled = true): MachineEndpointIntent => ({
  machineId, installationId, machineRouteId: route, generation: 0, secret: "f".repeat(64), enrolled,
})

test("home publishes only enrolled machine routes with their verified live seal", async () => {
  const devbox = { ...intent("brian@devbox", "b".repeat(26)), fingerprint: "e".repeat(32) }
  const offline = intent("brian@offline", "c".repeat(26))
  const pending = intent("brian@pending", "d".repeat(26), false)
  const seen: string[] = []
  const catalog = await machinePhoneCatalog({
    installationId, relayUrl: "wss://relay.example/hosts", intents: [devbox, offline, pending],
    bindingFor: async (entry) => {
      seen.push(entry.machineId)
      return entry === devbox ? { version: 1, machineId: devbox.machineId, installationId, machineRouteId: devbox.machineRouteId, fingerprint: "e".repeat(32), daemonInstanceId: "d-1" } : undefined
    },
  })
  expect(seen).toEqual(["brian@devbox"])
  expect(catalog).toEqual([{ machineId: "brian@devbox", routeId: "b".repeat(26), fingerprint: "e".repeat(32), line: `wss://relay.example/i/${installationId}/m/${"b".repeat(26)}/pipe` }])
  expect(JSON.stringify(catalog)).not.toContain(devbox.secret)
})

test("a seal binding for another route is never advertised", async () => {
  const devbox = { ...intent("brian@devbox", "b".repeat(26)), fingerprint: "e".repeat(32) }
  expect(await machinePhoneCatalog({
    installationId, relayUrl: "wss://relay.example/hosts", intents: [devbox],
    bindingFor: async () => ({ version: 1, machineId: devbox.machineId, installationId, machineRouteId: "c".repeat(26), fingerprint: "e".repeat(32), daemonInstanceId: "d-1" }),
  })).toEqual([])
})

test("a live binding cannot authorize an unpinned route or replace a saved pin", async () => {
  const unpinned = intent("brian@new", "b".repeat(26))
  const changed = { ...intent("brian@changed", "c".repeat(26)), fingerprint: "e".repeat(32) }
  expect(await machinePhoneCatalog({ installationId, relayUrl: "wss://relay.example/hosts", intents: [unpinned, changed],
    bindingFor: async entry => ({ version: 1, machineId: entry.machineId, installationId,
      machineRouteId: entry.machineRouteId, fingerprint: "f".repeat(32), daemonInstanceId: "d-2" }),
  })).toEqual([])
})

test("an enrolled machine keeps its previously verified pin while temporarily offline", async () => {
  const devbox = { ...intent("brian@devbox", "b".repeat(26)), fingerprint: "e".repeat(32) }
  const catalog = await machinePhoneCatalog({ installationId, relayUrl: "wss://relay.example/hosts", intents: [devbox], bindingFor: async () => undefined })
  expect(catalog).toEqual([{ machineId: devbox.machineId, routeId: devbox.machineRouteId, fingerprint: devbox.fingerprint, line: `wss://relay.example/i/${installationId}/m/${devbox.machineRouteId}/pipe` }])
})

test("a pending activation is omitted even with a saved pin or a currently readable binding", async () => {
  const pending = { ...intent("brian@pending", "b".repeat(26)), fingerprint: "e".repeat(32),
    phoneActivationPending: true as const }
  let reads = 0
  expect(await machinePhoneCatalog({ installationId, relayUrl: "wss://relay.example/hosts", intents: [pending],
    bindingFor: async () => { reads++; return { version: 1, machineId: pending.machineId, installationId,
      machineRouteId: pending.machineRouteId, fingerprint: pending.fingerprint, daemonInstanceId: "d-2" } },
  })).toEqual([])
  expect(reads).toBe(0)
})

test("a conflicting live binding cannot fall back to a saved pin", async () => {
  const devbox = { ...intent("brian@devbox", "b".repeat(26)), fingerprint: "e".repeat(32) }
  expect(await machinePhoneCatalog({
    installationId, relayUrl: "wss://relay.example/hosts", intents: [devbox],
    bindingFor: async () => ({ version: 1, machineId: devbox.machineId, installationId, machineRouteId: "c".repeat(26), fingerprint: "f".repeat(32), daemonInstanceId: "d-2" }),
  })).toEqual([])
})
