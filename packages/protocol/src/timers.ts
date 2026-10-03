import type { Clock } from "./clock"
export type { Clock } from "./clock"

export type Timers = {
  setTimeout(callback: () => void, delayMs: number): unknown
  clearTimeout(handle: unknown): void
}

export const realTimers: Timers = {
  setTimeout: (callback, delayMs) => setTimeout(callback, delayMs),
  clearTimeout: (handle) => clearTimeout(handle as Parameters<typeof clearTimeout>[0]),
}

export const realClock: Clock = {
  ...realTimers,
  now: () => Date.now(),
}
