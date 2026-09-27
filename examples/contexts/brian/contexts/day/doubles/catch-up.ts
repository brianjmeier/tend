import { createHash } from "node:crypto"

import { canonicalJson, type GrantCallSummary } from "tend"

import type { DayWorkerFeed, DayWorkerLifecycleFact } from "../lib/day-worker-feed"
import type { DrawnCatchUp, DrawnCatchUpRow } from "../presentation"
import type { PlanningClock } from "../time"
import type { DoubleClaimBook, DoubleDecision, DoubleSignal } from "./claims"

const workersIn = (workers: readonly DayWorkerLifecycleFact[]): DayWorkerLifecycleFact[] =>
  workers.flatMap((worker) => [worker, ...workersIn(worker.children)])

const reachCost: Record<DrawnCatchUpRow["reach"], number> = { local: 0, shared: 1, product: 2, architecture: 3 }

const answersFor = (calls: readonly GrantCallSummary[], workersId: string): GrantCallSummary[] =>
  calls.filter((call) => call.outcome === "succeeded" &&
    (call.operation === `actions.${workersId}.answer` || call.operation === `actions.${workersId}.replyToWorker`))

const performedHash = (decision: DoubleDecision): string | null => {
  if (decision.performedOperation === undefined || decision.performedInputJson === undefined) return null
  return createHash("sha256").update(canonicalJson(JSON.parse(decision.performedInputJson))).digest("hex")
}

const answerFor = (
  claim: DoubleSignal,
  decision: DoubleDecision,
  calls: readonly GrantCallSummary[],
  used: Set<string>,
): GrantCallSummary | undefined => calls.find((call) =>
  !used.has(call.id) && call.epoch === claim.epoch && call.resource === claim.sessionId &&
  call.sessionId === decision.doubleId && call.operation === decision.performedOperation && call.inputHash === performedHash(decision) &&
  Date.parse(call.at) >= Date.parse(claim.signalAt) &&
  Date.parse(call.at) <= Date.parse(decision.recordedAt))

const ageOf = (at: string, now: number): string => {
  const minutes = Math.max(0, Math.floor((now - Date.parse(at)) / 60_000))
  return minutes < 60 ? `${minutes}m` : `${Math.floor(minutes / 60)}h ${minutes % 60}m`
}

const rowFor = (claim: DoubleSignal, decision: DoubleDecision, title: string, clock: PlanningClock, now: number, verified: boolean): DrawnCatchUpRow => ({
  id: claim.id, workerId: claim.sessionId, workerTitle: title,
  timeLabel: clock.timeOf(Date.parse(decision.recordedAt)),
  ageLabel: ageOf(decision.recordedAt, now),
  question: decision.question, answer: decision.answer,
  reason: decision.outcome === "answered" && !verified
    ? "The double reported an answer, but no completed answer call is in the daemon record. Check the Worker."
    : decision.reason,
  undo: decision.undo, reach: decision.reach,
  state: decision.outcome === "answered" && !verified ? "unverified" : decision.outcome as DrawnCatchUpRow["state"],
})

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
): DrawnCatchUp => {
  const claims = new Map(book.claims.filter((claim) => claim.epoch === epoch).map((claim) => [claim.id, claim]))
  const titles = new Map(workersIn(feed.workers).flatMap((worker) => worker.sessionId === null ? [] : [[worker.sessionId, worker.title] as const]))
  const available = answersFor(calls, workersId)
  const used = new Set<string>()
  const waiting: DrawnCatchUpRow[] = []
  const answered: DrawnCatchUpRow[] = []
  let nothingNeeded = 0
  const decisions = book.decisions.filter((decision) => claims.has(decision.claimId) && !book.reviewed.includes(decision.claimId))
    .sort((left, right) => Date.parse(left.recordedAt) - Date.parse(right.recordedAt))
  for (const decision of decisions) {
    const claim = claims.get(decision.claimId)!
    if (decision.outcome === "nothing needed") { nothingNeeded += 1; continue }
    const observed = decision.outcome === "answered" ? answerFor(claim, decision, available, used) : undefined
    if (observed !== undefined) used.add(observed.id)
    const row = rowFor(claim, decision, titles.get(claim.sessionId) ?? claim.slot, clock, now, observed !== undefined)
    if (row.state === "answered") answered.push(row)
    else waiting.push(row)
  }
  answered.sort((left, right) => reachCost[right.reach] - reachCost[left.reach])
  return { waiting, answered, nothingNeeded }
}
