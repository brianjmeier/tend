import { Effect } from "effect"

import type { StationHealthListing } from "../../../../packages/tend/src/index"
import type { WireSnapshot } from "../../../../packages/protocol/src/board-snapshot"
import type { SnapshotSource } from "../../../../packages/protocol/src/snapshot-merge"
import type { DaemonScope } from "../runtime/daemon-runtime"
import { foreignPromise } from "../runtime/foreign-work"
import type { Timers } from "../runtime/timers"
import { OWNER_STOP_BOUND_MS } from "../runtime/shutdown-budget"

/** Hears that a station's frame changed on some machine this daemon reaches. */
export type StationFramesSignal = {
  subscribe(listener: () => void): () => void
}

const framesKeyOf = (snapshot: WireSnapshot): string =>
  JSON.stringify(snapshot.stations.map((station) => [station.id, station.frame?.kind ?? null, station.frame?.detail ?? null]))

/** The frames every station wears in the snapshots this daemon serves: a
 *  listener hears a change of any station's frame, and nothing else. */
export const stationFramesOf = (snapshots: SnapshotSource): StationFramesSignal => ({
  subscribe: (listener) => {
    let key = framesKeyOf(snapshots.current())
    return snapshots.subscribe((snapshot) => {
      const next = framesKeyOf(snapshot)
      if (next === key) return
      key = next
      listener()
    })
  },
})

/** Runs a station's stationHealth closure once now and again after every
 *  frame change, never two at once: a change during a run makes one more run
 *  after it. A run is skipped when health reads as the last good run heard
 *  it, so a run that moves frames without changing health cannot loop. A
 *  failure is reported; the next change runs it again. */
export const watchStationHealth = (options: {
  scope: DaemonScope
  stationId: string
  frames: StationFramesSignal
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
  scope.own(options.frames.subscribe(pass))
  pass()
}
