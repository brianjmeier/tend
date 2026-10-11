import { expect, test } from "bun:test"
import { isRouteId, parseIncomingMachineAddress, parseTendAddress } from "../bootstrap/pair-url.js"
import { createDestinationStore, pageDestination } from "../bootstrap/connection-model.js"
import { Window } from "happy-dom"

test("route ids drive the launcher's destinations while machine routes stay routes", async () => {
  const home = "a".repeat(26), machine = "c".repeat(26), relay = "https://relay.example"
  expect(isRouteId(home)).toBe(true)
  expect(isRouteId(`h2-${"a".repeat(52)}`)).toBe(false)
  expect(isRouteId(machine.slice(1))).toBe(false)
  const homeLine = { kind: "sealed", lines: [`wss://relay.example/r/${home}/pipe`], fingerprint: "a".repeat(32), audience: "home" }
  const peer = { kind: "sealed", lines: [`wss://relay.example/r/${machine}/pipe`], fingerprint: "b".repeat(32), audience: machine }
  const page = pageDestination(parseTendAddress(`${relay}/r/${home}/`)); expect(page.route).toBe(home)
  expect(parseIncomingMachineAddress(`${relay}/r/${machine}/#key=${"a".repeat(32)}`, relay)).not.toBeNull()
  expect(parseIncomingMachineAddress(`${relay}/r/${machine.slice(1)}/#key=${"a".repeat(32)}`, relay)).toBeNull()
  const window = new Window()
  try {
    const store = createDestinationStore(window.localStorage, relay); store.remember(homeLine); store.rememberMachines([peer]); store.remember(peer)
    expect(store.home()).toEqual(homeLine); expect(store.machines()).toEqual([peer])
    expect(() => store.rememberMachines([{ ...peer, lines: [`wss://relay.example/r/${home}/pipe`], audience: home }])).toThrow()
    expect(store.machines()).toEqual([peer])
  } finally { await window.happyDOM.close() }
})
