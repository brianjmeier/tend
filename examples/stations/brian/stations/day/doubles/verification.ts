import { createHash } from "node:crypto"

import { canonicalJson, type GrantCallSummary } from "tend"

import type { DoubleClaimBook, DoubleDecision, DoubleSignal } from "./claims"

const digestOf = (value: unknown): string => createHash("sha256").update(canonicalJson(value)).digest("hex")

export const decisionInputHash = (decision: DoubleDecision): string => {
  const { doubleId: _doubleId, recordedAt: _recordedAt, ...input } = decision
  return digestOf(input)
}

const performedHash = (decision: DoubleDecision): string | null =>
  decision.performedInputJson === undefined ? null : digestOf(JSON.parse(decision.performedInputJson))

const matchesAnswer = (call: GrantCallSummary, claim: DoubleSignal, decision: DoubleDecision, workersId: string): boolean =>
  call.outcome === "succeeded" &&
  (call.operation === `actions.${workersId}.answer` || call.operation === `actions.${workersId}.replyToWorker`) &&
  call.operation === decision.performedOperation && call.inputHash === performedHash(decision) &&
  call.epoch === claim.epoch && call.resource === claim.sessionId && call.sessionId === decision.doubleId &&
  Date.parse(call.at) >= Date.parse(claim.signalAt) && Date.parse(call.at) <= Date.parse(decision.recordedAt)

/** One completed action call proves at most one reported answer. */
export const verifiedAnswerCalls = (book: DoubleClaimBook, calls: readonly GrantCallSummary[], workersId: string): Map<string, GrantCallSummary> => {
  const claims = new Map(book.claims.map((claim) => [claim.id, claim]))
  const used = new Set<string>()
  const verified = new Map<string, GrantCallSummary>()
  const answers = book.decisions.filter((decision) => decision.outcome === "answered")
    .sort((left, right) => Date.parse(left.recordedAt) - Date.parse(right.recordedAt))
  for (const decision of answers) {
    const claim = claims.get(decision.claimId)
    if (claim === undefined) continue
    const call = calls.find((candidate) => !used.has(candidate.id) && matchesAnswer(candidate, claim, decision, workersId))
    if (call === undefined) continue
    used.add(call.id)
    verified.set(decision.claimId, call)
  }
  return verified
}

/** An instruction mail is not an answer. Only the daemon's successful Workers
 * call for the claim-owned revision proves the proposed default was applied. */
export const verifiedDefaultCalls = (book: DoubleClaimBook, calls: readonly GrantCallSummary[], workersId: string): Map<string, GrantCallSummary> => {
  const claims = new Map(book.claims.map((claim) => [claim.id, claim]))
  const found = new Map<string, GrantCallSummary>()
  for (const escalation of book.escalations) {
    const claim = claims.get(escalation.claimId)
    const decision = book.decisions.find((entry) => entry.claimId === escalation.claimId)
    if (claim?.inputRevision === undefined || decision?.proposedDefault === undefined || decision.inputRevision !== claim.inputRevision) continue
    const inputHash = digestOf({ workerId: claim.sessionId, claimId: claim.id, text: decision.proposedDefault, expectedInputRevision: claim.inputRevision })
    const call = calls.find((candidate) => candidate.outcome === "succeeded" &&
      candidate.operation === `actions.${workersId}.replyToWorker` && candidate.resource === claim.sessionId &&
      candidate.sessionId === decision.doubleId && candidate.epoch === claim.epoch && candidate.inputHash === inputHash &&
      Date.parse(candidate.at) >= Date.parse(decision.recordedAt) + 60_000)
    if (call !== undefined) found.set(claim.id, call)
  }
  return found
}
