import { expect, test } from "bun:test"
import {
  Clock,
  Effect,
  Exit,
  Fiber,
  TestClock,
  TestContext,
  type Cause,
} from "effect"
import { supervisedLoop, type SupervisedLoopHealth } from "./supervised-loop"

/**
 * Every test here runs on `TestClock`. A supervised loop is mostly a schedule,
 * and a schedule tested against wall-clock time is a test that either sleeps
 * for eight minutes or asserts nothing about the eight minutes it skipped. The
 * clock moves when a test says it moves, so "the fourth failure waited 80
 * seconds" is an assertion rather than a hope.
 */
const runOnTestClock = <A, E>(effect: Effect.Effect<A, E, never>) =>
  Effect.runPromise(
    Effect.provide(effect, TestContext.TestContext) as Effect.Effect<A, E>,
  )

/** When each pass ran, in seconds since the loop started. */
const secondsSinceStart = (stamps: readonly number[]): readonly number[] =>
  stamps.map((stamp) => (stamp - (stamps[0] ?? 0)) / 1000)

const stampInto = (stamps: number[]) =>
  Effect.flatMap(Clock.currentTimeMillis, (now) =>
    Effect.sync(() => {
      stamps.push(now)
    }),
  )

test("a healthy loop runs one pass per interval, and not one more", async () => {
  const stamps: number[] = []

  await runOnTestClock(
    Effect.gen(function* () {
      const fiber = yield* Effect.fork(
        supervisedLoop(stampInto(stamps), { interval: "30 seconds" }),
      )
      yield* TestClock.adjust("0 millis")
      // The first pass runs on arrival. A watcher that waited one interval
      // before looking would be blind for exactly as long as it is patient.
      expect(secondsSinceStart(stamps)).toEqual([0])

      yield* TestClock.adjust("29 seconds")
      expect(stamps).toHaveLength(1)

      yield* TestClock.adjust("1 second")
      yield* TestClock.adjust("30 seconds")
      expect(secondsSinceStart(stamps)).toEqual([0, 30, 60])

      yield* Fiber.interrupt(fiber)
    }),
  )
})

test("consecutive failures double the wait, and stop doubling at eight intervals", async () => {
  const stamps: number[] = []

  await runOnTestClock(
    Effect.gen(function* () {
      const fiber = yield* Effect.fork(
        supervisedLoop(
          stampInto(stamps).pipe(
            Effect.zipRight(Effect.fail(new Error("rate limited"))),
          ),
          { interval: "10 seconds" },
        ),
      )
      yield* TestClock.adjust("0 millis")
      yield* TestClock.adjust("240 seconds")

      // 10, then 20, then 40, then 80 — and 80 again, because eight intervals
      // is where the doubling stops. A poll that drifts past that is not
      // backing off any more, it is gone.
      expect(secondsSinceStart(stamps)).toEqual([0, 10, 30, 70, 150, 230])

      yield* Fiber.interrupt(fiber)
    }),
  )
})

test("a slow poll's backoff stops at five minutes, well before eight intervals", async () => {
  const stamps: number[] = []

  await runOnTestClock(
    Effect.gen(function* () {
      const fiber = yield* Effect.fork(
        supervisedLoop(
          stampInto(stamps).pipe(Effect.zipRight(Effect.fail("no"))),
          { interval: "2 minutes" },
        ),
      )
      yield* TestClock.adjust("0 millis")
      yield* TestClock.adjust("20 minutes")

      // Eight intervals would be sixteen minutes. Five is the ceiling, so the
      // gaps go 2min, 4min, then 5min for as long as it keeps failing.
      expect(secondsSinceStart(stamps)).toEqual([0, 120, 360, 660, 960])

      yield* Fiber.interrupt(fiber)
    }),
  )
})

