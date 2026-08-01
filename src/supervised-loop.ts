import { Cause, Duration, Effect, Either } from "effect"

/**
 * The loop a watcher actually wants, so that authors stop writing the one that
 * hides.
 *
 * Every polling context in this repo used to be spelled the same way:
 *
 *   run(poll.pipe(Effect.catchAll(() => Effect.void), Effect.repeat(spaced)))
 *
 * and that `catchAll` is not laziness. `toolkit.run` tears a context down when
 * its work fails, which is right for a bug and wrong for weather — a rate
 * limit, a network blip, a token that expired an hour ago. Faced with "one bad
 * poll kills the context", every author picks the same escape, and the cost is
 * that nothing is ever visible again: the region says "Watching" while nothing
 * has been watched since Tuesday.
 *
 * So the shape is offered here instead of left to be reinvented. A pass that
 * fails is weather: counted, backed off, reported. A pass that *dies* is a
 * bug: it goes straight up, kills the run, and the region says so with the
 * label in front of it. `giveUpAfter` is the third answer — weather that never
 * clears is not weather, and the run should die.
 *
 * Health is in memory and only in memory. A restart is an honest fresh start;
 * a persisted "failing ×7" would be a claim about a process that no longer
 * exists.
 */
export interface SupervisedLoopHealth {
  /**
   * How many passes in a row have failed. Zero the moment one succeeds, and
   * zero before the first failure — so `> 0` is exactly "something is wrong
   * right now".
   */
  readonly consecutiveFailures: number
  /**
   * The most recent failure's typed error, exactly as the pass failed with.
   * Absent while healthy. Present so a status line can say *why* without every
   * author rebuilding the tracking to find out.
   */
  readonly error?: unknown
}

export interface SupervisedLoopOptions {
  /** How long to wait between passes while everything is fine. */
  readonly interval: Duration.DurationInput
  /**
   * Called when the health *changes*, and only then — wire it straight to
   * `setPresentation`. Two failures in a row are two reports (the count moved);
   * two successes in a row are one (it did not). Its own failures are
   * swallowed: a status update that cannot be delivered is not a reason to
   * stop watching the thing the status is about.
   */
  readonly report?: (
    health: SupervisedLoopHealth,
  ) => Effect.Effect<unknown, unknown>
  /**
   * Stop pretending after this many consecutive failures and fail the run with
   * the last error, which puts the loop's own label and that error's first
   * line on the region. Omitted means keep trying forever, which is the right
   * default for a poll whose world comes back.
   */
  readonly giveUpAfter?: number
}

/**
 * Doubling, and then two ceilings and a floor.
 *
 * The first failure waits the plain interval — one bad poll is not evidence of
 * anything, and making the user wait double for it buys nothing. From there it
 * doubles: 1×, 2×, 4×, 8×. The 8× ceiling keeps a fast poll from drifting into
 * silence, the five-minute ceiling keeps a slow one from drifting into hours,
 * and the floor is what stops the five-minute ceiling from *speeding up* a poll
 * whose interval was already longer than that.
 *
 * No knobs. A context that needs a different curve has a different problem, and
 * a policy argument here would be four more decisions every author has to make
 * before they can watch anything.
 */
const MAXIMUM_BACKOFF_MILLIS = 5 * 60 * 1000

const backoffMillis = (
  intervalMillis: number,
  consecutiveFailures: number,
): number =>
  consecutiveFailures <= 1
    ? intervalMillis
    : Math.max(
        intervalMillis,
        Math.min(
          intervalMillis * 2 ** (consecutiveFailures - 1),
          intervalMillis * 8,
          MAXIMUM_BACKOFF_MILLIS,
        ),
      )

/**
 * Runs `pass` forever, `interval` apart, surviving failures and reporting them.
 *
 * Never completes normally. It ends one of two ways: interrupted, when the
 * context's scope closes, or failed, when `giveUpAfter` is reached or the pass
 * dies of a defect.
 */
export const supervisedLoop = <A, E, R>(
  pass: Effect.Effect<A, E, R>,
  { giveUpAfter, interval, report }: SupervisedLoopOptions,
): Effect.Effect<never, E, R> =>
  Effect.suspend(() => {
    // Per execution, not per definition: an effect is a value and may be run
    // more than once, and a second run inheriting the first one's failure count
    // would back off for a reason that already went away.
    const intervalMillis = Duration.toMillis(Duration.decode(interval))
    let consecutiveFailures = 0
    let reported: number | undefined
    const announce = (
      health: SupervisedLoopHealth,
    ): Effect.Effect<void> =>
      report === undefined || reported === health.consecutiveFailures
        ? Effect.void
        : Effect.suspend(() => {
            reported = health.consecutiveFailures
            return report(health)
          }).pipe(
            Effect.catchAllCause((cause) =>
              // Interruption is the scope closing, and swallowing it here
              // would leave the loop running past the context that owns it.
              // The cast is what `isInterruptedOnly` just proved: a cause with
              // no Fail node in it carries no error to name.
              Cause.isInterruptedOnly(cause)
                ? Effect.failCause(cause as Cause.Cause<never>)
                : Effect.void,
            ),
            Effect.asVoid,
          )

    return Effect.gen(function* () {
      while (true) {
        // `either` catches the typed failure and nothing else. A defect walks
        // straight through — a bug is not weather, and retrying it forever
        // would be the mute death this whole module exists to end.
        const outcome = yield* Effect.either(pass)
        if (Either.isRight(outcome)) {
          consecutiveFailures = 0
          yield* announce({ consecutiveFailures: 0 })
          yield* Effect.sleep(Duration.millis(intervalMillis))
          continue
        }
        consecutiveFailures += 1
        const error = outcome.left
        yield* announce({ consecutiveFailures, error })
        if (giveUpAfter !== undefined && consecutiveFailures >= giveUpAfter) {
          return yield* Effect.fail(error)
        }
        yield* Effect.sleep(
          Duration.millis(backoffMillis(intervalMillis, consecutiveFailures)),
        )
      }
    })
  })
