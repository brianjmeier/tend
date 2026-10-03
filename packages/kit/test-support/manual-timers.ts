
import type { KitTimers } from "../src/clock"

export type ManualClock = {
  readonly timers: KitTimers
  readonly now: () => number
  readonly pending: () => number[]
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
