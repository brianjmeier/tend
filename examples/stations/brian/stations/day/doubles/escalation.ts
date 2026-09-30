import type { DayWorkerFeed, DayWorkerLifecycleFact } from "../lib/day-worker-feed"
import type { DoubleClaimBook, DoubleDecision } from "./claims"

export const ESCALATION_WAIT_MS = 60_000

const workerIn = (workers: readonly DayWorkerLifecycleFact[], id: string): DayWorkerLifecycleFact | undefined => {
  for (const worker of workers) {
    if (worker.sessionId === id) return worker
    const child = workerIn(worker.children, id)
    if (child !== undefined) return child
  }
  return undefined
}

export type EscalationStep =
  | { kind: "wait"; until: number }
  | { kind: "hold" }
  | { kind: "suppress" }
  | { kind: "send"; decision: DoubleDecision; body: string; requestId: string }

/** The double judges reach and words the default. Day decides only timing and
 * whether the exact Worker input revision still stands. */
export const escalationStep = (book: DoubleClaimBook, claimId: string, feed: DayWorkerFeed, openEpoch: string | undefined, at: number, workersId: string): EscalationStep => {
  const escalation = book.escalations.find((entry) => entry.claimId === claimId)
  if (escalation?.state !== "pending") return { kind: "hold" }
  const decision = book.decisions.find((entry) => entry.claimId === claimId)
  const claim = book.claims.find((entry) => entry.id === claimId)
  if (decision === undefined || claim === undefined || claim.epoch !== openEpoch) return { kind: "suppress" }
  const until = Date.parse(decision.recordedAt) + ESCALATION_WAIT_MS
  if (at < until) return { kind: "wait", until }
  if (feed.status !== "fresh") return { kind: "hold" }
  const worker = workerIn(feed.workers, decision.workerId)
  if (worker === undefined || worker.lifecycle === "retired") return { kind: "suppress" }
  if (worker.inputRevision === undefined) return { kind: "hold" }
  if (worker.lifecycle !== claim.lifecycle || worker.signalAt !== claim.signalAt) return { kind: "suppress" }
  if (claim.inputRevision === undefined || worker.inputRevision !== claim.inputRevision) return { kind: "suppress" }
  if (decision.proposedDefault === undefined || decision.inputRevision !== claim.inputRevision) return { kind: "suppress" }
  const input = { workerId: decision.workerId, claimId, text: decision.proposedDefault, expectedInputRevision: claim.inputRevision }
  return { kind: "send", decision, requestId: `double-default-${claimId}`, body: [
    `The one-minute wait for claim ${claimId} has elapsed.`,
    `Use only actions.${workersId}.replyToWorker with exactly this JSON input: ${JSON.stringify(input)}`,
    "The expectedInputRevision is an atomic guard. If Workers refuses it, Brian or another input already answered; do not retry without the same condition and do not use another action.",
    "This is the default you already worded. File no second decision for the claim.",
  ].join("\n") }
}
