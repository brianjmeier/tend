import { afterEach, beforeEach, describe, expect, test } from "bun:test"

import { testClock } from "../../../../packages/protocol/src/test-clock"
import type { WireSnapshot } from "../../../../packages/protocol/src/board-snapshot"
import type { SnapshotSource } from "../../../../packages/protocol/src/snapshot-merge"
import type { StationHealth, StationHealthListing } from "../../../../packages/tend/src/index"
import { createDaemonRuntime, type DaemonRuntime } from "../runtime/daemon-runtime"
import { stationHealthChanges, watchStationHealth, type StationHealthSignal } from "./station-health-watch"

let runtime: DaemonRuntime
beforeEach(() => { runtime = createDaemonRuntime() })
afterEach(async () => { await runtime.dispose() })

const listing = (detail: string): StationHealthListing => ({
  hosts: [{ machine: "local", local: true, stations: [{ stationId: "prs", title: "PRs", destinationName: "prs", activation: null, conditions: [{ kind: "loop-failing", detail }], stack: [] }] }],
  unreachable: [],
})

const manualFrames = () => {
  const listeners = new Set<() => void>()
  const frames: StationHealthSignal = { subscribe: (listener) => { listeners.add(listener); return () => { listeners.delete(listener) } } }
  return { frames, change: () => { for (const listener of listeners) listener() }, listening: () => listeners.size }
}

const gate = () => {
  let open!: () => void
  const opened = new Promise<void>((resolve) => { open = resolve })
  return { opened, open }
}

const settled = async () => { for (let turn = 0; turn < 20; turn += 1) await Promise.resolve() }

describe("hearing station health", () => {
  test("a station hears every machine's health once at start and again after a frame changes", async () => {
    const { frames, change } = manualFrames()
    let reads = 0
    const heard: string[] = []
    watchStationHealth({
      scope: runtime.scope("hosting"), stationId: "upkeep", changes: frames, timers: testClock({ startsAt: 0 }).timers,
      read: async () => listing(`read ${String(++reads)}`),
      run: async (health) => { heard.push(health.hosts[0]!.stations[0]!.conditions[0]!.detail) },
      report: () => {},
    })
    await settled()
    expect(heard).toEqual(["read 1"])
    change()
    await settled()
    expect(heard).toEqual(["read 1", "read 2"])
  })

  test("changes while a run is under way make one more run after it, never two at once", async () => {
    const { frames, change } = manualFrames()
    const first = gate()
    let reads = 0
    let inFlight = 0
    let most = 0
    const heard: string[] = []
    watchStationHealth({
      scope: runtime.scope("hosting"), stationId: "upkeep", changes: frames, timers: testClock({ startsAt: 0 }).timers,
      read: async () => listing(`read ${String(++reads)}`),
      run: async (health) => {
        inFlight += 1
        most = Math.max(most, inFlight)
        if (heard.length === 0) await first.opened
        heard.push(health.hosts[0]!.stations[0]!.conditions[0]!.detail)
        inFlight -= 1
      },
      report: () => {},
    })
    await settled()
    change()
    change()
    change()
    first.open()
    await settled()
    expect(heard).toEqual(["read 1", "read 2"])
    expect(most).toBe(1)
  })

  test("a change whose health reads the same as the last run heard runs nothing, so a run that moves its own frame cannot loop", async () => {
    const { frames, change } = manualFrames()
    let runs = 0
    watchStationHealth({
      scope: runtime.scope("hosting"), stationId: "upkeep", changes: frames, timers: testClock({ startsAt: 0 }).timers,
      read: async () => listing("same"),
      run: async () => { runs += 1; change(); change() },
      report: () => {},
    })
    await settled()
    change()
    await settled()
    expect(runs).toBe(1)
  })

  test("a failing run is reported and the next change runs it again; a closed scope hears nothing more", async () => {
    const { frames, change, listening } = manualFrames()
    const scope = runtime.scope("hosting").child()
    const reported: string[] = []
    let runs = 0
    watchStationHealth({
      scope, stationId: "upkeep", changes: frames, timers: testClock({ startsAt: 0 }).timers,
      read: async () => listing("x"),
      run: async () => { runs += 1; if (runs === 1) throw new Error("boom") },
      report: (message) => { reported.push(message) },
    })
    await settled()
    expect(reported).toEqual(['[tend] the station "upkeep" failed hearing station health:'])
    change()
    await settled()
    expect(runs).toBe(2)
    await scope.close()
    expect(listening()).toBe(0)
    change()
    await settled()
    expect(runs).toBe(2)
  })
})

