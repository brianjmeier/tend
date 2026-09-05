/** Timers as the home link and the doors around it take them — the system's
 *  by default, a manual clock under test. Pure. */
export type HomeLinkTimers = {
  setTimeout(callback: () => void, ms: number): unknown
  clearTimeout(handle: unknown): void
}

export const systemHomeLinkTimers: HomeLinkTimers = {
  setTimeout: (callback, ms) => setTimeout(callback, ms),
  clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
}
