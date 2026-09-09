/**
 * The shell's one ticking clock (ledger 210 #11, 11): every printed age is
 * `ageOf(iso, now)`, and `now` used to be read at render — so an idle board
 * kept saying '2m' until something else made it draw. One tick a minute,
 * one timer for the whole window (never one per row).
 *
 * Who reads it: the sidebar and the inbox subscribe through `useNow`; so do
 * the session pane's crumb, the default interior's rows and the subagent
 * rows in an open pane. An authored view never imports the shell, so the
 * same stamp reaches it as `now` on the kit's view runtime (`useNow` from
 * `tend/kit`), which is what `@ui/session-rows` prints its ages against.
 * A surface outside the shell's tree — a harness, a test — falls back to
 * this machine's clock, as it always did.
 *
 * The tick is armed only while something is listening, so a shell with no
 * ages on screen holds no timer at all.
 */

import { createContext, useContext, useSyncExternalStore } from "react"

/** The same shape the page client's ladder takes, so a test can hand the
 *  clock `manualTimers().timers` and step it by hand. */
export type ClockTimers = {
  readonly setTimeout: (callback: () => void, ms: number) => unknown
  readonly clearTimeout: (handle: unknown) => void
}

/** The age words change no faster than a minute (kit `ageOf`). */
export const MINUTE_MS = 60_000

export type Clock = {
  /** The stamp every age is read against; steady between ticks so React
   *  sees one snapshot per minute. */
  readonly now: () => number
  readonly subscribe: (listener: () => void) => () => void
}

const hostTimers: ClockTimers = {
  setTimeout: (callback, ms) => setTimeout(callback, ms),
  clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
}

export const makeMinuteClock = ({
  timers = hostTimers,
  read = () => Date.now(),
  period = MINUTE_MS,
}: {
  readonly timers?: ClockTimers
  readonly read?: () => number
  readonly period?: number
} = {}): Clock => {
  const listeners = new Set<() => void>()
  let stamp = read()
  let handle: unknown
  const tick = () => {
    handle = undefined
    stamp = read()
    arm()
    /* A copy: a listener may unsubscribe as it re-renders. */
    for (const listener of [...listeners]) listener()
  }
  const arm = () => {
    if (listeners.size === 0 || handle !== undefined) return
    handle = timers.setTimeout(tick, period)
  }
  return {
    now: () => stamp,
    subscribe: (listener) => {
      /* The first listener starts the minute, on a fresh stamp: a shell
         that stood idle for an hour prints today's ages at once. */
      if (listeners.size === 0) stamp = read()
      listeners.add(listener)
      arm()
      return () => {
        listeners.delete(listener)
        if (listeners.size > 0 || handle === undefined) return
        timers.clearTimeout(handle)
        handle = undefined
      }
    },
  }
}

/** The window's clock: one for the shell, shared by every age on screen. */
export const minuteClock: Clock = makeMinuteClock()

/** The clock the surfaces under it read: the window's, unless a test (or a
 *  harness) stands another one over them. */
export const ClockContext = createContext<Clock>(minuteClock)

/** The now the ages print against, re-read once a minute. */
export const useNow = (): number => {
  const clock = useContext(ClockContext)
  return useSyncExternalStore(clock.subscribe, clock.now, clock.now)
}
