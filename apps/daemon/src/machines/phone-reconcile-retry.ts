import type { Timers } from "../runtime/timers"

export const PHONE_RECONCILE_RETRY_STEPS_MS = [5_000, 15_000, 60_000, 300_000] as const

export type PhoneReconcileRetry<Outcome> = Readonly<{
  run(): Promise<Outcome>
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
  readonly settled: () => void
}): PhoneReconcileRetry<Outcome> => {
  let failures = 0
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
      () => { if (watched === current) { watched = undefined; failures = 0; input.settled() } },
      () => { if (watched === current) { watched = undefined; arm() } },
    )
    return current
  }
  return {
    run: () => {
      failures = 0
      return attempt()
    },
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
