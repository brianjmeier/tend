
import { Cause, Effect, Either, Exit } from "effect"
import type { DaemonScope } from "../runtime/daemon-runtime"
import { foreignCallback, foreignPromise } from "../runtime/foreign-work"
import type { Timers } from "../runtime/timers"
import { UNWATCHED, type MainThreadWatch } from "../runtime/main-thread-watch"
import { withDeadline } from "../runtime/deadline"
import { reporterOf, type Report } from "../runtime/report"
import { OWNER_STOP_BOUND_MS } from "../runtime/shutdown-budget"
import { narrateCondition } from "./condition-narration"
import { passBoundTend, type PassStops } from "./pass-handle"
import { loopFailureBackoff, schedulerRetryBackoff } from "../runtime/backoff-schedules"
import type { StateWriter } from "../state/state-writer"
import type { StationProps, Tend } from "../../../../packages/tend/src/index"
import type { FirstPasses } from "./first-passes"


import { MAXIMUM_DETAIL_LENGTH } from "./condition-narration"

export const clampDetail = (
  message: string,
  emptyFallback = "The loop failed.",
): string => {
  const line = message.split(/[\r\n]/, 1)[0]?.trim() ?? ""
  const bounded =
    line.length > MAXIMUM_DETAIL_LENGTH
      ? `${line.slice(0, MAXIMUM_DETAIL_LENGTH - 1)}…`
      : line
  return bounded.length === 0 ? emptyFallback : bounded
}

const failureDetail = (error: unknown): string =>
  clampDetail(error instanceof Error ? error.message : String(error))

const LOOP_PASS_DEADLINE_FLOOR_MS = 10 * 60_000

export const loopPassDeadlineMs = (everyMs: number): number =>
  Math.max(LOOP_PASS_DEADLINE_FLOOR_MS, 10 * everyMs)

const minutesOf = (ms: number): string => {
  const minutes = Math.max(1, Math.round(ms / 60_000))
  return minutes === 1 ? "1 minute" : `${minutes} minutes`
}


export type LoopHost = {
  start(): void
  stop(): Promise<void>
  settled(): Promise<void>
}

export type LoopHostOptions = {
  scope: DaemonScope
  stationId: string
  everyMs: number
  run: (tend: Tend, ctx: StationProps) => Promise<void> | void
  handle: Tend
  writer: StateWriter
  stationProps: () => Omit<StationProps, "signal">
  timers: Timers
  stops: PassStops
  firstPasses: FirstPasses
  mainThread?: MainThreadWatch
  deferFirstRun?: boolean
  report?: Report
}

