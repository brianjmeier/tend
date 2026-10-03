import { cappedExponentialDelay } from "../../../../packages/protocol/src/backoff"

export type DelayStep<State> = (
  state: State,
) => readonly [State, number]

export type DelayPolicy<State> = {
  readonly initialState: State
  readonly step: DelayStep<State>
}

export type Backoff = {
  peek(): number
  commit(): void
  next(): number
  reset(): void
}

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

export const cappedExponential = (
  baseMs: number,
  factor: number,
  capMs: number,
): DelayPolicy<number> => ({
  initialState: 0,
  step: (exponent) => [exponent + 1, cappedExponentialDelay(exponent, baseMs, factor, capMs)],
})

export const CONVERGENCE_BACKOFF_CAP_MS = 15_000
export const convergenceBackoff = (): Backoff =>
  backoffFrom(cappedExponential(100, 2, CONVERGENCE_BACKOFF_CAP_MS))

export const startPollBackoff = (): Backoff =>
  backoffFrom(cappedExponential(25, 2, 500))

export const schedulerRetryBackoff = (): Backoff =>
  backoffFrom(cappedExponential(1_000, 2, 30_000))

export const loopFailureBackoff = (everyMs: number): Backoff =>
  backoffFrom(
    cappedExponential(everyMs * 2, 2, Math.max(5 * 60_000, everyMs)),
  )
