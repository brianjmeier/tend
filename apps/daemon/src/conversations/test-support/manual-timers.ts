import { testClock, type TestClock } from "../../../../../packages/protocol/src/test-clock"

export type ManualTimers = TestClock
export const manualTimers = testClock

export const driven = async <T>(clock: TestClock, promise: Promise<T>): Promise<T> => {
  let settled = false
  const observed = promise.then(value => { settled = true; return value }, error => { settled = true; throw error })
  void observed.catch(() => {})
  while (!settled) {
    if (clock.armed() === 0) {
      await Promise.race([
        observed.then(() => {}, () => {}),
        clock.whenPending(pending => pending.length > 0),
      ])
    }
    if (!settled) await clock.next()
  }
  return observed
}
