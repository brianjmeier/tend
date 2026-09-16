/**
 * The one controllable clock for tests, beside the one injected seam
 * (`timers.ts`). An owner takes `now: () => number`, `wait: (ms, signal)`
 * or a `Timers` and defaults to the wall clock in production; a test hands
 * it this clock instead and moves time by hand. Nothing here touches a
 * global: no timer mock, no patched `setTimeout`, no system time. Time
 * moves only through `advance`, and a `wait` or an armed timer settles the
 * moment `now` reaches its deadline — so a suite that used to sleep through
 * a heartbeat, a grace or a close bound now just says how far to go.
 *
 * Between fires the clock yields one turn of the event loop, so a
 * callback's own follow-up — a re-armed heartbeat, the continuation after
 * an awaited `wait` — is armed before the next deadline is looked for and
 * fires inside the same `advance` when it falls within it. Imports nothing
 * but the seam's type.
 */

import type { Timers } from "./timers"

export type TestClock = {
  /** The instant, in milliseconds; moves only through `advance`. */
  readonly now: () => number
  /** Resolves once `now` has reached `now() + ms`; rejects with the
   *  signal's reason if it aborts first. The shape owners take as their
   *  injected `wait`. A non-positive or non-finite delay is due on the
   *  next `advance`, like `setTimeout(fn, 0)`. */
  readonly wait: (ms: number, signal?: AbortSignal) => Promise<void>
  /** The seam: a `setTimeout` that fires from `advance`, never on its own. */
  readonly timers: Timers
  /** Move `now` forward by `ms`, firing every timer whose deadline falls
   *  within, earliest first (ties in arming order). Ends with `now` at the
   *  target even when nothing was armed. */
  advance(ms: number): Promise<void>
  /** Jump to the earliest deadline and fire it; `false` when nothing is
   *  armed. */
  next(): Promise<boolean>
  /** How many timers (and waits) are armed. */
  readonly armed: () => number
  /** Each armed deadline as a delay from `now`, earliest first. */
  readonly pending: () => number[]
}

type Armed = { readonly at: number; readonly order: number; readonly fire: () => void }

/** One turn of the event loop: enough for a callback's promise chain to
 *  run and arm what it arms next. */
const yieldTurn = (): Promise<void> => new Promise((resolve) => setImmediate(resolve))

export const testClock = (options: {
  /** Where `now` starts; zero unless a test needs wall-clock-shaped stamps. */
  readonly now?: number
  /** What the clock awaits between fires; one event-loop turn unless given. */
  readonly settle?: () => Promise<void>
} = {}): TestClock => {
  let now = options.now ?? 0
  let order = 0
  const settle = options.settle ?? yieldTurn
  const armed = new Map<number, Armed>()

  const delayOf = (ms: number): number => (Number.isFinite(ms) && ms > 0 ? ms : 0)

  const earliest = (): [number, Armed] | undefined => {
    let found: [number, Armed] | undefined
    for (const entry of armed) {
      if (found === undefined || entry[1].at < found[1].at
        || (entry[1].at === found[1].at && entry[1].order < found[1].order)) found = entry
    }
    return found
  }

  const fire = async ([handle, entry]: [number, Armed]): Promise<void> => {
    armed.delete(handle)
    now = Math.max(now, entry.at)
    entry.fire()
    await settle()
  }

  const timers: Timers = {
    setTimeout: (callback, delayMs) => {
      const handle = ++order
      armed.set(handle, { at: now + delayOf(delayMs), order: handle, fire: callback })
      return handle
    },
    clearTimeout: (handle) => {
      if (typeof handle === "number") armed.delete(handle)
    },
  }

  const wait = (ms: number, signal?: AbortSignal): Promise<void> =>
    new Promise<void>((resolve, reject) => {
      if (signal?.aborted) {
        reject(signal.reason)
        return
      }
      const onAbort = () => {
        timers.clearTimeout(handle)
        reject(signal!.reason)
      }
      const handle = timers.setTimeout(() => {
        signal?.removeEventListener("abort", onAbort)
        resolve()
      }, ms)
      signal?.addEventListener("abort", onAbort, { once: true })
    })

  return {
    now: () => now,
    wait,
    timers,
    advance: async (ms) => {
      const target = now + delayOf(ms)
      for (;;) {
        const due = earliest()
        if (due === undefined || due[1].at > target) break
        await fire(due)
      }
      now = target
    },
    next: async () => {
      const due = earliest()
      if (due === undefined) return false
      await fire(due)
      return true
    },
    armed: () => armed.size,
    pending: () => [...armed.values()].map((entry) => entry.at - now).sort((a, b) => a - b),
  }
}
