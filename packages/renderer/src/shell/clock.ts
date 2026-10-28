
import { createContext, useContext, useSyncExternalStore } from "react"

import type { Timers } from "../../../protocol/src/timers"

export type ClockTimers = Timers

export const MINUTE_MS = 60_000

export type Clock = {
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
    for (const listener of [...listeners]) listener()
  }
  const arm = () => {
    if (listeners.size === 0 || handle !== undefined) return
    handle = timers.setTimeout(tick, period)
  }
  return {
    now: () => stamp,
    subscribe: (listener) => {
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

export const useNow = (): number => {
  const clock = useContext(ClockContext)
  if (clock === null) throw new Error("ClockContext.Provider is required at the renderer root.")
  return useSyncExternalStore(clock.subscribe, clock.now, clock.now)
}

export const ViewerZoneContext = createContext<string>(Intl.DateTimeFormat().resolvedOptions().timeZone)

export const useViewerZone = (): string => useContext(ViewerZoneContext)
