import type { Clock } from "./timers"

const BEAT_MS = 250
const BLOCKED_MS = 1_000
const NAMED_HOLDERS = 5

export type MainThreadWatch = {
  during<T>(operation: string, work: () => Promise<T>): Promise<T>
  stop(): void
}

export const UNWATCHED: MainThreadWatch = { during: (_operation, work) => work(), stop: () => {} }

const holdersLine = (held: ReadonlyMap<string, number>): string => {
  const named = [...held]
    .map(([operation, ms]) => [operation, Math.round(ms)] as const)
    .filter(([, ms]) => ms >= 1)
    .sort((left, right) => right[1] - left[1])
    .slice(0, NAMED_HOLDERS)
  if (named.length === 0) return "no named operation"
  return named.map(([operation, ms]) => `${operation} (${ms} ms)`).join(", ")
}

export const watchMainThread = (options: {
  clock: Clock
  warn: (line: string) => void
  hottestFrame: () => string | null
}): MainThreadWatch => {
  const { clock, warn, hottestFrame } = options
  let held = new Map<string, number>()
  let handle: unknown
  let stopped = false
  const arm = (armedAt: number) => {
    handle = clock.setTimeout(() => {
      if (stopped) return
      const now = clock.now()
      const blockedMs = Math.round(now - armedAt - BEAT_MS)
      const frame = hottestFrame()
      if (blockedMs > BLOCKED_MS) {
        const hottest = frame === null ? "" : `; the hottest frame was ${frame}`
        warn(`[tend] the main thread was blocked for ${blockedMs} ms while ${holdersLine(held)} ran${hottest}.`)
      }
      held = new Map()
      arm(now)
    }, BEAT_MS)
  }
  arm(clock.now())
  return {
    during: async (operation, work) => {
      const started = clock.now()
      let pending: ReturnType<typeof work>
      try { pending = work() }
      finally { held.set(operation, (held.get(operation) ?? 0) + clock.now() - started) }
      return pending
    },
    stop: () => {
      stopped = true
      clock.clearTimeout(handle)
    },
  }
}