describe("the one station health stream over served snapshots", () => {
  const snapshotOf = (frames: readonly (readonly [string, string | null])[], revision: number): WireSnapshot =>
    ({ revision, stations: frames.map(([id, kind]) => ({ id, title: id, updatedRevision: revision, draw: { revision }, view: null, sessions: [], frame: kind === null ? null : { kind, detail: `${id} ${kind}` } })) }) as unknown as WireSnapshot
  const healthOf = (fingerprint: string | null, kind: string | null): StationHealth[] =>
    [{ stationId: "prs", title: "PRs", destinationName: "prs", activation: fingerprint === null ? null : { fingerprint }, conditions: kind === null ? [] : [{ kind, detail: `prs ${kind}` }], stack: [] }] as StationHealth[]
  const served = (first: WireSnapshot) => {
    const subscribers = new Set<(snapshot: WireSnapshot) => void>()
    let current = first
    const source: SnapshotSource = { current: () => current, subscribe: (subscriber) => { subscribers.add(subscriber); return () => { subscribers.delete(subscriber) } } }
    return { source, publish: (snapshot: WireSnapshot) => { current = snapshot; for (const subscriber of subscribers) subscriber(snapshot) }, subscribed: () => subscribers.size }
  }

  test("a local frame change is heard once, though the served snapshot and local health both carry it, and a draw, a revision or a session is not heard", () => {
    const snapshots = served(snapshotOf([["prs", null], ["remote", null]], 1))
    let local = healthOf("fp-1", null)
    const stream = stationHealthChanges({ served: snapshots.source, health: () => local })
    let heard = 0
    const stop = stream.subscribe(() => { heard += 1 })
    snapshots.publish(snapshotOf([["prs", null], ["remote", null]], 2))
    expect(heard).toBe(0)
    local = healthOf("fp-1", "loop-failing")
    snapshots.publish(snapshotOf([["prs", "loop-failing"], ["remote", null]], 3))
    expect(heard).toBe(1)
    snapshots.publish(snapshotOf([["prs", "loop-failing"], ["remote", "stopped-after-failure"]], 4))
    expect(heard).toBe(2)
    stop()
    expect(snapshots.subscribed()).toBe(0)
  })

  test("a local change frames do not show, a new version running, is heard", () => {
    const snapshots = served(snapshotOf([["prs", null]], 1))
    let local = healthOf("fp-1", null)
    let heard = 0
    stationHealthChanges({ served: snapshots.source, health: () => local }).subscribe(() => { heard += 1 })
    local = healthOf("fp-2", null)
    snapshots.publish(snapshotOf([["prs", null]], 2))
    expect(heard).toBe(1)
  })

  test("health is read once per served snapshot however many stations hear it, and only while one does", () => {
    const snapshots = served(snapshotOf([["prs", null]], 1))
    let reads = 0
    let local = healthOf("fp-1", null)
    const stream = stationHealthChanges({ served: snapshots.source, health: () => { reads += 1; return local } })
    snapshots.publish(snapshotOf([["prs", null]], 2))
    expect(reads).toBe(0)
    const heard: string[] = []
    const stops = ["upkeep", "watcher", "third"].map((name) => stream.subscribe(() => { heard.push(name) }))
    const before = reads
    local = healthOf("fp-2", null)
    snapshots.publish(snapshotOf([["prs", null]], 3))
    expect(reads - before).toBe(1)
    expect(heard).toEqual(["upkeep", "watcher", "third"])
    for (const stop of stops) stop()
    expect(snapshots.subscribed()).toBe(0)
  })
})
