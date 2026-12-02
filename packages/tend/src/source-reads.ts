import type { Json, TimedRead } from "../../protocol/src/index"
import { stampOf } from "../../world/src/index"

export const LONGEST_WAIT_MS = 30 * 60_000

export const AGAIN_GAP_MS = 5_000

const RESTS = Symbol.for("tend.rests")

export const resting = (until: number, why: string): Error => Object.assign(new Error(why), { [RESTS]: until })

export const restsOf = (error: unknown): number | null => {
  if (!(error instanceof Error)) return null
  const until = (error as Error & { readonly [RESTS]?: unknown })[RESTS]
  return typeof until === "number" ? until : null
}

export type ReadOutcome = { readonly kind: "read"; readonly value: Json } | { readonly kind: "failed"; readonly why: string; readonly rests: number | null }

export type HeldRead = { readonly read: TimedRead; readonly failures: number; readonly tried: number; readonly rests: number | null }

export type Again = { readonly kind: "read" } | { readonly kind: "resting"; readonly until: number } | { readonly kind: "soon"; readonly tried: number }

const failedSince = (was: TimedRead | null, now: number): string => (was === null || was.kind === "read" ? stampOf(now) : was.since)

const failedAfter = (was: TimedRead | null, why: string, rests: string | null, now: number): TimedRead => {
  const since = failedSince(was, now)
  if (was === null || was.kind === "failed") return { kind: "failed", why, since, rests }
  return { kind: "kept", value: was.value, at: was.at, why, since, rests }
}

export const heldAfter = (was: HeldRead | null, outcome: ReadOutcome, now: number): HeldRead => {
  if (outcome.kind === "read") return { read: { kind: "read", value: outcome.value, at: stampOf(now) }, failures: 0, tried: now, rests: null }
  const rests = outcome.rests === null ? null : stampOf(outcome.rests)
  return { read: failedAfter(was?.read ?? null, outcome.why, rests, now), failures: (was?.failures ?? 0) + 1, tried: now, rests: outcome.rests }
}

export const nextReadAt = (held: HeldRead | null, every: number, last: number): number => {
  const failures = held?.failures ?? 0
  const waited = Math.min(every * 2 ** failures, Math.max(LONGEST_WAIT_MS, every))
  return Math.max(last + waited, held?.rests ?? last)
}

export const mayReadAgain = (held: HeldRead | null, now: number): Again => {
  if (held === null) return { kind: "read" }
  if (held.rests !== null && held.rests > now) return { kind: "resting", until: held.rests }
  if (now - held.tried < AGAIN_GAP_MS) return { kind: "soon", tried: held.tried }
  return { kind: "read" }
}
