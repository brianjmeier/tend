import type { Clock } from "./timers"

const BEAT_MS = 250
const BLOCKED_MS = 1_000

export type MainThreadWatch = {
  during<T>(operation: string, work: () => Promise<T>): Promise<T>
  stop(): void
}

export const UNWATCHED: MainThreadWatch = { during: (_operation, work) => work(), stop: () => {} }

export const watchMainThread = (options: { clock: Clock; warn: (line: string) => void }): MainThreadWatch => {
  const { clock, warn } = options
  const running = new Map<number, string>()
  let ranSinceBeat = new Set<string>()
  let nextId = 0
  let handle: unknown
  let stopped = false
  const arm = (armedAt: number) => {
    handle = clock.setTimeout(() => {
      if (stopped) return
      const now = clock.now()
      const blockedMs = now - armedAt - BEAT_MS
      if (blockedMs > BLOCKED_MS) {
        const names = ranSinceBeat.size === 0 ? "no named operation" : [...ranSinceBeat].join(", ")
        warn(`[tend] the main thread was blocked for ${blockedMs} ms while ${names} ran.`)
      }
      ranSinceBeat = new Set(running.values())
      arm(now)
    }, BEAT_MS)
  }
  arm(clock.now())
  return {
    during: async (operation, work) => {
      const id = nextId++
      running.set(id, operation)
      ranSinceBeat.add(operation)
      try { return await work() }
      finally { running.delete(id) }
    },
    stop: () => {
      stopped = true
      clock.clearTimeout(handle)
    },
  }
}
