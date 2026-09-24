import { expect, test } from "bun:test"

import { machinePhoneCatalog } from "./machine-phone-catalog"
import type { MachineEndpointIntent } from "./machine-endpoint-ledger"

const installationId = "a".repeat(26)
const intent = (machineId: string, route: string, enrolled = true): MachineEndpointIntent => ({
  machineId, installationId, machineRouteId: route, generation: 0, secret: "f".repeat(64), enrolled,
})

test("home publishes only enrolled machine routes with their verified live seal", async () => {
  const devbox = intent("brian@devbox", "b".repeat(26))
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
  expect(seen).toEqual(["brian@devbox", "brian@offline"])
  expect(catalog).toEqual([{ machineId: "brian@devbox", routeId: "b".repeat(26), fingerprint: "e".repeat(32), line: `wss://relay.example/i/${installationId}/m/${"b".repeat(26)}/pipe` }])
  expect(JSON.stringify(catalog)).not.toContain(devbox.secret)
})

test("a seal binding for another route is never advertised", async () => {
  const devbox = intent("brian@devbox", "b".repeat(26))
  expect(await machinePhoneCatalog({
    installationId, relayUrl: "wss://relay.example/hosts", intents: [devbox],
    bindingFor: async () => ({ version: 1, machineId: devbox.machineId, installationId, machineRouteId: "c".repeat(26), fingerprint: "e".repeat(32), daemonInstanceId: "d-1" }),
  })).toEqual([])
})
