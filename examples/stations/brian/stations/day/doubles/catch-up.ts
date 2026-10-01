import type { GrantCallSummary } from "tend"

import type { DayWorkerFeed, DayWorkerLifecycleFact } from "../lib/day-worker-feed"
import type { DrawnCatchUp, DrawnCatchUpRow } from "../presentation"
import type { PlanningClock } from "../time"
import { isRecordedDecision, type DoubleClaimBook, type DoubleDecision, type DoubleReview, type DoubleSignal } from "./claims"
import { isSilent } from "./nudge"
import { ticketFilingOf, ticketWordsOf } from "./tickets"
import { executedAnswers, refusedAnswers, reviewOfCall, type DoubleDoors } from "./verification"

const workersIn = (workers: readonly DayWorkerLifecycleFact[]): DayWorkerLifecycleFact[] =>
  workers.flatMap((worker) => [worker, ...workersIn(worker.children)])

/** Each worker's title by its session, children too. */
export const workerTitlesOf = (feed: DayWorkerFeed): Map<string, string> =>
  new Map(workersIn(feed.workers).flatMap((worker) => worker.sessionId === null ? [] : [[worker.sessionId, worker.title] as const]))

const reachCost: Record<DrawnCatchUpRow["reach"], number> = { local: 0, shared: 1, product: 2, architecture: 3 }

const ageOf = (at: string, now: number): string => {
  const minutes = Math.max(0, Math.floor((now - Date.parse(at)) / 60_000))
  return minutes < 60 ? `${minutes}m` : `${Math.floor(minutes / 60)}h ${minutes % 60}m`
}

const isWritten = (words: string): boolean => words !== ""

/** What the row says was asked: the double's account of it, else what Workers showed when the call was judged, else only that the worker came to rest. */
const questionOf = (claim: DoubleSignal, decision: DoubleDecision | undefined, review: DoubleReview | undefined): string =>
  [decision?.question ?? "", review?.question ?? ""].find(isWritten) ?? `What ${claim.workerTitle} came to rest on`

type Seen = { claim: DoubleSignal; decision?: DoubleDecision; title: string; clock: PlanningClock; now: number }

const baseOf = ({ claim, decision, title, clock, now }: Seen, at: string, review: DoubleReview | undefined): Omit<DrawnCatchUpRow, "state" | "answer" | "reason"> => {
  const doubleId = decision?.doubleId ?? claim.doubleId
  return {
  id: claim.id, workerId: claim.sessionId, workerTitle: title, window: claim.epoch,
  ...(doubleId === undefined ? {} : { doubleId }),
  ...(review?.checkerId === undefined ? {} : { checkerId: review.checkerId }),
  timeLabel: clock.timeOf(Date.parse(at)), ageLabel: ageOf(at, now),
  question: questionOf(claim, decision, review), undo: decision?.undo ?? "", reach: decision?.reach ?? "local",
  ...(decision?.reading === undefined ? {} : { reading: decision.reading }),
  }
}

/** What reached the worker, with the gate's reason for letting it through and the double's own account joined on when it filed one. */
const answeredRowOf = (seen: Seen, call: GrantCallSummary, review: DoubleReview | undefined): DrawnCatchUpRow => {
  const decision = seen.decision
  const isDefault = decision !== undefined && (decision.outcome === "held" || decision.outcome === "declined")
  const reason = [decision?.reason ?? "", review === undefined ? "" : `Checked: ${review.reason}`, isDefault ? "The double's timed default was accepted by Workers." : ""].filter(isWritten).join(" · ")
  return { ...baseOf(seen, call.at, review), state: decision?.outcome === "provisional" ? "provisional" : "answered", answer: review?.said ?? decision?.proposedDefault ?? decision?.answer ?? "", reason,
    ...(isDefault ? { escalation: "answered" as const, initialOutcome: decision.outcome as "held" | "declined" } : {}) }
}

