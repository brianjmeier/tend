import { createContext, useContext } from "react"

import type { Clock } from "../../../../packages/world/src/index"

export type Timers = Pick<Clock, "now" | "setTimeout" | "clearTimeout">

export const TimersContext = createContext<Timers | null>(null)

export const useTimers = (): Timers => {
  const timers = useContext(TimersContext)
  if (timers === null) throw new Error("The app's timers are handed in at its root.")
  return timers
}
