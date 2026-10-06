import { expect, test } from "bun:test"
import cases from "../../../packages/protocol/src/home-id-cases.json"
import { isHomeId, isLegacyHomeId, isMachineRouteId } from "../../../packages/protocol/src/home-id"
import { isHomeRoutingId } from "../bootstrap/pair-url.js"

test("protocol and raw launcher validators agree on the shared canonical routing corpus", () => {
  for (const row of cases) {
    expect(isHomeId(row.value)).toBe(row.home)
    expect(isHomeRoutingId(row.value)).toBe(row.home)
    expect(isMachineRouteId(row.value)).toBe(row.machine)
    expect(isLegacyHomeId(row.value)).toBe(row.legacy)
  }
})

import { parseIncomingMachineAddress, parseTendAddress } from "../bootstrap/pair-url.js"
import { createDestinationStore, pageDestination } from "../bootstrap/connection-model.js"
import { Window } from "happy-dom"

test("new HOME addresses preserve one installation catalog while machine routes remain26", async () => {
  const id = "h2-" + "a".repeat(52), other = "h2-" + "b".repeat(51) + "q", machine = "c".repeat(26), relay = "https://relay.example"
  const home = { kind: "sealed", lines: [`wss://relay.example/h/${id}/pipe`], fingerprint: "a".repeat(32) }
  const peer = { kind: "sealed", lines: [`wss://relay.example/i/${id}/m/${machine}/pipe`], fingerprint: "b".repeat(32) }
  const page = pageDestination(parseTendAddress(`${relay}/i/${id}/m/${machine}/`)); expect(page.installationId).toBe(id)
  expect(parseIncomingMachineAddress(`${relay}/i/${id}/m/${machine}/#key=${"a".repeat(32)}`, relay)).not.toBeNull()
  expect(parseIncomingMachineAddress(`${relay}/i/${id}/m/${id}/#key=${"a".repeat(32)}`, relay)).toBeNull()
  const window = new Window()
  try {
    const store = createDestinationStore(window.localStorage, relay); store.remember(home); store.rememberMachines([peer]); store.remember(peer)
    expect(store.home()).toEqual(home); expect(store.machines()).toEqual([peer])
    expect(() => store.rememberMachines([{ ...peer, lines: [`wss://relay.example/i/${other}/m/${machine}/pipe`] }])).toThrow()
    expect(store.machines()).toEqual([peer])
  } finally { await window.happyDOM.close() }
})
