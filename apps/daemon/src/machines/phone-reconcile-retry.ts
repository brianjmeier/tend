import { stateKeyOf } from "../runtime/report"
import type { Timers } from "../runtime/timers"
import { failureDetail } from "./machine-failures"

export const PHONE_RECONCILE_RETRY_STEPS_MS = [5_000, 15_000, 60_000, 300_000] as const
export const PHONE_PENDING_REMINDER_MS = 30 * 60_000

export type PhoneReconcileRetry<Outcome> = Readonly<{
  trigger(): void
  reconnected(): void
  cancel(): void
  stop(): void
}>

export type PhonePending = Readonly<{ failedAttempts: number; pendingMs: number }>

const durationWords = (ms: number): string => {
  const minutes = Math.floor(ms / 60_000)
  if (minutes < 1) return `${Math.floor(ms / 1_000)} s`
  if (minutes < 60) return `${minutes} min`
  const hours = Math.floor(minutes / 60)
  if (minutes % 60 === 0) return `${hours} h`
  return `${hours} h ${minutes % 60} min`
}

export const describePhonePending = (machineId: string, pending: PhonePending): string => {
  const heading = `[tend] phone access for "${machineId}" remains pending`
  if (pending.failedAttempts <= 1) return `${heading}:`
  return `${heading} after ${pending.failedAttempts} failed attempts over ${durationWords(pending.pendingMs)}:`
}

/** A failed phone reconcile retries on its own backoff, and a settled success
 * ends it. A trigger is a real change (an activation, a grant, a lease): it
 * runs at once and starts the backoff over, as does a failure with another
 * refusal than the last. A reconnect is not a change: while a failure stands it
 * leaves the backoff to run, so a reconcile that cuts the client off cannot
 * re-arm itself through the reconnect it causes. */
export const createPhoneReconcileRetry = <Outcome>(input: {
  readonly timers: Timers
  readonly now: () => number
  readonly reconcile: () => Promise<Outcome>
  readonly report: (error: unknown, pending: PhonePending) => void
  readonly settled: (outcome: Outcome, failedAttempts: number) => void
}): PhoneReconcileRetry<Outcome> => {
  let failures = 0
  let lastRefusal: string | undefined
  let failedSinceSettled = 0
  let pendingSince: number | undefined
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
      attempt()
    }, delay)
  }
  const failed = (error: unknown): void => {
    const refusal = stateKeyOf(failureDetail(error))
    if (lastRefusal !== undefined && refusal !== lastRefusal) failures = 0
    lastRefusal = refusal
    const at = input.now()
    pendingSince ??= at
    failedSinceSettled += 1
    input.report(error, { failedAttempts: failedSinceSettled, pendingMs: at - pendingSince })
    arm()
  }
  const attempt = (): void => {
    cancel()
    const current = input.reconcile()
    if (watched === current) return
    watched = current
    current.then(
      outcome => {
        if (watched !== current) return
        watched = undefined
        failures = 0
        lastRefusal = undefined
        pendingSince = undefined
        const failedAttempts = failedSinceSettled
        failedSinceSettled = 0
        input.settled(outcome, failedAttempts)
      },
      error => {
        if (watched !== current) return
        watched = undefined
        failed(error)
      },
    )
  }
  return {
    trigger: () => {
      failures = 0
      attempt()
    },
    reconnected: () => {
      if (timer !== undefined || watched !== undefined) return
      attempt()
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
