import { expect, test } from "bun:test"

import {
  mintRelayKey,
  routeIdOf,
} from "../../../../packages/protocol/src/route-relay-wire"
import {
  decodeMachineEndpointKey,
  encodeMachineEndpointKey,
  routeOfMachineEndpointKey,
  type MachineEndpointKey,
} from "./machine-endpoint-key"

const subtle = crypto.subtle
const MACHINE = "brian@dev.internal"
const INSTALLATION = "abcdefghijklmnopqrstuvwxyz"

test("an endpoint key round-trips, refuses every changed field, and reports its key's route", async () => {
  const relayKey = await mintRelayKey(subtle)
  const key: MachineEndpointKey = { version: 2, machineId: MACHINE, installationId: INSTALLATION, relayKey }
  const text = encodeMachineEndpointKey(key)
  expect(text).toBe(`${JSON.stringify(key)}\n`)
  expect(decodeMachineEndpointKey(text, { machineId: MACHINE, installationId: INSTALLATION })).toEqual(key)
  expect(await routeOfMachineEndpointKey(subtle, key)).toBe(await routeIdOf(subtle, relayKey.publicJwk))

  const other = await mintRelayKey(subtle)
  const refused = [
    `${JSON.stringify({ ...key, machineId: "brian@another.internal" })}\n`,
    `${JSON.stringify({ ...key, installationId: "bcdefghijklmnopqrstuvwxyza" })}\n`,
    `${JSON.stringify({ ...key, offline: true })}\n`,
    `${JSON.stringify({ ...key, version: 1 })}\n`,
    `${JSON.stringify({ ...key, relayKey: { privateJwk: relayKey.privateJwk, publicJwk: { ...relayKey.publicJwk, d: "AA" } } })}\n`,
    `${JSON.stringify({ ...key, relayKey: { privateJwk: relayKey.privateJwk, publicJwk: other.publicJwk } })}\n`,
  ]
  for (const source of refused) {
    expect(() => decodeMachineEndpointKey(source, { machineId: MACHINE, installationId: INSTALLATION })).toThrow()
  }
})

test("an endpoint key past its byte bound is refused", async () => {
  const relayKey = await mintRelayKey(subtle)
  const oversized: MachineEndpointKey = {
    version: 2,
    machineId: MACHINE,
    installationId: INSTALLATION,
    relayKey: {
      privateJwk: { ...relayKey.privateJwk, x: "A".repeat(9_000) },
      publicJwk: relayKey.publicJwk,
    },
  }
  expect(() => encodeMachineEndpointKey(oversized)).toThrow()
})
