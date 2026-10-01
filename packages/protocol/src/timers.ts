/**
 * The one injected clock seam, shared by the daemon, the relay and the
 * phone's TypeScript. Every owner that arms a timer takes a `Timers` so a
 * test can drive time by hand; production passes `realTimers`. Declared
 * once here — `apps/daemon/src/runtime/timers.ts` re-exports it, and a
 * second `setTimeout`/`clearTimeout` pair anywhere else is a copy, not a
 * seam. Imports nothing.
 */

export type Timers = {
  setTimeout(callback: () => void, delayMs: number): unknown
  clearTimeout(handle: unknown): void
}

export const realTimers: Timers = {
  setTimeout: (callback, delayMs) => setTimeout(callback, delayMs),
  clearTimeout: (handle) => clearTimeout(handle as Parameters<typeof clearTimeout>[0]),
}

/** The reading beside the waits: what an owner calls "now", in epoch
 *  milliseconds. A test hands it the clock it turns by hand. */
export type Clock = {
  now(): number
}

export const realClock: Clock = {
  now: () => Date.now(),
}
