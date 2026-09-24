/** A clock a test drives by hand: the one injected `Timers` seam, with the
 *  pending waits visible and fast-forwarded on demand. No timer mocks, no
 *  patched globals — an owner under test was handed this object. */
import type { Timers } from "../../runtime/timers"

export type ManualTimers = {
  readonly timers: Timers
  /** The delays still pending, relative to now, earliest first. */
  pending(): number[]
  /** Fast-forward to the earliest pending wait and run it. */
  fire(): boolean
  /** Fast-forward by `ms`, running every wait that falls due, in order. */
  advance(ms: number): void
  /** The manual clock's reading. */
  now(): number
  /** Resolves once the pending waits satisfy `test` — checked now and each
   *  time a wait is scheduled, cleared or run: the clock's own events, never
   *  real time. An owner under test schedules its waits from a fiber, a
   *  tick after the call that asked for them; this is how a test hears it. */
  whenPending(test: (pending: number[]) => boolean): Promise<void>
}

export const manualTimers = (): ManualTimers => {
  const pending = new Map<number, { at: number; callback: () => void }>()
  let next = 1
  let now = 0
  const due = () => [...pending.entries()].sort((a, b) => a[1].at - b[1].at || a[0] - b[0])
  const relative = () => due().map(([, entry]) => entry.at - now)
  const watchers = new Set<{ test: (pending: number[]) => boolean; resolve: () => void }>()
  const changed = () => {
    for (const watcher of [...watchers]) {
      if (watcher.test(relative())) { watchers.delete(watcher); watcher.resolve() }
    }
  }
  const run = (handle: number, entry: { at: number; callback: () => void }) => {
    pending.delete(handle)
    now = Math.max(now, entry.at)
    entry.callback()
    changed()
  }
  return {
    timers: {
      setTimeout: (callback, delayMs) => {
        const handle = next++
        pending.set(handle, { at: now + Math.max(0, delayMs), callback })
        changed()
        return handle
      },
      clearTimeout: (handle) => { if (pending.delete(handle as number)) changed() },
    },
    pending: relative,
    fire: () => {
      const [first] = due()
      if (first === undefined) return false
      run(first[0], first[1])
      return true
    },
    advance: (ms) => {
      const until = now + ms
      for (;;) {
        const [first] = due()
        if (first === undefined || first[1].at > until) break
        run(first[0], first[1])
      }
      now = until
    },
    now: () => now,
    whenPending: (test) => {
      if (test(relative())) return Promise.resolve()
      return new Promise<void>((resolve) => { watchers.add({ test, resolve }) })
    },
  }
}

/** Waits for `promise` by fast-forwarding the manual clock whenever the
 *  real world has nothing left to say: each round lets IO land, then fires
 *  the earliest pending wait. Real time passes only in the small pauses
 *  that let a signalled process actually die. */
export const driven = async <T>(clock: ManualTimers, promise: Promise<T>, options?: { pauseMs?: number; rounds?: number }): Promise<T> => {
  let settled = false
  const observed = promise.then(value => { settled = true; return value }, error => { settled = true; throw error })
  void observed.catch(() => {})
  const rounds = options?.rounds ?? 2_000
  for (let round = 0; round < rounds && !settled; round += 1) {
    await Bun.sleep(options?.pauseMs ?? 5)
    if (!settled) clock.fire()
  }
  if (!settled) throw new Error("The driven promise did not settle within its rounds.")
  return observed
}
