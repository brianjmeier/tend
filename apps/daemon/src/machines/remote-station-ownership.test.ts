import { testIds } from "../test-support/ids"
import { expect, test } from "bun:test"
import { createDaemonRuntime } from "../runtime/daemon-runtime"
import { createRemoteStationOwnership } from "./remote-station-ownership"
import { createSnapshotMerger } from "../../../../packages/protocol/src/snapshot-merge"
import type { WireSnapshot } from "../state/state-document"

const fixture = (replace: () => Promise<void>) => {
  const runtime = createDaemonRuntime()
  const scope = runtime.scope("services")
  const ownership = createRemoteStationOwnership({ randomId: testIds(0),
    scope, stateDirectory: "/unused",
    openOwnershipLedger: async () => ({ entries: [], retained: new Map(), replace, retain: async () => {} }),
    gateway: { resolve: async () => { throw new Error("unexpected lookup") } },
    merger: { machine: () => { throw new Error("unexpected projection") } },
    stopped: () => false, hostedFor: () => undefined, onForget: () => {},
  })
  return { runtime, ownership }
}

test("ownership drains accepted FIFO writes after root closes, then refuses late submissions", async () => {
  const entered = Promise.withResolvers<void>()
  const release = Promise.withResolvers<void>()
  const events: string[] = []
  let writes = 0
  const { runtime, ownership } = fixture(async () => {
    const write = ++writes
    events.push(`start ${write}`)
    if (write === 1) { entered.resolve(); await release.promise }
    events.push(`end ${write}`)
  })
  await ownership.ready()
  const first = ownership.persist()
  const second = ownership.persist()
  await entered.promise
  const root = runtime.dispose()
  const closing = ownership.close()
  await expect(ownership.persist()).rejects.toThrow("closed")
  expect(events).toEqual(["start 1"])
  release.resolve()
  await Promise.all([first, second, closing, root])
  expect(events).toEqual(["start 1", "end 1", "start 2", "end 2"])
})

test("a failed ownership write rejects its caller without poisoning the next accepted write", async () => {
  const primary = new Error("ledger write failed")
  let writes = 0
  const { runtime, ownership } = fixture(async () => { if (++writes === 1) throw primary })
  try {
    await ownership.ready()
    const first = ownership.persist()
    const second = ownership.persist()
    await expect(first).rejects.toBe(primary)
    await expect(second).resolves.toBeUndefined()
    expect(writes).toBe(2)
  } finally { await ownership.close(); await runtime.dispose() }
})

test("failed restoration settles readiness and still permits the owned worker to close", async () => {
  const runtime = createDaemonRuntime()
  const primary = new Error("invalid restored ledger")
  const ownership = createRemoteStationOwnership({ randomId: testIds(0),
    scope: runtime.scope("services"), stateDirectory: "/unused",
    openOwnershipLedger: async () => { throw primary },
    gateway: { resolve: async () => { throw new Error("unexpected lookup") } },
    merger: { machine: () => { throw new Error("unexpected projection") } },
    stopped: () => false, hostedFor: () => undefined, onForget: () => {},
  })
  await expect(ownership.ready()).rejects.toBe(primary)
  await ownership.close()
  await runtime.dispose()
})

const machineId = "brian@dev.internal"
const retainedSnapshot = (title: string): WireSnapshot => ({
  revision: 30,
  homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [],
  stations: [{
    id: "workers",
    title,
    updatedRevision: 30,
    draw: null,
    childRoles: [],
    view: null,
    sessions: [{       id: "session-1",
      callsign: "called-session-1",
      identityRevision: 0,
      displayName: "Ticket",
      alive: true,
      machine: machineId,
      terminal: "zellij",
      mail: { revision: 0, count: 0 },
      card: { station: null, agent: null },
      board: { template: { id: "garden", regions: [] }, proposals: [] },
    }],
    frame: null,
  }],
})

test("a restored ledger seeds each owned machine's rows from its retained snapshot", async () => {
  const runtime = createDaemonRuntime()
  const merger = createSnapshotMerger({ local: { current: () => ({ revision: 0, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [], stations: [] }), subscribe: () => () => {} } })
  const ownership = createRemoteStationOwnership({ randomId: testIds(0),
    scope: runtime.scope("services"), stateDirectory: "/unused",
    openOwnershipLedger: async () => ({
      entries: [{ stationId: "workers", machineId, host: "dev-brian", sourceDirectory: "/stations/workers", sourceName: "workers",
        fingerprint: "fp-1", title: "Workers", terminalId: "zellij", confirmed: true }],
      retained: new Map([[machineId, retainedSnapshot("Workers before the update")]]),
      replace: async () => {},
      retain: async () => {},
    }),
    gateway: { resolve: async () => ({ id: machineId, label: "dev-brian", deployDaemon: async () => { throw new Error("no contact in this fixture") }, wrapAttach: (command) => command }) },
    merger,
    stopped: () => false, hostedFor: () => undefined, onForget: () => {},
  })
  try {
    await ownership.ready()
    expect(merger.current().stations).toMatchObject([{
      id: "workers",
      title: "Workers before the update",
      sessions: [{ id: "session-1" }],
      frame: { kind: "provisioning", detail: "Connecting to dev-brian…" },
    }])
  } finally { await ownership.close(); await runtime.dispose() }
})

test("snapshots accepted while a ledger write is in flight are retained once, as the latest", async () => {
  const entered = Promise.withResolvers<void>()
  const release = Promise.withResolvers<void>()
  const retained: string[] = []
  const runtime = createDaemonRuntime()
  const ownership = createRemoteStationOwnership({ randomId: testIds(0),
    scope: runtime.scope("services"), stateDirectory: "/unused",
    openOwnershipLedger: async () => ({
      entries: [],
      retained: new Map(),
      replace: async () => { entered.resolve(); await release.promise },
      retain: async (machine, snapshot) => { retained.push(`${machine}:${snapshot.stations[0]!.title}`) },
    }),
    gateway: { resolve: async () => { throw new Error("unexpected lookup") } },
    merger: { machine: () => { throw new Error("unexpected projection") } },
    stopped: () => false, hostedFor: () => undefined, onForget: () => {},
  })
  try {
    await ownership.ready()
    const persisted = ownership.persist()
    await entered.promise
    ownership.retain(machineId, retainedSnapshot("first"))
    ownership.retain(machineId, retainedSnapshot("second"))
    ownership.retain(machineId, retainedSnapshot("latest"))
    release.resolve()
    await persisted
    await ownership.persist()
    expect(retained).toEqual([`${machineId}:latest`])
  } finally { await ownership.close(); await runtime.dispose() }
})
