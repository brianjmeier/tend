import {
  Duration,
  Effect,
  Schedule,
  ScheduleDecision,
  ScheduleInterval,
} from "effect"

/**
 * The daemon's named backoff policies, stated once and consumed two ways:
 * as a real `Effect.Schedule` (for Effect-side composition and retries)
 * and through the tiny synchronous `Backoff` seam (for the plain-async
 * state machines that own their own structure — timer chains, narrated
 * conditions, abortable pauses — and whose tests pin the exact delays).
 *
 * The two faces share one step function: the seam is not a reimplementation
 * of the policy, it is the policy. `peek`/`commit` exist because a pause
 * may be cancelled mid-wait without spending its step, and `reset` returns
 * to the first delay after a success, exactly as the hand-rolled counters
 * did.
 */

/** One step of a delay policy: state in, next state and delay out. */
export type DelayStep<State> = (
  state: State,
) => readonly [State, number]

export type DelayPolicy<State> = {
  readonly initialState: State
  readonly step: DelayStep<State>
}

export type Backoff = {
  /** The pending delay in milliseconds, without spending the step. */
  peek(): number
  /** Spend the pending step; the next `peek` computes the following delay. */
  commit(): void
  /** Take the pending delay and spend the step in one motion. */
  next(): number
  /** Return to the first delay — a success forgets its failures. */
  reset(): void
}

/** Consume a policy synchronously. Exhaustion repeats the last delay —
 *  every policy here is unbounded growth under a value cap, so exhaustion
 *  is defensive rather than a state a machine should stall on. */
export const backoffFrom = <State>(
  policy: DelayPolicy<State>,
): Backoff => {
  let state = policy.initialState
  let pending: number | undefined
  let lastDelay = 0
  const compute = (): number => {
    if (pending !== undefined) return pending
    const [next, delayMs] = policy.step(state)
    state = next
    lastDelay = delayMs
    pending = delayMs
    return pending
  }
  return {
    peek: compute,
    commit: () => {
      pending = undefined
    },
    next: () => {
      const delay = compute()
      pending = undefined
      return delay
    },
    reset: () => {
      state = policy.initialState
      pending = undefined
      lastDelay = 0
    },
  }
}

/** The same policy as a real Schedule with Duration outputs — the face
 *  Effect.retry and friends consume. The continuation interval starts at
 *  now + delay: that start is what a driver waits for, so the policy's
 *  delay is the wait, not merely its output. */
export const scheduleFrom = <State>(
  policy: DelayPolicy<State>,
): Schedule.Schedule<Duration.Duration> =>
  Schedule.makeWithState<State, unknown, Duration.Duration>(
    policy.initialState,
    (now, _input, state) =>
      Effect.sync(() => {
        const [next, delayMs] = policy.step(state)
        return [
          next,
          Duration.millis(delayMs),
          ScheduleDecision.continueWith(
            /* The interval's start is what a driver waits for; a zero-width
               interval wedges Effect.retry's sleep computation, so the
               window is one millisecond wide. */
            ScheduleInterval.make(now + delayMs, now + delayMs + 1),
          ),
        ]
      }),
  )

/** Capped exponential growth: `base·factorⁿ`, never past `capMs`. */
export const cappedExponential = (
  baseMs: number,
  factor: number,
  capMs: number,
): DelayPolicy<number> => ({
  initialState: 0,
  step: (exponent) => {
    const delay = Math.min(baseMs * factor ** exponent, capMs)
    return [exponent + 1, delay]
  },
})

/** A machine's convergence pause: 100ms doubling, held at 15s — long
 *  enough that an IAP tunnel or a VPN rebuilding underneath gets one clean
 *  wait rather than a thrash of reconnecting states. */
export const CONVERGENCE_BACKOFF_CAP_MS = 15_000
export const convergenceBackoff = (): Backoff =>
  backoffFrom(cappedExponential(100, 2, CONVERGENCE_BACKOFF_CAP_MS))

/** A starting daemon's health polls: 25ms doubling, held at 500ms. */
export const startPollBackoff = (): Backoff =>
  backoffFrom(cappedExponential(25, 2, 500))

/** A failed scheduler tick's recovery: 1s doubling, held at 30s. */
export const schedulerRetryBackoff = (): Backoff =>
  backoffFrom(cappedExponential(1_000, 2, 30_000))

/** A failing loop's next wait: `2×everyMs`, then 4×…, held at five minutes
 *  or `everyMs`, whichever is larger — the §6 cap, so a fast loop is not
 *  punished with a slower ceiling than its own cadence. */
export const loopFailureBackoff = (everyMs: number): Backoff =>
  backoffFrom(
    cappedExponential(everyMs * 2, 2, Math.max(5 * 60_000, everyMs)),
  )
