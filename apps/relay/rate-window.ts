/** One bounded in-memory attempt window, shared by relay control surfaces. */

export type RateWindow = {
  consume(key: string): boolean
}

export type AsyncRateWindow = {
  consume(key: string): boolean | Promise<boolean>
}

export const createRateWindow = (options: {
  readonly limit: number
  readonly windowMs: number
  readonly now: () => number
}): RateWindow => {
  const attemptsByKey = new Map<string, number[]>()
  return {
    consume: (key) => {
      const at = options.now()
      const recent = (attemptsByKey.get(key) ?? []).filter(
        (stamp) => at - stamp < options.windowMs,
      )
      for (const [other, attempts] of attemptsByKey) {
        if (
          other !== key &&
          at - (attempts.at(-1) ?? at) >= options.windowMs
        ) {
          attemptsByKey.delete(other)
        }
      }
      if (recent.length >= options.limit) {
        attemptsByKey.set(key, recent)
        return true
      }
      recent.push(at)
      attemptsByKey.set(key, recent)
      return false
    },
  }
}
