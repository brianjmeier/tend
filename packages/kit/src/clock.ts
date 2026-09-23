/**
 * The kit's timers (REL-02): what a wait's delay, a suggestion's stand and
 * a region's reload backoff are scheduled on, and what "now" is read from
 * when a minimum stay is measured. The window's, unless a harness stands
 * another over the tree — a test hands in a manual one
 * (`test-support/manual-timers.ts`) and steps it by hand, so nothing in
 * the kit's tests waits on the wall clock or replaces the global timers.
 *
 * Time is injected, never faked: the same code runs on the window's timers
 * in the app and on the test's in the suite, and the product's delays keep
 * their values in both.
 */

import { createContext, useContext } from "react"

export type KitTimers = {
  /** The stamp a stay is measured against. */
  readonly now: () => number
  readonly setTimeout: (callback: () => void, ms: number) => unknown
  readonly clearTimeout: (handle: unknown) => void
}

/** The window's own. */
export const hostTimers: KitTimers = {
  now: () => Date.now(),
  setTimeout: (callback, ms) => setTimeout(callback, ms),
  clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
}

/** The timers the surfaces under it schedule on: the window's, unless a
 *  test (or a harness) stands another one over them. */
export const TimersContext = createContext<KitTimers>(hostTimers)

export const useTimers = (): KitTimers => useContext(TimersContext)