/** A filed ticket reads as what Backlog made of it, never as the double's own words for it (needs-you rulings: "Filed THE-123 for you"). */
const withTicket = (book: DoubleClaimBook, claim: DoubleSignal, row: DrawnCatchUpRow): DrawnCatchUpRow => {
  if (claim.ticket === undefined || row.state !== "answered") return row
  const words = ticketWordsOf(claim, ticketFilingOf(book, claim.id))
  return { ...row, question: words.question, answer: words.answer, undo: words.undo, ticket: { proposalId: claim.ticket.proposalId, title: claim.ticket.title, key: words.key } }
}

/** Whether the worker still stands at the rest the claim was made on; one that moved on no longer waits on this. A feed that is not fresh cannot say it moved. */
const isStillWaiting = (claim: DoubleSignal, feed: DayWorkerFeed, facts: readonly DayWorkerLifecycleFact[]): boolean => {
  if (feed.status !== "fresh") return true
  const fact = facts.find((each) => each.sessionId === claim.sessionId)
  return fact !== undefined && fact.lifecycle === claim.lifecycle && fact.signalAt === claim.signalAt
}

/** Whether a claim's worker still stands at the rest it was claimed on, as the feed says now. */
export const isClaimStillWaiting = (feed: DayWorkerFeed) => (claim: DoubleSignal): boolean => isStillWaiting(claim, feed, workersIn(feed.workers))

const refusalOf = (call: GrantCallSummary, review: DoubleReview | undefined): string => {
  if (review !== undefined) return review.reason
  return call.review !== undefined && call.review.verdict !== "allowed" ? call.review.reason : "the review refused it."
}

const waitingReasonOf = (refused: GrantCallSummary | undefined, review: DoubleReview | undefined, decision: DoubleDecision | undefined): string => {
  if (refused !== undefined) return `Refused before it reached the worker: ${refusalOf(refused, review)}`
  if (decision?.outcome === "answered") return "The double said it answered, but nothing reached the worker."
  return "Nothing has reached the worker yet."
}

/** What a recorded decision reads as in Catch up: a provisional choice in the double's words, a ticket set aside as what became of it. */
const RECORDED_ANSWERS: Readonly<Record<"provisional" | "folded" | "not needed", (decision: DoubleDecision) => string>> = {
  provisional: (decision) => decision.answer,
  folded: () => "Folded into this pull request",
  "not needed": () => "Not needed",
}

/** A decision taken as a record rather than a call — a provisional choice, a ticket folded or not needed — stands in Catch up for Stands or Change. */
const recordedRowOf = (seen: Seen, decision: DoubleDecision & { outcome: keyof typeof RECORDED_ANSWERS }): DrawnCatchUpRow => {
  const row: DrawnCatchUpRow = { ...baseOf(seen, decision.recordedAt, undefined), state: decision.outcome, answer: RECORDED_ANSWERS[decision.outcome](decision), reason: decision.reason }
  return seen.claim.ticket === undefined ? row : { ...row, question: `Ticket suggested: "${seen.claim.ticket.title}"` }
}

const isRecorded = (decision: DoubleDecision | undefined): decision is DoubleDecision & { outcome: keyof typeof RECORDED_ANSWERS } =>
  decision !== undefined && isRecordedDecision(decision)

/** Nothing sent and nothing recorded waits on Brian only once nobody works on the claim (2026-10-01): no double was handed it, its double rested again after Day's one nudge, or its window's grant is closed — never while the double works. */
const isUnattended = (book: DoubleClaimBook, claim: DoubleSignal): boolean =>
  claim.doubleId === undefined || isSilent(book, claim.id) || book.closedEpochs.some((entry) => entry.workerId === claim.sessionId && entry.epoch === claim.epoch)

type Placed = { kind: "answered" | "waiting"; row: DrawnCatchUpRow } | { kind: "nothing needed" } | { kind: "none" }

const escalationOf = (book: DoubleClaimBook, decision: DoubleDecision, now: number): DrawnCatchUpRow["escalation"] => {
  const escalation = book.escalations.find((entry) => entry.claimId === decision.claimId)
  return escalation?.state === "pending" && now >= Date.parse(decision.recordedAt) + 60_000 ? "observing" : escalation?.state
}

