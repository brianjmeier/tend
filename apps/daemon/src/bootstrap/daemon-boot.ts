import { Effect, Either, Exit } from "effect"

import type { Backoff } from "../runtime/backoff-schedules"
import type { DaemonScope } from "../runtime/daemon-runtime"
import { awaitSignal, foreignPromise, sleepOn } from "../runtime/foreign-work"
import type { Clock, Timers } from "../runtime/timers"
import type { DaemonLog } from "../runtime/daemon-log"


export const daemonHostingPollInterval = (
  machineId: string,
): 0 | undefined => (machineId === "local" ? undefined : 0)

export const restoreDaemonBeforeServing = async (options: {
  sourcePublications?: { restoreReservations(): Promise<void> }
  remoteHosting: { ready(): Promise<void> } | undefined
}): Promise<void> => {
  await options.sourcePublications?.restoreReservations()
  await options.remoteHosting?.ready()
}

export const reconcileDaemonBeforeServing = async (options: {
  sourcePublications?: { restoreReservations(): Promise<void> }
  remoteHosting: { ready(): Promise<void> } | undefined
  hosting: { reconcileBeforeServing(): Promise<void> }
  sessions: {
    pollOnce(): Promise<void>
    startPolling(): void
  }
}): Promise<void> => {
  await restoreDaemonBeforeServing(options)
  await options.hosting.reconcileBeforeServing()
  await options.sessions.pollOnce()
  options.sessions.startPolling()
}

export const FAILED_PASSES_BEFORE_SHOWN = 3

export const reconcileStationsAfterServing = (options: {
  scope: DaemonScope
  timers: Timers
  backoff: Backoff
  hosting: {
    reconcileBeforeServing(): Promise<void>
    tick(): Promise<void>
    live(): Promise<void>
    showBuildFailing(error: unknown): Promise<void>
  }
  sessions: {
    pollOnce(): Promise<void>
    startPolling(): void
  }
  onLive: () => void
  onFailure: (error: unknown) => void
}): Promise<"live" | "stopped"> => {
  const outcome = Promise.withResolvers<"live" | "stopped">()
  let failures = 0
  const failed = (error: unknown) => Effect.gen(function*() {
    options.onFailure(error)
    failures += 1
    if (failures < FAILED_PASSES_BEFORE_SHOWN) return
    const shown = yield* Effect.either(foreignPromise(() => options.hosting.showBuildFailing(error), "settled"))
    if (Either.isLeft(shown)) options.onFailure(shown.left)
  })
  const retrying = Effect.forever(Effect.gen(function*() {
    yield* sleepOn(options.timers, options.backoff.next())
    const pass = yield* Effect.either(foreignPromise(options.hosting.tick, "settled"))
    if (Either.isLeft(pass)) yield* failed(pass.left)
  }))
  const fiber = options.scope.runFork(Effect.gen(function*() {
    const first = yield* Effect.either(foreignPromise(async () => {
      await options.hosting.reconcileBeforeServing()
      await options.sessions.pollOnce()
    }, "settled"))
    options.sessions.startPolling()
    if (Either.isLeft(first)) {
      yield* failed(first.left)
      yield* Effect.raceFirst(awaitSignal(options.hosting.live()), retrying)
    }
    options.onLive()
  }))
  fiber.addObserver((exit) => outcome.resolve(Exit.isSuccess(exit) ? "live" : "stopped"))
  return outcome.promise
}

export const createBootStamps = (options: {
  clock: Pick<Clock, "now">
  log: Pick<DaemonLog, "info">
}): ((step: string) => void) => {
  let previous = options.clock.now()
  return (step) => {
    const now = options.clock.now()
    options.log.info(`Boot: ${step} in ${now - previous} ms.`)
    previous = now
  }
}
