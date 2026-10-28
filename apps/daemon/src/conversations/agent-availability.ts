import { RATE_LIMITED_WINDOW, SIGNED_OUT_WINDOW } from "../../../../packages/tend/src/handle"
import type { AgentChoice } from "../../../../packages/tend/src/index"
import type { CredentialAvailability } from "../../../../packages/tend/src/program-accounts"
import { isSameAccount, type ExhaustionLedger } from "./agent-policy"

export const RATE_LIMIT_HOLD_MS = 5 * 60_000

export const RESET_GRACE_MS = 10 * 60_000

export const UNMEASURED_HOLD_MS = 5 * 60 * 60 * 1000

const MINUTE_MS = 60_000
const DAY_MS = 24 * 60 * MINUTE_MS
const WINDOW_UNIT_MS = { minute: MINUTE_MS, hour: 60 * MINUTE_MS, day: DAY_MS } as const
const WINDOW_COUNT_WORDS: Readonly<Record<string, number>> = { five: 5, seven: 7 }

export const windowLengthOf = (window: string): number | undefined => {
  const match = /^([a-z]+|\d+)_(minute|hour|day)(?:_|$)/.exec(window)
  if (match === null) return undefined
  const [, countWord = "", unit = "minute"] = match
  const count = WINDOW_COUNT_WORDS[countWord] ?? Number(countWord)
  const isMeasured = Number.isSafeInteger(count) && count > 0
  return isMeasured ? count * WINDOW_UNIT_MS[unit as keyof typeof WINDOW_UNIT_MS] : undefined
}

export const SCHEDULED_AT = /^([01]\d|2[0-3]):([0-5]\d)$/

const wallClockIn = (zone: string) => {
  const format = new Intl.DateTimeFormat("en-US", {
    timeZone: zone, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric",
  })
  return (instant: number) => {
    const parts = Object.fromEntries(format.formatToParts(instant).map((part) => [part.type, part.value]))
    return { year: Number(parts.year), month: Number(parts.month), day: Number(parts.day), hour: Number(parts.hour), minute: Number(parts.minute), second: Number(parts.second) }
  }
}

const lastResetAtOrBefore = (rule: CredentialAvailability, nowMs: number): number => {
  const [, hour = "0", minute = "0"] = SCHEDULED_AT.exec(rule.at) ?? []
  const wall = wallClockIn(rule.zone)
  const offsetAt = (instant: number): number => {
    const local = wall(instant)
    return Date.UTC(local.year, local.month - 1, local.day, local.hour, local.minute, local.second) - Math.floor(instant / 1000) * 1000
  }
  const today = wall(nowMs)
  const resetOn = (dayStart: number): number => {
    const local = dayStart + Number(hour) * 60 * MINUTE_MS + Number(minute) * MINUTE_MS
    return local - offsetAt(local - offsetAt(local))
  }
  const todayStart = Date.UTC(today.year, today.month - 1, today.day)
  const reset = resetOn(todayStart)
  return reset <= nowMs ? reset : resetOn(todayStart - DAY_MS)
}

const nextResetAfter = (rule: CredentialAvailability, nowMs: number): number => {
  const last = lastResetAtOrBefore(rule, nowMs)
  return lastResetAtOrBefore(rule, last + DAY_MS + 2 * 60 * MINUTE_MS)
}

/** When one spent window on a credential frees: the reset the provider
 *  reported; else the credential's declared schedule for that window (a
 *  spend just after a reset is the reset not yet effective, so a short
 *  hold); else a rate limit's short hold; else a probe, a sign-in, or the
 *  window's own length. `null` is "a probe or a sign-in decides". */
export const markEndOf = (
  limit: { readonly window: string; readonly resetsAt?: string },
  nowMs: number,
  availability: readonly CredentialAvailability[],
  isProbed: boolean,
): string | null => {
  if (limit.window === SIGNED_OUT_WINDOW) return null
  if (limit.resetsAt !== undefined) return limit.resetsAt
  const shortHold = new Date(nowMs + RATE_LIMIT_HOLD_MS).toISOString()
  const rule = availability.find((candidate) => candidate.window === limit.window)
  if (rule !== undefined) {
    const isResetNotYetEffective = nowMs - lastResetAtOrBefore(rule, nowMs) < RESET_GRACE_MS
    return isResetNotYetEffective ? shortHold : new Date(nextResetAfter(rule, nowMs)).toISOString()
  }
  if (isProbed) return null
  if (limit.window === RATE_LIMITED_WINDOW) return shortHold
  return new Date(nowMs + (windowLengthOf(limit.window) ?? UNMEASURED_HOLD_MS)).toISOString()
}

/** When a credential is free again: the latest end among its marks, the
 *  ledger's own time when it has none, `null` when a probe or a sign-in
 *  decides. */
export const freeAt = (credential: { readonly program: string; readonly account?: string }, ledger: ExhaustionLedger): number | null => {
  const ends = ledger.marks.filter((mark) => isSameAccount(mark, credential)).map((mark) => mark.until === undefined ? null : Date.parse(mark.until))
  if (ends.includes(null)) return null
  return Math.max(ledger.at, ...(ends as number[]))
}

export const returnDueAt = (
  from: { readonly choice: AgentChoice; readonly resetsAt: string },
  ledger: ExhaustionLedger,
): number => Math.max(Date.parse(from.resetsAt), freeAt(from.choice, ledger) ?? Number.POSITIVE_INFINITY)
