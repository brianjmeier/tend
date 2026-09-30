import type { GrantCallSummary } from "tend"

import type { DayWorkerFeed, DayWorkerLifecycleFact } from "../lib/day-worker-feed"
import type { DrawnCatchUp, DrawnCatchUpRow } from "../presentation"
import type { PlanningClock } from "../time"
import type { DoubleClaimBook, DoubleDecision, DoubleSignal } from "./claims"
import { ticketFilingOf, ticketWordsOf } from "./tickets"
import { verifiedAnswerCalls, verifiedDefaultCalls } from "./verification"

const workersIn = (workers: readonly DayWorkerLifecycleFact[]): DayWorkerLifecycleFact[] =>
  workers.flatMap((worker) => [worker, ...workersIn(worker.children)])

const reachCost: Record<DrawnCatchUpRow["reach"], number> = { local: 0, shared: 1, product: 2, architecture: 3 }

const ageOf = (at: string, now: number): string => {
  const minutes = Math.max(0, Math.floor((now - Date.parse(at)) / 60_000))
  return minutes < 60 ? `${minutes}m` : `${Math.floor(minutes / 60)}h ${minutes % 60}m`
}

const rowFor = (claim: DoubleSignal, decision: DoubleDecision, title: string, clock: PlanningClock, now: number, verified: boolean, checkReason?: string, escalation?: DrawnCatchUpRow["escalation"], checkerId?: string): DrawnCatchUpRow => ({
  id: claim.id, workerId: claim.sessionId, workerTitle: title, window: claim.epoch, doubleId: decision.doubleId,
  ...(checkerId === undefined ? {} : { checkerId }),
  timeLabel: clock.timeOf(Date.parse(decision.recordedAt)),
  ageLabel: ageOf(decision.recordedAt, now),
  question: decision.question, answer: decision.answer,
  reason: decision.outcome === "answered" && !verified
    ? "The double reported an answer, but no completed answer call is in the daemon record. Check the Worker."
    : checkReason === undefined ? decision.reason : `Checker waits: ${checkReason} · Double: ${decision.reason}`,
  undo: decision.undo, reach: decision.reach,
  ...(decision.reading === undefined ? {} : { reading: decision.reading }),
  ...(escalation === undefined ? {} : { escalation }),
  state: decision.outcome === "answered" && !verified ? "unverified" : decision.outcome as DrawnCatchUpRow["state"],
})

/** A filed ticket reads as what Backlog made of it, never as the double's own words for it (needs-you rulings: "Filed THE-123 for you"). */
const withTicket = (book: DoubleClaimBook, claim: DoubleSignal, row: DrawnCatchUpRow): DrawnCatchUpRow => {
  if (claim.ticket === undefined || row.state !== "answered") return row
  const words = ticketWordsOf(claim, ticketFilingOf(book, claim.id))
  return { ...row, question: words.question, answer: words.answer, undo: words.undo, ticket: { proposalId: claim.ticket.proposalId, title: claim.ticket.title, key: words.key } }
}

/** The double supplies its account. Only a distinct successful daemon call
 * lets an answer enter the answered group; uncertain calls stay with Brian. */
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
  const claims = new Map(book.claims.filter((claim) => claim.epoch === epoch).map((claim) => [claim.id, claim]))
  const titles = new Map(workersIn(feed.workers).flatMap((worker) => worker.sessionId === null ? [] : [[worker.sessionId, worker.title] as const]))
  const verified = verifiedAnswerCalls(book, calls, workersId, dayId)
  const verifiedDefaults = verifiedDefaultCalls(book, calls, workersId)
  const waiting: DrawnCatchUpRow[] = []
  const answered: DrawnCatchUpRow[] = []
  let nothingNeeded = 0
  const decisions = book.decisions.filter((decision) => claims.has(decision.claimId) && !book.reviewed.includes(decision.claimId))
    .sort((left, right) => Date.parse(left.recordedAt) - Date.parse(right.recordedAt))
  for (const decision of decisions) {
    const claim = claims.get(decision.claimId)!
    if (decision.outcome === "nothing needed") { nothingNeeded += 1; continue }
    const check = book.checks.find((entry) => entry.claimId === decision.claimId)
    const escalation = book.escalations.find((entry) => entry.claimId === decision.claimId)
    const escalationState = escalation?.state === "pending" && now >= Date.parse(decision.recordedAt) + 60_000 ? "observing" : escalation?.state
    const row = withTicket(book, claim, rowFor(claim, decision, titles.get(claim.sessionId) ?? claim.workerTitle, clock, now, verified.has(decision.claimId), check?.verdict === "waits" ? check.reason : undefined, escalationState, check?.sessionId))
    if (verifiedDefaults.has(decision.claimId) && decision.proposedDefault !== undefined) {
      answered.push({ ...row, state: "answered", escalation: "answered", initialOutcome: decision.outcome === "held" ? "held" : "declined",
        answer: decision.proposedDefault, reason: `${row.reason} · The double's timed default was accepted by Workers.` })
      continue
    }
    if (row.state === "answered") answered.push(row)
    else waiting.push(row)
  }
  answered.sort((left, right) => reachCost[right.reach] - reachCost[left.reach])
  return { waiting, answered, nothingNeeded }
}
