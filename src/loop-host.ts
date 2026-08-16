/**
 * Loop ownership (§6): Tend schedules `loop.run` on its `every`, and the
 * author writes none of this.
 *
 * The first run fires at activation; the next is scheduled `every` after a
 * run *completes* — the loop never overlaps itself, structurally: there is
 * no interval here, only a chain of one-shot timers each set by the
 * completion before it. A failure doubles the next wait (2×`every`, then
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

import { narrateCondition } from "./condition-narration"
import type { StateWriter } from "./state-writer"
import type { ContextProps, Tend } from "./tend/index"

export type Timers = {
  setTimeout(callback: () => void, delayMs: number): unknown
  clearTimeout(handle: unknown): void
}

export const realTimers: Timers = {
  setTimeout: (callback, delayMs) => setTimeout(callback, delayMs),
  clearTimeout: (handle) => clearTimeout(handle as Parameters<typeof clearTimeout>[0]),
}

const BACKOFF_CAP_MS = 5 * 60 * 1000
const SCHEDULER_RETRY_BASE_MS = 1_000
const SCHEDULER_RETRY_CAP_MS = 30_000

/** The one line of a failure that fits on a frame; the fallback is the
 *  caller's own sentence, because "The loop failed." is wrong on an
 *  adapter's or an arrival's condition. */
/** The one line a recorded detail may fill. Anything composing a message
 *  that must survive `clampDetail` whole budgets against this bound. */
export const MAXIMUM_DETAIL_LENGTH = 240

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
  let stopped = false
  let consecutiveFailures = 0
  let pendingTimer: unknown
  let schedulerRetryTimer: unknown
  let consecutiveSchedulerFailures = 0
  let currentRun: Promise<void> = Promise.resolve()
  let started = !options.deferFirstRun

  /** The loop's own kind on the shared condition list — nobody else's. */
  const narrate = (failure: string | null) =>
    narrateCondition(
      writer,
      contextId,
      "loop-failing",
      failure,
      () => !stopped,
    )

  /* An injected/native scheduler is an adapter boundary too. A throw here
     must never escape deferred start after an activation has published.
     Recovery rides one real, cancellable timer with capped backoff; it is
     neither recursive nor a hot microtask loop. */
  const schedule = async (delayMs: number): Promise<void> => {
    if (stopped) return
    try {
      pendingTimer = timers.setTimeout(() => {
        pendingTimer = undefined
        runOnce()
      }, delayMs)
      consecutiveSchedulerFailures = 0
    } catch (error) {
      pendingTimer = undefined
      consecutiveSchedulerFailures += 1
      await narrate(
        clampDetail(
          error instanceof Error ? error.message : String(error),
        ),
      )
      if (stopped) return
      const retryDelay = Math.min(
        SCHEDULER_RETRY_BASE_MS * 2 ** (consecutiveSchedulerFailures - 1),
        SCHEDULER_RETRY_CAP_MS,
      )
      schedulerRetryTimer = realTimers.setTimeout(() => {
        schedulerRetryTimer = undefined
        if (stopped) return
        currentRun = schedule(delayMs)
      }, Math.min(retryDelay, Math.max(1, everyMs)))
    }
  }

  const runOnce = () => {
    currentRun = (async () => {
      try {
        await options.run(options.handle, options.contextProps())
        if (stopped) return
        consecutiveFailures = 0
        await narrate(null)
        await schedule(everyMs)
      } catch (error) {
        if (stopped) return
        consecutiveFailures += 1
        const message = error instanceof Error ? error.message : String(error)
        await narrate(clampDetail(message))
        await schedule(
          Math.min(
            everyMs * 2 ** consecutiveFailures,
            Math.max(BACKOFF_CAP_MS, everyMs),
          ),
        )
      }
    })()
  }

  if (started) runOnce()

  return {
    start: () => {
      if (started || stopped) return
      started = true
      /* A zero-delay turn deliberately yields past the accepted reload's
         subscriber notification and receipt. User code never runs inside
         the publication handoff. */
      currentRun = schedule(0)
    },
    stop: async () => {
      stopped = true
      try {
        timers.clearTimeout(pendingTimer)
      } finally {
        realTimers.clearTimeout(schedulerRetryTimer)
      }
      await currentRun
    },
    settled: () => currentRun,
  }
}
