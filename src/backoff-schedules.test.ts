import { describe, expect, test } from "bun:test"

import { Duration, Effect, Schedule } from "effect"

import {
  backoffFrom,
  cappedExponential,
  convergenceBackoff,
  loopFailureBackoff,
  scheduleFrom,
  schedulerRetryBackoff,
  startPollBackoff,
} from "./backoff-schedules"

describe("backoff-schedules", () => {
  test("the Schedule face and the sync seam produce the same delays", async () => {
    const policy = cappedExponential(100, 2, 2_000)
    const driver = Effect.runSync(Schedule.driver(scheduleFrom(policy)))
    const seam = backoffFrom(policy)
    for (let step = 0; step < 6; step += 1) {
      const fromSchedule = Effect.runSync(
        Effect.either(driver.next(undefined)),
      )
      expect(fromSchedule._tag).toBe("Right")
      if (fromSchedule._tag === "Right") {
        expect(Duration.toMillis(fromSchedule.right)).toBe(seam.next())
      }
    }
  })

  test("peek without commit repeats; commit spends the step", () => {
    const backoff = convergenceBackoff()
    expect(backoff.peek()).toBe(100)
    expect(backoff.peek()).toBe(100)
    backoff.commit()
    expect(backoff.peek()).toBe(200)
    expect(backoff.next()).toBe(200)
    expect(backoff.peek()).toBe(400)
    backoff.reset()
    expect(backoff.peek()).toBe(100)
  })

  test("every named policy caps its growth", () => {
    const held = (backoff: ReturnType<typeof convergenceBackoff>) => {
      const seen: number[] = []
      for (let i = 0; i < 12; i += 1) seen.push(backoff.next())
      return seen
    }
    expect(held(convergenceBackoff()).at(-1)).toBe(2_000)
    expect(held(startPollBackoff()).at(-1)).toBe(500)
    expect(held(schedulerRetryBackoff()).at(-1)).toBe(30_000)
    expect(held(loopFailureBackoff(1_000)).at(-1)).toBe(300_000)
    /* A fast loop's ceiling is its own cadence, not the five-minute cap. */
    expect(held(loopFailureBackoff(600_000)).at(-1)).toBe(600_000)
  })
})
