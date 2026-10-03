import type { Timers } from "./timers"

export type Clock = Timers & { now(): number }
export { realClock } from "./timers"
