import { expect, test } from "bun:test"

import { testClock } from "../../packages/protocol/src/test-clock"
import { AlarmTimers, type AlarmStorage } from "./route-alarm"

const recordingStorage = () => {
  const alarms: Array<number | null> = []
  const storage: AlarmStorage = {
    setAlarm: async (at) => { alarms.push(at) },
    deleteAlarm: async () => { alarms.push(null) },
  }
  return { storage, alarms }
}

test("an alarm after a wake sweeps the routes even when none of this instance's timers is due", async () => {
  const clock = testClock({ startsAt: 0 })
  const { storage } = recordingStorage()
  const sweeps: number[] = []
  const timers = new AlarmTimers(storage, clock.now, () => { sweeps.push(clock.now()) }, () => {})
  timers.setTimeout(() => {}, 30_000)
  await timers.alarm()
  expect(sweeps).toEqual([0])
})

test("each schedule reaches storage in order, and a failed one is reported rather than dropped", async () => {
  const clock = testClock({ startsAt: 0 })
  const { storage, alarms } = recordingStorage()
  const failures: string[] = []
  const timers = new AlarmTimers({
    setAlarm: async (at) => { if (at === 5_000) throw new Error("storage is gone"); await storage.setAlarm(at) },
    deleteAlarm: storage.deleteAlarm,
  }, clock.now, () => {}, (error) => { failures.push(error instanceof Error ? error.message : String(error)) })
  const late = timers.setTimeout(() => {}, 10_000)
  timers.setTimeout(() => {}, 5_000)
  timers.clearTimeout(late)
  await timers.settled()
  expect(alarms).toEqual([10_000])
  expect(failures).toEqual(["storage is gone", "storage is gone"])
})