/** Where a claim stands, from the journal first: an answer that reached the worker is answered, whatever the double reported; one the gate refused, a double that said it answered with nothing to show, or a worker still resting with nothing sent and no account once nobody works on it, waits on Brian. The double's held or declined account waits as it said. */
const placedOf = (book: DoubleClaimBook, seen: Seen, executed: GrantCallSummary | undefined, refused: GrantCallSummary | undefined, stillWaiting: boolean): Placed => {
  const { claim, decision, now } = seen
  if (executed !== undefined) return { kind: "answered", row: answeredRowOf(seen, executed, reviewOfCall(book, executed)) }
  if (isRecorded(decision)) return { kind: "answered", row: recordedRowOf(seen, decision) }
  if (decision?.outcome === "nothing needed") return { kind: "nothing needed" }
  if (decision?.outcome === "held" || decision?.outcome === "declined") {
    const escalation = escalationOf(book, decision, now)
    return { kind: "waiting", row: { ...baseOf(seen, decision.recordedAt, undefined), state: decision.outcome, answer: "", reason: decision.reason, ...(escalation === undefined ? {} : { escalation }) } }
  }
  if (!stillWaiting || (claim.ticket !== undefined && refused === undefined && decision === undefined)) return { kind: "none" }
  if (refused === undefined && decision === undefined && !isUnattended(book, claim)) return { kind: "none" }
  const review = refused === undefined ? undefined : reviewOfCall(book, refused)
  const reason = waitingReasonOf(refused, review, decision)
  return { kind: "waiting", row: { ...baseOf(seen, refused?.at ?? decision?.recordedAt ?? claim.signalAt, review), state: "waiting", answer: "", reason } }
}

/** Catch up is read from what the daemon ran: an answer stands in it only when its call reached the worker, checked by the gate; the double's decision is an optional account joined onto it. */
export const catchUpOf = (
  book: DoubleClaimBook,
  calls: readonly GrantCallSummary[],
  feed: DayWorkerFeed,
  clock: PlanningClock,
  now: number,
  epoch: string,
  workersId = "workers",
  dayId = "day",
): DrawnCatchUp => {
  const doors = { dayId, workersId }
  const facts = workersIn(feed.workers)
  const titles = workerTitlesOf(feed)
  const executed = executedAnswers(book, calls, doors)
  const refused = refusedAnswers(book, calls, doors)
  const placed = book.claims
    .filter((claim) => claim.epoch === epoch && !book.reviewed.includes(claim.id))
    .sort((left, right) => Date.parse(left.signalAt) - Date.parse(right.signalAt))
    .map((claim) => {
      const decision = book.decisions.find((entry) => entry.claimId === claim.id)
      const seen: Seen = { claim, title: titles.get(claim.sessionId) ?? claim.workerTitle, clock, now, ...(decision === undefined ? {} : { decision }) }
      const place = placedOf(book, seen, executed.get(claim.id), refused.get(claim.id), isStillWaiting(claim, feed, facts))
      return place.kind === "answered" ? { ...place, row: withTicket(book, claim, place.row) } : place
    })
  const rowsOf = (kind: "answered" | "waiting"): DrawnCatchUpRow[] => placed.flatMap((place) => (place.kind === kind ? [place.row] : []))
  return {
    waiting: rowsOf("waiting"),
    answered: rowsOf("answered").sort((left, right) => reachCost[right.reach] - reachCost[left.reach]),
    nothingNeeded: placed.filter((place) => place.kind === "nothing needed").length,
  }
}

/** Every claim whose answer reached the worker, or that the double recorded as a decision of its own — what Stands and Change may mark, and what a double must see marked before it retires. */
export const answeredClaimsOf = (book: DoubleClaimBook, calls: readonly GrantCallSummary[], doors: DoubleDoors): Set<string> =>
  new Set([...executedAnswers(book, calls, doors).keys(), ...book.decisions.filter(isRecordedDecision).map((decision) => decision.claimId)])
