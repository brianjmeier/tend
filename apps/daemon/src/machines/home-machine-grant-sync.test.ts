import { expect, test } from "bun:test"
import { createHash } from "node:crypto"
import { rm } from "node:fs/promises"
import { join } from "node:path"

import { createDaemonRuntime } from "../runtime/daemon-runtime"
import { createHomeMachineGrantSync } from "./home-machine-grant-sync"
import { createMachineGrantOwner, machineGrantDigest, machineGrantProjectionOf, type MachineGrantProjection } from "./machine-device-grants"
import { writeOwnerFile } from "../state/owner-file"
import { temporaryDirectories } from "../test-support/temporary-directories"

const temporary = temporaryDirectories()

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


test("a newer coalesced revision during the home ACK write is sent before the shared sync settles", async () => {
  let revision = 5
  const calls: number[] = []
  const recorded: number[] = []
  const acknowledging = Promise.withResolvers<void>()
  const release = Promise.withResolvers<void>()
  const sync = createHomeMachineGrantSync({
    projection: async () => projection(revision),
    send: async value => { calls.push(value.revision); return ack(value) },
    status: async () => ack(projection(0)),
    onConverged: async value => {
      if (value.revision === 5) {
        acknowledging.resolve()
        await release.promise
      }
      recorded.push(value.revision)
    },
  })
  const first = sync.synchronize()
  await acknowledging.promise
  revision = 6
  const changed = sync.synchronize()
  expect(changed).toBe(first)
  release.resolve()
  expect(await first).toEqual({ state: "converged", revision: 6 })
  expect(calls).toEqual([5, 6])
  expect(recorded).toEqual([5, 6])
})


test("a change queued during the final projection read cannot settle behind its older snapshot", async () => {
  let revision = 5
  let reads = 0
  let changed: Promise<unknown> | undefined
  const calls: number[] = []
  const sync = createHomeMachineGrantSync({
    projection: async () => {
      const snapshot = projection(revision)
      reads += 1
      if (reads === 3) queueMicrotask(() => {
        revision = 6
        changed = sync.synchronize()
      })
      return snapshot
    },
    send: async value => { calls.push(value.revision); return ack(value) },
    status: async () => ack(projection(0)),
  })
  const first = sync.synchronize()
  expect(await first).toEqual({ state: "converged", revision: 6 })
  expect(changed).toBe(first)
  expect(calls).toEqual([5, 6])
})

const installationId = "a".repeat(26)
const jwk = { kty: "EC" as const, crv: "P-256" as const, x: "x".repeat(43), y: "y".repeat(43) }
const homeDevice = (id: string) => ({ id, name: id, pairedAt: "2026-10-14T00:00:00.000Z", credential: { kind: "publicKey" as const, jwk } })

const homeWithPeers = async (peerIds: readonly string[]) => {
  const runtime = createDaemonRuntime()
  const directories: string[] = []
  let home = { grantRevision: 1, devices: [homeDevice("device-a"), homeDevice("device-b")] }
  const peers = await Promise.all(peerIds.map(async (machineId, index) => {
    const stateDirectory = await temporary.create("tend-grant-peer-")
    directories.push(stateDirectory)
    const token = String(index + 1).repeat(64)
    let online = true
    let commits = 0
    const acknowledged: number[] = []
    const owner = await createMachineGrantOwner({ write: (path, text) => writeOwnerFile(path, text, 0o600), scope: runtime.scope("services"), stateDirectory, machineId, installationId,
      capabilityDigest: createHash("sha256").update(token).digest("hex"), onCommitted: () => { commits += 1 } })
    const sync = createHomeMachineGrantSync({
      projection: async () => machineGrantProjectionOf(home, machineId, installationId),
      send: async value => { if (!online) throw new Error(`${machineId} is out of reach`); return owner.apply(value, token) },
      status: async () => { if (!online) throw new Error(`${machineId} is out of reach`); return owner.status(token) },
      onConverged: async value => { acknowledged.push(value.revision) },
    })
    return { owner, sync, acknowledged, commits: () => commits, letsIn: () => owner.current().grants.map(grant => grant.id),
      offline: () => { online = false }, online: () => { online = true } }
  }))
  return { peers,
    revokeAtHome: (deviceId: string) => { home = { grantRevision: home.grantRevision + 1, devices: home.devices.filter(device => device.id !== deviceId) } },
    close: async () => { await runtime.dispose(); await Promise.all(directories.map(directory => rm(directory, { recursive: true, force: true }))) },
  }
}

test("a HOME revocation reaches every peer it can reach, an unreachable peer stays pending until it acknowledges, and a retry commits nothing twice", async () => {
  const world = await homeWithPeers(["brian@dev.internal", "brian@gpu.internal", "brian@lab.internal"])
  const [dev, gpu, lab] = world.peers as [typeof world.peers[0], typeof world.peers[0], typeof world.peers[0]]
  try {
    for (const peer of world.peers) expect(await peer.sync.synchronize()).toEqual({ state: "converged", revision: 1 })
    world.revokeAtHome("device-a")
    lab.offline()
    expect(await dev.sync.synchronize()).toEqual({ state: "converged", revision: 2 })
    expect(await gpu.sync.synchronize()).toEqual({ state: "converged", revision: 2 })
    expect(await lab.sync.synchronize()).toEqual({ state: "pending", revision: 2 })
    expect(dev.letsIn()).toEqual(["device-b"])
    expect(gpu.letsIn()).toEqual(["device-b"])
    expect(lab.acknowledged).toEqual([1])
    lab.online()
    expect(await lab.sync.onReconnect()).toEqual({ state: "converged", revision: 2 })
    expect(lab.letsIn()).toEqual(["device-b"])
    expect(lab.acknowledged).toEqual([1, 2])
    const committed = dev.commits()
    expect(await dev.sync.synchronize()).toEqual({ state: "converged", revision: 2 })
    expect(dev.commits()).toBe(committed)
  } finally { await world.close() }
})

test("a peer that removed a phone while HOME was off still acknowledges HOME's projection, and the phone stays out", async () => {
  const world = await homeWithPeers(["brian@dev.internal"])
  const [dev] = world.peers as [typeof world.peers[0]]
  try {
    expect(await dev.sync.synchronize()).toEqual({ state: "converged", revision: 1 })
    await dev.owner.revoke("device-a")
    world.revokeAtHome("device-z")
    expect(await dev.sync.synchronize()).toEqual({ state: "converged", revision: 2 })
    expect(dev.acknowledged).toEqual([1, 2])
    expect(dev.letsIn()).toEqual(["device-b"])
  } finally { await world.close() }
})
