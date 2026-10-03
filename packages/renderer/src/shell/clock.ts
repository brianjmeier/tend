/**
 * The shell's one ticking clock (ledger 210 #11, 11): every printed age is
 * `ageOf(iso, now)`, and `now` used to be read at render — so an idle board
 * kept saying '2m' until something else made it draw. One tick a minute,
 * one timer for the whole window (never one per row).
 *
 * Who reads it: the sidebar subscribes through `useNow`; so do the session
 * pane's crumb, the default interior's rows and the subagent rows in an
 * open pane. An authored view never imports the shell, so the
 * same stamp reaches it as `now` on the kit's view runtime (`useNow` from
 * `tend/kit`), which is what `@ui/session-rows` prints its ages against.
 *
 * The tick is armed only while something is listening, so a shell with no
 * ages on screen holds no timer at all.
 */

import { createContext, useContext, useSyncExternalStore } from "react"

import type { Timers } from "../../../protocol/src/timers"

export type ClockTimers = Timers

/** The age words change no faster than a minute (kit `ageOf`). */
export const MINUTE_MS = 60_000

export type Clock = {
  /** The stamp every age is read against; steady between ticks so React
   *  sees one snapshot per minute. */
  readonly now: () => number
  readonly subscribe: (listener: () => void) => () => void
}

export const makeMinuteClock = ({
  timers,
  read,
  period,
}: {
  readonly timers: ClockTimers
  readonly read: () => number
  readonly period: number
}): Clock => {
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

export const ClockContext = createContext<Clock | null>(null)

/** The now the ages print against, re-read once a minute. */
export const useNow = (): number => {
  const clock = useContext(ClockContext)
  if (clock === null) throw new Error("ClockContext.Provider is required at the renderer root.")
  return useSyncExternalStore(clock.subscribe, clock.now, clock.now)
}
