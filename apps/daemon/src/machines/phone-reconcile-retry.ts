import type { Timers } from "../runtime/timers"

export const PHONE_RECONCILE_RETRY_STEPS_MS = [5_000, 15_000, 60_000, 300_000] as const

export type PhoneReconcileRetry<Outcome> = Readonly<{
  trigger(): void
  cancel(): void
  stop(): void
}>

/** A failed phone reconcile retries on its own backoff; every trigger runs at
 * once and starts the backoff over, and a settled success ends it. */
export const createPhoneReconcileRetry = <Outcome>(input: {
  readonly timers: Timers
  readonly reconcile: () => Promise<Outcome>
  readonly report: (error: unknown) => void
  readonly settled: (outcome: Outcome, failedAttempts: number) => void
}): PhoneReconcileRetry<Outcome> => {
  let failures = 0
  let failedSinceSettled = 0
  let timer: unknown
  let watched: Promise<Outcome> | undefined
  let stopped = false
  const cancel = (): void => {
    if (timer === undefined) return
    input.timers.clearTimeout(timer)
    timer = undefined
  }
  const arm = (): void => {
    if (stopped) return
    const delay = PHONE_RECONCILE_RETRY_STEPS_MS[Math.min(failures, PHONE_RECONCILE_RETRY_STEPS_MS.length - 1)]!
    failures += 1
    timer = input.timers.setTimeout(() => {
      timer = undefined
      attempt().catch(input.report)
    }, delay)
  }
  const attempt = (): Promise<Outcome> => {
    cancel()
    const current = input.reconcile()
    if (watched === current) return current
    watched = current
    current.then(
      outcome => {
        if (watched !== current) return
        watched = undefined
        failures = 0
        const failedAttempts = failedSinceSettled
        failedSinceSettled = 0
        input.settled(outcome, failedAttempts)
      },
      () => { if (watched === current) { watched = undefined; failedSinceSettled += 1; arm() } },
    )
    return current
  }
  return {
    trigger: () => {
      failures = 0
      attempt().catch(input.report)
    },
    cancel: () => {
      failures = 0
      cancel()
    },
    stop: () => {
      stopped = true
      cancel()
    },
  }
}
