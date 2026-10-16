import { Effect } from "effect"

import type { StationHealth, StationHealthListing } from "../../../../packages/tend/src/index"
import type { WireSnapshot } from "../../../../packages/protocol/src/board-snapshot"
import type { SnapshotSource } from "../../../../packages/protocol/src/snapshot-merge"
import type { DaemonScope } from "../runtime/daemon-runtime"
import { foreignPromise } from "../runtime/foreign-work"
import type { Timers } from "../runtime/timers"
import { OWNER_STOP_BOUND_MS } from "../runtime/shutdown-budget"

export type StationHealthSignal = {
  subscribe(listener: () => void): () => void
}

const keyOf = (snapshot: WireSnapshot, health: readonly StationHealth[]): string =>
  JSON.stringify([health, snapshot.stations.map((station) => [station.id, station.frame?.kind ?? null, station.frame?.detail ?? null])])

export const stationHealthChanges = (sources: { served: SnapshotSource; health: () => readonly StationHealth[] }): StationHealthSignal => {
  const listeners = new Set<() => void>()
  let key = ""
  let stop: (() => void) | null = null
  const heard = (snapshot: WireSnapshot): void => {
    const next = keyOf(snapshot, sources.health())
    if (next === key) return
    key = next
    for (const listener of [...listeners]) listener()
  }
  return {
    subscribe: (listener) => {
      if (stop === null) {
        key = keyOf(sources.served.current(), sources.health())
        stop = sources.served.subscribe(heard)
      }
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
        if (listeners.size > 0 || stop === null) return
        stop()
        stop = null
      }
    },
  }
}

/** Runs a station's stationHealth closure once now and again after every
 *  health change, never two at once: a change during a run makes one more run
 *  after it. A run is skipped when health reads as the last good run heard
 *  it, so a run that moves frames without changing health cannot loop. A
 *  failure is reported; the next change runs it again. */
export const watchStationHealth = (options: {
  scope: DaemonScope
  stationId: string
  changes: StationHealthSignal
  read: () => Promise<StationHealthListing>
  run: (health: StationHealthListing, signal: AbortSignal) => Promise<void>
  report: (message: string, detail: unknown) => void
  timers: Timers
}): void => {
  const { scope, stationId } = options
  let running = false
  let again = false
  const bound = {
    boundMs: OWNER_STOP_BOUND_MS,
    timers: options.timers,
    overrun: "released" as const,
    work: `The ${stationId} station health run`,
    report: (unjoined: Error) => options.report("[tend] a station health run ignored its stop signal and was let go:", unjoined),
  }
  let heard: string | null = null
  const once = foreignPromise(async (signal) => {
    try {
      const health = await options.read()
      const key = JSON.stringify(health)
      if (key === heard) return
      await options.run(health, signal)
      heard = key
    } catch (error) {
      if (scope.accepting) options.report(`[tend] the station "${stationId}" failed hearing station health:`, error)
    }
  }, bound)
  const pass = (): void => {
    if (!scope.accepting) return
    if (running) { again = true; return }
    running = true
    scope.runFork(Effect.gen(function*() {
      do {
        again = false
        yield* once
      } while (again && scope.accepting)
    }).pipe(Effect.ensuring(Effect.sync(() => { running = false }))))
  }
  scope.own(options.changes.subscribe(pass))
  pass()
}
