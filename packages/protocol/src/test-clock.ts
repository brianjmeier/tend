
import type { Timers } from "./timers"

export type TestClock = {
  readonly now: () => number
  readonly wait: (ms: number, signal?: AbortSignal) => Promise<void>
  readonly timers: Timers
  advance(ms: number): Promise<void>
  next(): Promise<boolean>
  readonly armed: () => number
  readonly pending: () => number[]
}

type Armed = { readonly at: number; readonly order: number; readonly fire: () => void }

const yieldTurn = (): Promise<void> => new Promise((resolve) => setImmediate(resolve))

export const testClock = (options: {
  readonly now?: number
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
