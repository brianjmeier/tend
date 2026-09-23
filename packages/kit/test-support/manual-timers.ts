/**
 * A clock a test steps by hand, in the kit's own timer shape (`KitTimers`):
 * `advance(ms)` runs every callback due within the window, in order, each
 * at its own stamp — so a callback that arms the next timer sees it run in
 * the same window when it is due — and `now()` reads the stamp the last
 * callback ran at. Nothing here touches the global timers: a surface that
 * still schedules on the window is one this clock does not reach, and a
 * test that steps this clock and sees nothing move has found it.
 *
 * Step it inside `act` when React state moves on the tick:
 * `act(() => clock.advance(400))`.
 */

import type { KitTimers } from "../src/clock"

export type ManualClock = {
  readonly timers: KitTimers
  /** The stamp, ms since the clock was made. */
  readonly now: () => number
  /** How far off each armed timer is, soonest first. */
  readonly pending: () => number[]
  /** Move `ms` forward, running what comes due on the way. */
  readonly advance: (ms: number) => void
}

export const manualClock = (): ManualClock => {
  const armed = new Map<number, { readonly at: number; readonly callback: () => void }>()
  let next = 1
  let now = 0
  const due = (until: number) =>
    [...armed.entries()].filter(([, entry]) => entry.at <= until).sort((a, b) => a[1].at - b[1].at || a[0] - b[0])[0]
  return {
    timers: {
      now: () => now,
      setTimeout: (callback, ms) => {
        const handle = next++
        armed.set(handle, { at: now + Math.max(0, ms), callback })
        return handle
      },
      clearTimeout: (handle) => {
        armed.delete(handle as number)
      },
    },
    now: () => now,
    pending: () => [...armed.values()].map((entry) => entry.at - now).sort((a, b) => a - b),
    advance: (ms) => {
      const until = now + ms
      for (let soonest = due(until); soonest !== undefined; soonest = due(until)) {
        const [handle, entry] = soonest
        armed.delete(handle)
        now = entry.at
        entry.callback()
      }
      now = until
    },
  }
}
