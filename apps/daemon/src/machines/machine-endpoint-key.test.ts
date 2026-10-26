import { expect, test } from "bun:test"
import { rm, writeFile } from "node:fs/promises"
import { join } from "node:path"

import {
  mintRelayKey,
  routeIdOf,
} from "../../../../packages/protocol/src/route-relay-wire"
import {
  decodeMachineEndpointKey,
  encodeMachineEndpointKey,
  machineEndpointKeyPath,
  readMachineEndpointKey,
  routeOfMachineEndpointKey,
  type MachineEndpointKey,
} from "./machine-endpoint-key"
import { temporaryDirectories } from "../test-support/temporary-directories"

const temporary = temporaryDirectories()

const subtle = crypto.subtle
const MACHINE = "brian@dev.internal"
const INSTALLATION = "abcdefghijklmnopqrstuvwxyz"
const uid = process.getuid?.()

const requireUid = (value: number | undefined): number => {
  if (value === undefined) throw new Error("This test needs a process uid.")
  return value
}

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

test.skipIf(uid === undefined)("a key read needs its owner's uid", async () => {
  const ownerUid = requireUid(uid)
  const stateDirectory = await temporary.create("tend-machine-endpoint-key-")
  try {
    const key: MachineEndpointKey = { version: 2, machineId: MACHINE, installationId: INSTALLATION, relayKey: await mintRelayKey(subtle) }
    await writeFile(machineEndpointKeyPath(stateDirectory), encodeMachineEndpointKey(key), { mode: 0o600 })
    const expected = { machineId: MACHINE, installationId: INSTALLATION }
    await expect(readMachineEndpointKey({ stateDirectory, expected, ownerUid: undefined })).rejects.toThrow()
    await expect(readMachineEndpointKey({ stateDirectory, expected, ownerUid: ownerUid + 1 })).rejects.toThrow()
    expect(await readMachineEndpointKey({ stateDirectory, expected, ownerUid })).toEqual(key)
  } finally {
    await rm(stateDirectory, { recursive: true, force: true })
  }
})