test("a poll slower than the five-minute ceiling is never sped up by it", async () => {
  const stamps: number[] = []

  await runOnTestClock(
    Effect.gen(function* () {
      const fiber = yield* Effect.fork(
        supervisedLoop(
          stampInto(stamps).pipe(Effect.zipRight(Effect.fail("no"))),
          { interval: "10 minutes" },
        ),
      )
      yield* TestClock.adjust("0 millis")
      yield* TestClock.adjust("30 minutes")

      // The ceiling is a ceiling, not a schedule. An author who asked to be
      // left alone for ten minutes is not visited every five because the poll
      // started failing.
      expect(secondsSinceStart(stamps)).toEqual([0, 600, 1200, 1800])

      yield* Fiber.interrupt(fiber)
    }),
  )
})

test("a success resets the count, so the next failure waits one interval again", async () => {
  const stamps: number[] = []
  const outcomes = [false, false, false, true, false]
  let attempt = 0

  await runOnTestClock(
    Effect.gen(function* () {
      const fiber = yield* Effect.fork(
        supervisedLoop(
          stampInto(stamps).pipe(
            Effect.zipRight(
              Effect.suspend(() =>
                outcomes[attempt++] === true
                  ? Effect.void
                  : Effect.fail(new Error("still down")),
              ),
            ),
          ),
          { interval: "10 seconds" },
        ),
      )
      yield* TestClock.adjust("0 millis")
      yield* TestClock.adjust("90 seconds")

      // 10, 20, 40 while failing; then the success is followed by a plain
      // interval, and the failure after it starts over at one.
      expect(secondsSinceStart(stamps)).toEqual([0, 10, 30, 70, 80, 90])

      yield* Fiber.interrupt(fiber)
    }),
  )
})

test("report fires on every change of health and never twice on the same one", async () => {
  const reports: SupervisedLoopHealth[] = []
  const outcomes = [true, true, false, false, true, true]
  let attempt = 0

  await runOnTestClock(
    Effect.gen(function* () {
      const fiber = yield* Effect.fork(
        supervisedLoop(
          Effect.suspend(() =>
            outcomes[attempt++] !== false
              ? Effect.void
              : Effect.fail(new Error(`down ${attempt}`)),
          ),
          {
            interval: "10 seconds",
            report: (health) =>
              Effect.sync(() => {
                reports.push(health)
              }),
          },
        ),
      )
      yield* TestClock.adjust("0 millis")
      yield* TestClock.adjust("200 seconds")

      // Six passes, four reports: healthy, ×1, ×2, healthy. The second good
      // poll in a row says nothing, which is the whole point — a status that
      // rewrites itself every interval is a status nobody reads.
      expect(reports.map(({ consecutiveFailures }) => consecutiveFailures)).toEqual(
        [0, 1, 2, 0],
      )
      // The failing reports carry the failure that caused them; the healthy
      // ones carry nothing to explain.
      expect(reports.map(({ error }) => (error as Error | undefined)?.message)).toEqual(
        [undefined, "down 3", "down 4", undefined],
      )

      yield* Fiber.interrupt(fiber)
    }),
  )
})

test("a report that fails does not stop the watching it was reporting on", async () => {
  const stamps: number[] = []
  let reportCalls = 0

  await runOnTestClock(
    Effect.gen(function* () {
      const fiber = yield* Effect.fork(
        supervisedLoop(stampInto(stamps), {
          interval: "10 seconds",
          report: () =>
            Effect.sync(() => {
              reportCalls += 1
            }).pipe(
              Effect.zipRight(Effect.fail(new Error("the canvas is gone"))),
            ),
        }),
      )
      yield* TestClock.adjust("0 millis")
      yield* TestClock.adjust("30 seconds")

      // One report, because health never changed — and four passes, because
      // the report failing is not the poll failing. A status update that
      // cannot be delivered is not a reason to stop watching the thing the
      // status was about.
      expect(reportCalls).toBe(1)
      expect(secondsSinceStart(stamps)).toEqual([0, 10, 20, 30])

      yield* Fiber.interrupt(fiber)
    }),
  )
})

