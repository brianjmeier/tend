/**
 * Loop ownership (§6): Tend schedules `loop.run` on its `every`, and the
 * author writes none of this.
 *
 * The first run fires at activation; the next is scheduled `every` after a
 * run *completes* — one scoped fiber sequences runs and waits without
 * overlap. A failure doubles the next wait (2×`every`, then
 * 4×…), capped at five minutes or `every`, whichever is larger; a success
 * resets it.
 *
 * Failure is narrated, not thrown away: the labeled failure prints on the
 * frame as a `loop-failing` condition — first line of the message, one
 * line, bounded — and a success takes it back off. Conditions the loop does
 * not own ride along untouched, and a healthy pass writes nothing at all:
 * the board only hears about the loop when the loop has something to say.
 *
 * Timers are injected so tests drive the clock; the daemon passes the real
 * ones.
 */

import { Cause, Effect, Either, Exit } from "effect"
import type { DaemonScope } from "../runtime/daemon-runtime"
import { narrateCondition } from "./condition-narration"
import { loopFailureBackoff, schedulerRetryBackoff } from "../runtime/backoff-schedules"
import type { StateWriter } from "../state/state-writer"
import type { ContextProps, Tend } from "../../../../packages/tend/src/index"

export type Timers = {
  setTimeout(callback: () => void, delayMs: number): unknown
  clearTimeout(handle: unknown): void
}

export const realTimers: Timers = {
  setTimeout: (callback, delayMs) => setTimeout(callback, delayMs),
  clearTimeout: (handle) => clearTimeout(handle as Parameters<typeof clearTimeout>[0]),
}

/** The one line a recorded detail may fill. Anything composing a message
 *  that must survive `clampDetail` whole budgets against this bound. */
export const MAXIMUM_DETAIL_LENGTH = 240

/** The one line of a failure that fits on a frame; the fallback is the
 *  caller's own sentence, because "The loop failed." is wrong on an
 *  adapter's or an arrival's condition. */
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

export type LoopHost = {
  /** Begin a deliberately deferred first turn. Ordinary loop hosts start at
   *  construction; activation handoffs defer it until after publication. */
  start(): void
  /**
   * Stop scheduling and drain: resolves when the in-flight run (if any)
   * has completed, after which this loop writes nothing ever again. The
   * shutdown order — loops drained, then the writer closed — is what lets
   * a narration failure mean something instead of being swallowed.
   */
  stop(): Promise<void>
  /** Resolves when the in-flight run (if any) has completed. Test-facing. */
  settled(): Promise<void>
}

export type LoopHostOptions = {
  scope: DaemonScope
  contextId: string
  everyMs: number
  run: (tend: Tend, ctx: ContextProps) => Promise<void> | void
  handle: Tend
  writer: StateWriter
  contextProps: () => ContextProps
  timers?: Timers
  /** Hosting uses this while preparing an atomic code/view activation. */
  deferFirstRun?: boolean
}

export const startLoopHost = (options: LoopHostOptions): LoopHost => {
  const { contextId, everyMs, writer } = options
  const timers = options.timers ?? realTimers
  const schedulerBackoff = schedulerRetryBackoff()
  const failureBackoff = loopFailureBackoff(everyMs)
  let started = false
  let turn = Promise.withResolvers<void>()
  turn.resolve()
  // Own stop and root shutdown both close admission here; that is the one
  // "stopped" this host consults.
  const scope = options.scope.child()
  const nextTurn = () => {
    turn = Promise.withResolvers<void>()
    void turn.promise.catch(() => undefined)
  }
  const narrate = (failure: string | null) =>
    narrateCondition(writer, contextId, "loop-failing", failure, () => scope.accepting)

  const owned = <A>(start: () => Promise<A>): Effect.Effect<A, unknown> => Effect.async(resume => {
    let running: Promise<A>
    try { running = start() } catch (error) { resume(Effect.fail(error)); return }
    void running.then(value => resume(Effect.succeed(value)), error => resume(Effect.fail(error)))
    // Both authored work and narration retain their actual Promise on stop.
    return Effect.promise(async () => { await running })
  })

  // This adapter owns only a foreign timer. The fiber owns sequencing,
  // cancellation and recovery; no pending-timer registry stands beside it.
  const wait = (delayMs: number): Effect.Effect<void, unknown> => Effect.async(resume => {
    try {
      const timer = timers.setTimeout(() => {
        if (!scope.accepting) return
        nextTurn()
        resume(Effect.void)
      }, delayMs)
      schedulerBackoff.reset()
      turn.resolve()
      return Effect.sync(() => timers.clearTimeout(timer))
    } catch (error) { resume(Effect.fail(error)) }
  })
  // A throwing scheduler is narrated and retried on capped backoff, one
  // frame per attempt rather than a growing chain of recoveries.
  const schedule = (delayMs: number): Effect.Effect<void, unknown> => Effect.gen(function*() {
    while (scope.accepting) {
      const waited = yield* Effect.either(wait(delayMs))
      if (Either.isRight(waited)) return
      yield* owned(() => narrate(failureDetail(waited.left)))
      turn.resolve()
      yield* Effect.sleep(Math.min(schedulerBackoff.next(), Math.max(1, everyMs)))
    }
  })

  const run = (): Effect.Effect<number, unknown> => owned(async () => {
    try {
      await options.run(options.handle, options.contextProps())
      if (!scope.accepting) return everyMs
      failureBackoff.reset()
      await narrate(null)
      return everyMs
    } catch (error) {
      if (!scope.accepting) return everyMs
      await narrate(failureDetail(error))
      return failureBackoff.next()
    }
  })
  const launch = (deferred: boolean) => {
    if (started || !scope.accepting) return
    started = true
    nextTurn()
    scope.runFork(Effect.gen(function*() {
      if (deferred) yield* schedule(0)
      while (scope.accepting) {
        const delay = yield* run()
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
