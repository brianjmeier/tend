import type { Timers } from "../../runtime/timers"

export type ManualTimers = {
  readonly timers: Timers
  pending(): number[]
  fire(): boolean
  advance(ms: number): void
  now(): number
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
