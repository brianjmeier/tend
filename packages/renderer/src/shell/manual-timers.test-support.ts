import type { Timers } from "../../../protocol/src/timers"

export type ManualTimers = {
  readonly timers: Timers
  readonly now: () => number
  readonly pending: () => number[]
  readonly fire: () => Promise<void>
}

export const manualTimers = (
  settle: () => Promise<unknown> = async () => {},
): ManualTimers => {
  const pending = new Map<
    number,
    { readonly at: number; readonly callback: () => void }
  >()
  let next = 1
  let now = 0
  return {
    timers: {
      setTimeout: (callback, ms) => {
        const handle = next++
        pending.set(handle, { at: now + ms, callback })
        return handle
      },
      clearTimeout: (handle) => {
        pending.delete(handle as number)
      },
    },
    now: () => now,
    pending: () => [...pending.values()].map((entry) => entry.at - now),
    fire: async () => {
      const [handle, entry] = [...pending.entries()].sort(
        (a, b) => a[1].at - b[1].at,
      )[0] ?? [undefined, undefined]
      if (handle === undefined || entry === undefined) return
      pending.delete(handle)
      now = entry.at
      entry.callback()
      await settle()
    },
  }
}
