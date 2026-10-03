/** Timers for surface delays and minimum stays, bound by the renderer root. */

import { createContext, useContext } from "react"

import { realClock, realTimers, type Clock, type Timers } from "../../protocol/src/timers"

export type KitTimers = Clock & Timers

export const hostTimers: KitTimers = { ...realClock, ...realTimers }

export const TimersContext = createContext<KitTimers | null>(null)

export const useTimers = (): KitTimers => {
  const timers = useContext(TimersContext)
  if (timers === null) throw new Error("TimersContext.Provider is required at the renderer root.")
  return timers
}
