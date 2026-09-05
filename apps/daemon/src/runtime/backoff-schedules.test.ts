import { describe, expect, setDefaultTimeout, test } from "bun:test"

import { Duration, Effect, Schedule } from "effect"

import {
  backoffFrom,
  cappedExponential,
  CONVERGENCE_BACKOFF_CAP_MS,
  convergenceBackoff,
  loopFailureBackoff,
  scheduleFrom,
  schedulerRetryBackoff,
  startPollBackoff,
} from "./backoff-schedules"

/* The Schedule face genuinely sleeps between steps; the tests wait on it. */
setDefaultTimeout(15_000)

describe("backoff-schedules", () => {
  test("the Schedule face and the sync seam produce the same delays", async () => {
    const policy = cappedExponential(100, 2, 2_000)
    const driver = Effect.runSync(Schedule.driver(scheduleFrom(policy)))
    const seam = backoffFrom(policy)
    for (let step = 0; step < 3; step += 1) {
      const fromSchedule = await Effect.runPromise(
        Effect.either(driver.next(undefined)),
      )
      expect(fromSchedule._tag).toBe("Right")
      if (fromSchedule._tag === "Right") {
        expect(Duration.toMillis(fromSchedule.right)).toBe(seam.next())
      }
    }
  })

  test("the Schedule face delays an Effect.retry by the policy's delays", async () => {
    const policy = cappedExponential(100, 2, 2_000)
    let attempts = 0
    const startedAt = Date.now()
    const outcome = await Effect.runPromise(
      Effect.retry(
        Effect.gen(function* () {
          attempts += 1
          return yield* Effect.fail("boom")
        }),
        { schedule: scheduleFrom(policy), times: 3 },
      ).pipe(Effect.orElseSucceed(() => "gave up")),
    )
    const elapsed = Date.now() - startedAt
    expect(outcome).toBe("gave up")
    expect(attempts).toBe(4)
    /* Three waits of 100 + 200 + 400 between the four attempts. */
    expect(elapsed).toBeGreaterThanOrEqual(690)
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
    expect(held(convergenceBackoff()).at(-1)).toBe(CONVERGENCE_BACKOFF_CAP_MS)
    expect(held(startPollBackoff()).at(-1)).toBe(500)
    expect(held(schedulerRetryBackoff()).at(-1)).toBe(30_000)
    expect(held(loopFailureBackoff(1_000)).at(-1)).toBe(300_000)
    /* A fast loop's ceiling is its own cadence, not the five-minute cap. */
    expect(held(loopFailureBackoff(600_000)).at(-1)).toBe(600_000)
  })
})
