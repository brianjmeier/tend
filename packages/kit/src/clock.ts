
import { createContext, useContext } from "react"

import { realClock, type Clock } from "../../protocol/src/clock"

export type KitTimers = Clock

export const hostTimers = realClock

export const TimersContext = createContext<KitTimers | null>(null)

export const useTimers = (): KitTimers => {
  const timers = useContext(TimersContext)
  if (timers === null) throw new Error("TimersContext.Provider is required at the renderer root.")
  return timers
}
