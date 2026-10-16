import { afterEach, beforeEach, describe, expect, test } from "bun:test"

import { testClock } from "../../../../packages/protocol/src/test-clock"
import type { WireSnapshot } from "../../../../packages/protocol/src/board-snapshot"
import type { SnapshotSource } from "../../../../packages/protocol/src/snapshot-merge"
import type { StationHealthListing } from "../../../../packages/tend/src/index"
import { createDaemonRuntime, type DaemonRuntime } from "../runtime/daemon-runtime"
import { stationFramesOf, watchStationHealth, type StationFramesSignal } from "./station-health-watch"

let runtime: DaemonRuntime
beforeEach(() => { runtime = createDaemonRuntime() })
afterEach(async () => { await runtime.dispose() })

const listing = (detail: string): StationHealthListing => ({
  hosts: [{ machine: "local", local: true, stations: [{ stationId: "prs", title: "PRs", destinationName: "prs", activation: null, conditions: [{ kind: "loop-failing", detail }], stack: [] }] }],
  unreachable: [],
})

const manualFrames = () => {
  const listeners = new Set<() => void>()
  const frames: StationFramesSignal = { subscribe: (listener) => { listeners.add(listener); return () => { listeners.delete(listener) } } }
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
      scope: runtime.scope("hosting"), stationId: "upkeep", frames, timers: testClock({ startsAt: 0 }).timers,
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
      scope: runtime.scope("hosting"), stationId: "upkeep", frames, timers: testClock({ startsAt: 0 }).timers,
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
      scope: runtime.scope("hosting"), stationId: "upkeep", frames, timers: testClock({ startsAt: 0 }).timers,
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
      scope, stationId: "upkeep", frames, timers: testClock({ startsAt: 0 }).timers,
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

describe("the frames signal over served snapshots", () => {
  const snapshotOf = (frames: readonly (readonly [string, string | null])[], revision: number): WireSnapshot =>
    ({ revision, stations: frames.map(([id, kind]) => ({ id, title: id, updatedRevision: revision, draw: { revision }, view: null, sessions: [], frame: kind === null ? null : { kind, detail: `${id} ${kind}` } })) }) as unknown as WireSnapshot

  test("a listener hears a station's frame change, and not a draw, a revision or a session", () => {
    const subscribers = new Set<(snapshot: WireSnapshot) => void>()
    let current = snapshotOf([["prs", null], ["upkeep", null]], 1)
    const source: SnapshotSource = { current: () => current, subscribe: (subscriber) => { subscribers.add(subscriber); return () => { subscribers.delete(subscriber) } } }
    const publish = (snapshot: WireSnapshot) => { current = snapshot; for (const subscriber of subscribers) subscriber(snapshot) }
    let heard = 0
    const stop = stationFramesOf(source).subscribe(() => { heard += 1 })
    publish(snapshotOf([["prs", null], ["upkeep", null]], 2))
    expect(heard).toBe(0)
    publish(snapshotOf([["prs", "loop-failing"], ["upkeep", null]], 3))
    expect(heard).toBe(1)
    publish(snapshotOf([["prs", "loop-failing"], ["upkeep", null]], 4))
    expect(heard).toBe(1)
    publish(snapshotOf([["prs", null], ["upkeep", null]], 5))
    expect(heard).toBe(2)
    stop()
    publish(snapshotOf([["prs", "stopped-after-failure"], ["upkeep", null]], 6))
    expect(heard).toBe(2)
  })
})