export const startLoopHost = (options: LoopHostOptions): LoopHost => {
  const { stationId, everyMs, writer } = options
  const timers = options.timers
  const reportFailure = reporterOf(options.report)
  const schedulerBackoff = schedulerRetryBackoff()
  const failureBackoff = loopFailureBackoff(everyMs)
  let started = false
  let turn = Promise.withResolvers<void>()
  turn.resolve()
  const scope = options.scope.child()
  const nextTurn = () => {
    turn = Promise.withResolvers<void>()
    void turn.promise.catch(() => undefined)
  }
  const narrate = (failure: string | null) =>
    narrateCondition(writer, stationId, "loop-failing", failure, () => scope.accepting)

  const owned = <A>(start: () => Promise<A>): Effect.Effect<A, unknown> =>
    foreignPromise(() => start(), "settled")

  const wait = (delayMs: number): Effect.Effect<void, unknown> => foreignCallback<void>(settle => {
    const timer = timers.setTimeout(() => {
      if (!scope.accepting) return
      nextTurn()
      settle.succeed(undefined)
    }, delayMs)
    schedulerBackoff.reset()
    turn.resolve()
    return () => timers.clearTimeout(timer)
  })
  const schedule = (delayMs: number): Effect.Effect<void, unknown> => Effect.gen(function*() {
    while (scope.accepting) {
      const waited = yield* Effect.either(wait(delayMs))
      if (Either.isRight(waited)) return
      yield* owned(() => narrate(failureDetail(waited.left)))
      turn.resolve()
      yield* Effect.sleep(Math.min(schedulerBackoff.next(), Math.max(1, everyMs)))
    }
  })

  const runBound = {
    boundMs: OWNER_STOP_BOUND_MS,
    timers,
    overrun: "released" as const,
    work: `The ${stationId} loop run`,
    report: (unjoined: Error) => scope.letGo({ what: `${stationId} loop pass`, boundMs: OWNER_STOP_BOUND_MS },
      () => reportFailure("[tend] a loop pass ignored its stop signal and was let go:", unjoined)),
  }
  const deadlineMs = loopPassDeadlineMs(everyMs)
  const run = (): Effect.Effect<number, unknown> => foreignPromise(async (signal) => {
    const pass = new AbortController()
    const forward = () => options.stops.stop(pass, signal.reason, stationId)
    signal.addEventListener("abort", forward, { once: true })
    try {
      const work = (options.mainThread ?? UNWATCHED).during(`the ${stationId} loop pass`, async () => options.run(passBoundTend(options.handle, pass.signal, stationId), { ...options.stationProps(), signal: pass.signal }))
      const ended = () => withDeadline(work.then(() => true), { ms: deadlineMs, timers, expired: () => false })
      if (!await ended() && scope.accepting) {
        reportFailure(`[tend] the ${stationId} loop pass has run for ${minutesOf(deadlineMs)}; its signal was aborted.`)
        await narrate(`The loop pass ran past ${minutesOf(deadlineMs)} and was asked to stop.`)
        options.stops.stop(pass, new Error(`The ${stationId} loop pass ran past ${minutesOf(deadlineMs)}.`), stationId)
        if (!await ended() && scope.accepting) {
          reportFailure(`[tend] the ${stationId} loop pass ignored its aborted signal for ${minutesOf(deadlineMs)} and was let go; the next pass starts.`)
          await narrate(`The loop pass ran past ${minutesOf(2 * deadlineMs)} and was let go.`)
          return failureBackoff.next()
        }
      }
      await work
      if (!scope.accepting) return everyMs
      failureBackoff.reset()
      await narrate(null)
      return everyMs
    } catch (error) {
      if (!scope.accepting) return everyMs
      reportFailure(`[tend] the ${stationId} loop failed:`, error)
      await narrate(failureDetail(error))
      return failureBackoff.next()
    } finally {
      signal.removeEventListener("abort", forward)
    }
  }, runBound)
  const firstTurn = (): Effect.Effect<() => void, unknown> => Effect.suspend(() => {
    const abort = new AbortController()
    let release: (() => void) | undefined
    let settleLater: ((release: () => void) => void) | undefined
    options.firstPasses.turn(abort.signal, (given) => {
      release = given
      settleLater?.(given)
    })
    if (release !== undefined) return Effect.succeed(release)
    return foreignCallback<() => void>(settle => {
      if (release !== undefined) settle.succeed(release)
      else settleLater = settle.succeed
      return () => { abort.abort() }
    })
  })
  const firstRun = (): Effect.Effect<number, unknown> =>
    firstTurn().pipe(Effect.flatMap((release) => run().pipe(Effect.ensuring(Effect.sync(release)))))
  const launch = (deferred: boolean) => {
    if (started || !scope.accepting) return
    started = true
    nextTurn()
    scope.runFork(Effect.gen(function*() {
      if (deferred) yield* schedule(0)
      let pass = firstRun()
      while (scope.accepting) {
        const delay = yield* pass
        pass = run()
        if (scope.accepting) yield* schedule(delay)
      }
    }).pipe(Effect.onExit(exit => Effect.sync(() => {
      if (Exit.isSuccess(exit) || Cause.isInterruptedOnly(exit.cause)) turn.resolve()
      else turn.reject(Cause.squash(exit.cause))
    }))))
  }
  if (!options.deferFirstRun) launch(false)
  return {
    start: () => launch(true),
    stop: () => scope.close(),
    settled: () => turn.promise,
  }
}
