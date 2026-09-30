// retire.ts — when a double retires (needs-you rulings, 2026-09-30): only once its Worker retired, every window it served is closed, and every answer it gave in Catch up is marked Stands or Change. Until then it rests under Day in the sidebar, a witness he can open. Retiring archives the session and revokes any re-grant left; the claims, decisions, calls and handovers stay in the book. Pure. Imports nothing from Tend.

import type { DayWorkerFeed, DayWorkerLifecycleFact } from "../lib/day-worker-feed"
import type { DoubleClaimBook, DoubleRetirement } from "./claims"

const flattened = (facts: readonly DayWorkerLifecycleFact[]): DayWorkerLifecycleFact[] => facts.flatMap((fact) => [fact, ...flattened(fact.children)])

/** Each double Day ever assigned, with the one Worker it served. */
const doublesOf = (book: DoubleClaimBook): Map<string, string> => new Map([
  ...(book.doubleSessions ?? []).map((entry) => [entry.doubleId, entry.workerId] as const),
  ...book.claims.flatMap((claim) => (claim.doubleId === undefined ? [] : [[claim.doubleId, claim.sessionId] as const])),
  ...book.decisions.map((decision) => [decision.doubleId, decision.workerId] as const),
])

const isWorkerRetired = (book: DoubleClaimBook, feed: DayWorkerFeed, workerId: string): boolean => {
  const slots = new Set(book.claims.filter((claim) => claim.sessionId === workerId).map((claim) => claim.slot))
  if ([...slots].some((slot) => book.retiredSlots.includes(slot))) return true
  if (feed.status !== "fresh") return false
  return flattened(feed.workers).some((fact) => fact.sessionId === workerId && fact.lifecycle === "retired")
}

const isEveryWindowClosed = (book: DoubleClaimBook, workerId: string): boolean =>
  book.claims.filter((claim) => claim.sessionId === workerId)
    .every((claim) => book.closedEpochs.some((entry) => entry.workerId === workerId && entry.epoch === claim.epoch))

/** `answered` is the claims whose answer the daemon journal shows reached the worker; the double's own account never holds a double back. */
const isEveryAnswerReviewed = (book: DoubleClaimBook, doubleId: string, answered: ReadonlySet<string>): boolean =>
  book.claims.filter((claim) => claim.doubleId === doubleId && answered.has(claim.id)).every((claim) => book.reviewed.includes(claim.id))

/** The doubles to retire now, each once. */
export const retiringDoublesOf = (book: DoubleClaimBook, feed: DayWorkerFeed, answered: ReadonlySet<string>): { doubleId: string; workerId: string }[] => {
  const retired = new Set((book.retiredDoubles ?? []).map((entry) => entry.doubleId))
  return [...doublesOf(book)]
    .filter(([doubleId, workerId]) => !retired.has(doubleId) && isWorkerRetired(book, feed, workerId) && isEveryWindowClosed(book, workerId) && isEveryAnswerReviewed(book, doubleId, answered))
    .map(([doubleId, workerId]) => ({ doubleId, workerId }))
}

/** Saved once the session is archived and its re-grants revoked. */
export const markDoubleRetired = (book: DoubleClaimBook, retirement: DoubleRetirement): DoubleClaimBook =>
  (book.retiredDoubles ?? []).some((entry) => entry.doubleId === retirement.doubleId) ? book : { ...book, retiredDoubles: [...(book.retiredDoubles ?? []), retirement] }
