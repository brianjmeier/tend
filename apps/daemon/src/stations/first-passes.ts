import type { Timers } from "../runtime/timers"

export const FIRST_PASS_STAGGER_MS = 2_000

export type FirstPasses = {
  turn(signal: AbortSignal, admitted: (release: () => void) => void): void
}

export const NOT_STAGGERED: FirstPasses = {
  turn: (_signal, admitted) => { admitted(() => {}) },
}

export const staggerFirstPasses = (timers: Timers, staggerMs = FIRST_PASS_STAGGER_MS): FirstPasses => {
  let running = false
  const waiting: Array<() => void> = []
  const next = (): void => {
    const admit = waiting.shift()
    if (admit === undefined) running = false
    else admit()
  }
  return {
    turn: (signal, admitted) => {
      const admit = (): void => {
        if (signal.aborted) {
          next()
          return
        }
        let released = false
        const release = (): void => {
          if (released) return
          released = true
          timers.clearTimeout(timer)
          signal.removeEventListener("abort", release)
          next()
        }
        const timer = timers.setTimeout(release, staggerMs)
        signal.addEventListener("abort", release, { once: true })
        admitted(release)
      }
      if (running) {
        waiting.push(admit)
        return
      }
      running = true
      admit()
    },
  }
}
