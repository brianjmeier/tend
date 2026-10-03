import type { Clock } from "./clock"
import type { Timers } from "./timers"

export const SECOND = 1_000
export const MINUTE = 60 * SECOND
export const HOUR = 60 * MINUTE
export const DAY = 24 * HOUR
export const WEEK = 7 * DAY

export type TestClock = Clock & {
  readonly at: (offset: number) => number
  readonly wait: (ms: number, signal?: AbortSignal) => Promise<void>
  readonly timers: Timers
  advance(ms: number): Promise<void>
  next(): Promise<boolean>
  readonly armed: () => number
  readonly pending: () => number[]
  whenPending(predicate: (pending: number[]) => boolean): Promise<void>
}

type Armed = { readonly at: number; readonly order: number; readonly fire: () => void }

const yieldTurn = (): Promise<void> => new Promise((resolve) => setImmediate(resolve))

export const testClock = (options: {
  readonly startsAt: number
  readonly settle?: () => void | Promise<void>
}): TestClock => {
  const { startsAt } = options
  if (!Number.isFinite(startsAt)) throw new Error("A test clock needs a finite starting instant.")
  let now = startsAt
  let order = 0
  const settle = options.settle ?? yieldTurn
  const armed = new Map<number, Armed>()
  const pending = () => [...armed.values()].map((entry) => entry.at - now).sort((a, b) => a - b)
  const watchers = new Set<{ predicate: (pending: number[]) => boolean; resolve: () => void }>()
  const changed = () => {
    for (const watcher of [...watchers]) {
      if (watcher.predicate(pending())) {
        watchers.delete(watcher)
        watcher.resolve()
      }
    }
  }

  const delayOf = (ms: number): number => (Number.isFinite(ms) && ms > 0 ? ms : 0)

  const earliest = (): [number, Armed] | undefined => {
    let found: [number, Armed] | undefined
    for (const entry of armed) {
      if (found === undefined || entry[1].at < found[1].at
        || (entry[1].at === found[1].at && entry[1].order < found[1].order)) found = entry
    }
    return found
  }

  const fire = ([handle, entry]: [number, Armed]): void | Promise<void> => {
    armed.delete(handle)
    now = Math.max(now, entry.at)
    entry.fire()
    changed()
    return settle()
  }

  const timers: Timers = {
    setTimeout: (callback, delayMs) => {
      const handle = ++order
      armed.set(handle, { at: now + delayOf(delayMs), order: handle, fire: callback })
      changed()
      return handle
    },
    clearTimeout: (handle) => {
      if (typeof handle === "number" && armed.delete(handle)) changed()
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
    ...timers,
    now: () => now,
    at: (offset) => startsAt + offset,
    wait,
    timers,
    advance: (ms) => {
      const target = now + delayOf(ms)
      const drain = (): Promise<void> => {
        for (;;) {
          const due = earliest()
          if (due === undefined || due[1].at > target) break
          const settling = fire(due)
          if (settling !== undefined) return settling.then(drain)
        }
        now = target
        changed()
        return Promise.resolve()
      }
      try { return drain() }
      catch (error) { return Promise.reject(error) }
    },
    next: async () => {
      const due = earliest()
      if (due === undefined) return false
      await fire(due)
      return true
    },
    armed: () => armed.size,
    pending,
    whenPending: (predicate) => {
      if (predicate(pending())) return Promise.resolve()
      return new Promise<void>((resolve) => { watchers.add({ predicate, resolve }) })
    },
  }
}
