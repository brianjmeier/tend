import { testClock, type TestClock } from "../../protocol/src/test-clock"
import type { Clock } from "../../protocol/src/clock"

export type ManualClock = Pick<TestClock, "now" | "pending"> & {
  readonly timers: Clock
  readonly advance: (ms: number) => void
}

export const manualClock = (): ManualClock => {
  const clock = testClock({ startsAt: 0, settle: () => {} })
  return { ...clock, timers: clock, advance: (ms) => { void clock.advance(ms) } }
}
