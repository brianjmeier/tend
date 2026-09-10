import { cappedExponentialDelay } from "../../../../packages/protocol/src/backoff"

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

/** Capped exponential growth: `base·factorⁿ`, never past `capMs`. */
export const cappedExponential = (
  baseMs: number,
  factor: number,
  capMs: number,
): DelayPolicy<number> => ({
  initialState: 0,
  step: (exponent) => [exponent + 1, cappedExponentialDelay(exponent, baseMs, factor, capMs)],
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
