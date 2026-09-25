import { expect, test } from "bun:test"

import { createHomeMachineGrantSync } from "./home-machine-grant-sync"
import { machineGrantDigest, type MachineGrantProjection } from "./machine-device-grants"

const projection = (revision: number): MachineGrantProjection => ({
  version: 1, machineId: "brian@dev.internal", installationId: "a".repeat(26), revision, grants: [],
})
const ack = (value: MachineGrantProjection) => ({ version: 1 as const, revision: value.revision, digest: machineGrantDigest(value) })

test("one shared sync sends the latest full projection and requires its exact revision and digest", async () => {
  const calls: number[] = []
  let release!: () => void
  const held = new Promise<void>(resolve => { release = resolve })
  const sync = createHomeMachineGrantSync({
    projection: async () => projection(4),
    send: async value => { calls.push(value.revision); await held; return ack(value) },
    status: async () => ack(projection(0)),
  })
  const first = sync.synchronize(), second = sync.synchronize()
  expect(first).toBe(second)
  release()
  expect(await first).toEqual({ state: "converged", revision: 4 })
  expect(calls).toEqual([4])
})

test("an offline or ambiguous write remains an internal pending fact and catches up on reconnect", async () => {
  let online = false
  let machine = ack(projection(0))
  const calls: number[] = []
  const sync = createHomeMachineGrantSync({
    projection: async () => projection(8),
    send: async value => {
      calls.push(value.revision)
      if (!online) throw new Error("machine offline")
      machine = ack(value)
      throw new Error("ACK lost after commit")
    },
    status: async () => { if (!online) throw new Error("machine offline"); return machine },
  })
  expect(await sync.synchronize()).toEqual({ state: "pending", revision: 8 })
  online = true
  expect(await sync.onReconnect()).toEqual({ state: "converged", revision: 8 })
  expect(calls).toEqual([8, 8])
})

test("a newer home revision arriving during one answer is sent before convergence is claimed", async () => {
  let revision = 3
  const calls: number[] = []
  const sync = createHomeMachineGrantSync({
    projection: async () => projection(revision),
    send: async value => { calls.push(value.revision); if (value.revision === 3) revision = 4; return ack(value) },
    status: async () => ack(projection(0)),
  })
  expect(await sync.synchronize()).toEqual({ state: "converged", revision: 4 })
  expect(calls).toEqual([3, 4])
})

test("a mismatched ACK or status never claims a revoke converged", async () => {
  const sync = createHomeMachineGrantSync({
    projection: async () => projection(2),
    send: async () => ({ version: 1, revision: 2, digest: "0".repeat(64) }),
    status: async () => ack(projection(1)),
  })
  expect(await sync.synchronize()).toEqual({ state: "pending", revision: 2 })
})

test("convergence waits for the home to durably record the exact ACK", async () => {
  const recorded: number[] = []
  const sync = createHomeMachineGrantSync({
    projection: async () => projection(5),
    send: async value => ack(value),
    status: async () => ack(projection(0)),
    onConverged: async (value, receipt) => {
      expect(receipt.digest).toBe(machineGrantDigest(value))
      recorded.push(value.revision)
      throw new Error("home ACK ledger write uncertain")
    },
  })
  expect(await sync.synchronize()).toEqual({ state: "pending", revision: 5 })
  expect(recorded).toEqual([5])
})