test("a report that dies is survived too, because the poll is the job", async () => {
  const stamps: number[] = []

  await runOnTestClock(
    Effect.gen(function* () {
      const fiber = yield* Effect.fork(
        supervisedLoop(stampInto(stamps), {
          interval: "10 seconds",
          report: () => Effect.dieMessage("setPresentation threw"),
        }),
      )
      yield* TestClock.adjust("0 millis")
      yield* TestClock.adjust("20 seconds")

      expect(secondsSinceStart(stamps)).toEqual([0, 10, 20])

      yield* Fiber.interrupt(fiber)
    }),
  )
})

test("a defect in the pass escapes immediately, unretried and unslept", async () => {
  const stamps: number[] = []

  const exit = await runOnTestClock(
    Effect.gen(function* () {
      const fiber = yield* Effect.fork(
        supervisedLoop(
          stampInto(stamps).pipe(
            Effect.zipRight(Effect.dieMessage("cursors.json is a directory")),
          ),
          { interval: "10 seconds" },
        ),
      )
      yield* TestClock.adjust("0 millis")
      yield* TestClock.adjust("600 seconds")
      return yield* Fiber.await(fiber)
    }),
  )

  // A bug is not weather. The loop backs off a failed poll forever and does
  // not back off a defect once — the region says "stopped unexpectedly"
  // because it did.
  expect(stamps).toHaveLength(1)
  expect(Exit.isFailure(exit)).toBe(true)
  const failure = exit as Exit.Failure<never, never>
  expect(String(failure.cause)).toContain("cursors.json is a directory")
})

test("giveUpAfter fails the run with the last error, not the first", async () => {
  let attempt = 0

  const exit = await runOnTestClock(
    Effect.gen(function* () {
      const fiber = yield* Effect.fork(
        supervisedLoop(
          Effect.suspend(() =>
            Effect.fail(new Error(`attempt ${(attempt += 1)} failed`)),
          ),
          { interval: "10 seconds", giveUpAfter: 3 },
        ),
      )
      yield* TestClock.adjust("0 millis")
      yield* TestClock.adjust("600 seconds")
      return yield* Fiber.await(fiber)
    }),
  )

  expect(attempt).toBe(3)
  expect(Exit.isFailure(exit)).toBe(true)
  const cause = (exit as Exit.Failure<never, Error>).cause as Cause.Cause<Error>
  expect(String(cause)).toContain("attempt 3 failed")
  // Weather that never clears is not weather. The run dies so that core can
  // put the label and that sentence on the region, which is the one thing a
  // `catchAll(() => Effect.void)` could never do.
  expect(String(cause)).not.toContain("attempt 2 failed")
})

test("giveUpAfter reports the failure it gives up on before it goes", async () => {
  const reports: number[] = []

  await runOnTestClock(
    Effect.gen(function* () {
      const fiber = yield* Effect.fork(
        supervisedLoop(Effect.fail(new Error("gone")), {
          interval: "10 seconds",
          giveUpAfter: 2,
          report: ({ consecutiveFailures }) =>
            Effect.sync(() => {
              reports.push(consecutiveFailures)
            }),
        }),
      )
      yield* TestClock.adjust("0 millis")
      yield* TestClock.adjust("600 seconds")
      yield* Fiber.await(fiber)
    }),
  )

  expect(reports).toEqual([1, 2])
})

test("interrupting the loop stops it where it sleeps, and it stays stopped", async () => {
  const stamps: number[] = []

  const exit = await runOnTestClock(
    Effect.gen(function* () {
      const fiber = yield* Effect.fork(
        supervisedLoop(stampInto(stamps), { interval: "10 seconds" }),
      )
      yield* TestClock.adjust("0 millis")
      yield* TestClock.adjust("10 seconds")
      const stopped = yield* Fiber.interrupt(fiber)
      yield* TestClock.adjust("600 seconds")
      return stopped
    }),
  )

  // The context's scope closing is how a watcher is meant to end, so it must
  // not look like a failure — `toolkit.run` reads an interrupted exit as a
  // clean stop and anything else as the context dying.
  expect(Exit.isInterrupted(exit)).toBe(true)
  expect(secondsSinceStart(stamps)).toEqual([0, 10])
})
