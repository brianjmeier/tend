/**
 * The daemon's one injected clock seam. Every owner that arms a timer takes
 * a `Timers` so a test can drive time by hand; the daemon passes `realTimers`.
 * Declared once here — a second `setTimeout`/`clearTimeout` pair anywhere
 * else is a copy, not a seam.
 */

export type Timers = {
  setTimeout(callback: () => void, delayMs: number): unknown
  clearTimeout(handle: unknown): void
}

export const realTimers: Timers = {
  setTimeout: (callback, delayMs) => setTimeout(callback, delayMs),
  clearTimeout: (handle) => clearTimeout(handle as Parameters<typeof clearTimeout>[0]),
}
