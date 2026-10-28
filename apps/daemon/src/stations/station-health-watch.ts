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

/** Runs a station's closure with what `read` answers, once now and again
 *  after every change, never two at once: a change during a run makes one
 *  more run after it. A run is skipped when the read answers what the last
 *  good run heard, so a run that causes a change cannot loop. A failure is
 *  reported; the next change runs it again. */
export const watchHeard = <T>(options: {
  scope: DaemonScope
  stationId: string
  what: string
  changes: StationHealthSignal
  read: () => Promise<T>
  run: (heard: T, signal: AbortSignal) => Promise<void>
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
    work: `The ${stationId} ${options.what} run`,
    report: (unjoined: Error) => scope.letGo({ what: `${stationId} ${options.what} run`, boundMs: OWNER_STOP_BOUND_MS },
      () => options.report(`[tend] a ${options.what} run ignored its stop signal and was let go:`, unjoined)),
  }
  let heard: string | null = null
  const once = foreignPromise(async (signal) => {
    try {
      const read = await options.read()
      const key = JSON.stringify(read)
      if (key === heard) return
      await options.run(read, signal)
      heard = key
    } catch (error) {
      if (scope.accepting) options.report(`[tend] the station "${stationId}" failed hearing ${options.what}:`, error)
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

/** Runs a station's stationHealth closure through `watchHeard`. */
export const watchStationHealth = (options: Omit<Parameters<typeof watchHeard<StationHealthListing>>[0], "what">): void =>
  watchHeard({ ...options, what: "station health" })
