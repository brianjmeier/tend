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
 * the canvas only hears about the loop when the loop has something to say.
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

/** The one line of a failure that fits on a frame; the fallback is the
 *  caller's own sentence, because "The loop failed." is wrong on an
 *  adapter's or an arrival's condition. */
export const clampDetail = (
  message: string,
  emptyFallback = "The loop failed.",
): string => {
  const line = message.split(/[\r\n]/, 1)[0]?.trim() ?? ""
  const bounded = line.length > 240 ? `${line.slice(0, 239)}…` : line
  return bounded.length === 0 ? emptyFallback : bounded
}

export type LoopHost = {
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

export const startLoopHost = (options: {
  contextId: string
  everyMs: number
  run: (tend: Tend, ctx: ContextProps) => Promise<void> | void
  handle: Tend
  writer: StateWriter
  contextProps: () => ContextProps
  timers?: Timers
}): LoopHost => {
  const { contextId, everyMs, writer } = options
  const timers = options.timers ?? realTimers
  let stopped = false
  let consecutiveFailures = 0
  let pendingTimer: unknown
  let currentRun: Promise<void> = Promise.resolve()

  /** The loop's own kind on the shared condition list — nobody else's. */
  const narrate = (failure: string | null) =>
    narrateCondition(
      writer,
      contextId,
      "loop-failing",
      failure,
      () => !stopped,
    )

  const schedule = (delayMs: number) => {
    if (stopped) return
    pendingTimer = timers.setTimeout(() => {
      runOnce()
    }, delayMs)
  }

  const runOnce = () => {
    currentRun = (async () => {
      try {
        await options.run(options.handle, options.contextProps())
        if (stopped) return
        consecutiveFailures = 0
        await narrate(null)
        schedule(everyMs)
      } catch (error) {
        if (stopped) return
        consecutiveFailures += 1
        const message = error instanceof Error ? error.message : String(error)
        await narrate(clampDetail(message))
        schedule(
          Math.min(
            everyMs * 2 ** consecutiveFailures,
            Math.max(BACKOFF_CAP_MS, everyMs),
          ),
        )
      }
    })()
  }

  runOnce()

  return {
    stop: () => {
      stopped = true
      timers.clearTimeout(pendingTimer)
      return currentRun
    },
    settled: () => currentRun,
  }
}
