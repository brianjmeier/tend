
import { everyWorkerOf, type DayWorkerFeed } from "../lib/day-worker-feed"
import type { DoubleClaimBook, DoubleRetirement } from "./claims"


const doublesOf = (book: DoubleClaimBook): Map<string, string> => new Map([
  ...(book.doubleSessions ?? []).map((entry) => [entry.doubleId, entry.workerId] as const),
  ...book.claims.flatMap((claim) => (claim.doubleId === undefined ? [] : [[claim.doubleId, claim.sessionId] as const])),
  ...book.decisions.map((decision) => [decision.doubleId, decision.workerId] as const),
])

const isWorkerRetired = (book: DoubleClaimBook, feed: DayWorkerFeed, workerId: string): boolean => {
  const slots = new Set(book.claims.filter((claim) => claim.sessionId === workerId).map((claim) => claim.slot))
  if ([...slots].some((slot) => book.retiredSlots.includes(slot))) return true
  if (feed.status !== "fresh") return false
  return everyWorkerOf(feed.workers).some((fact) => fact.sessionId === workerId && fact.lifecycle === "retired")
}

const isEveryWindowClosed = (book: DoubleClaimBook, workerId: string): boolean =>
  book.claims.filter((claim) => claim.sessionId === workerId)
    .every((claim) => book.closedEpochs.some((entry) => entry.workerId === workerId && entry.epoch === claim.epoch))

const isEveryAnswerReviewed = (book: DoubleClaimBook, doubleId: string, answered: ReadonlySet<string>): boolean =>
  book.claims.filter((claim) => claim.doubleId === doubleId && answered.has(claim.id)).every((claim) => book.reviewed.includes(claim.id))

export const retiringDoublesOf = (book: DoubleClaimBook, feed: DayWorkerFeed, answered: ReadonlySet<string>): { doubleId: string; workerId: string }[] => {
  const retired = new Set((book.retiredDoubles ?? []).map((entry) => entry.doubleId))
  return [...doublesOf(book)]
    .filter(([doubleId, workerId]) => !retired.has(doubleId) && isWorkerRetired(book, feed, workerId) && isEveryWindowClosed(book, workerId) && isEveryAnswerReviewed(book, doubleId, answered))
    .map(([doubleId, workerId]) => ({ doubleId, workerId }))
}

export const markDoubleRetired = (book: DoubleClaimBook, retirement: DoubleRetirement): DoubleClaimBook =>
  (book.retiredDoubles ?? []).some((entry) => entry.doubleId === retirement.doubleId) ? book : { ...book, retiredDoubles: [...(book.retiredDoubles ?? []), retirement] }
