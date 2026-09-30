import type { GrantCallSummary } from "tend"

import type { Settlement } from "../presentation"
import { grantEpochOf, type DoubleClaimBook, type DoubleDecision } from "./claims"
import { decisionInputHash, verifiedAnswerCalls, verifiedDefaultCalls } from "./verification"

export type DoubleLogEntry = { id: string; at: number; what: string; settlement: Settlement; workerId: string; reading?: string; checkerReason?: string }

const decisionKey = (epoch: string, doubleId: string, workerId: string, hash: string): string =>
  JSON.stringify([epoch, doubleId, workerId, hash])

const actionWord = (operation: string): string => {
  const name = operation.split(".").at(-1)
  const words: Record<string, string> = {
    answer: "answered a structured ask", replyToWorker: "relayed a prose answer",
    readWorkerTranscript: "read Worker transcript", doubleBrief: "read current Day Goal",
    recordDoubleDecision: "filed a handover",
    fileProposalTicket: "filed a suggested ticket", fileGoalTicket: "filed a suggested ticket",
    withdrawFiledTicket: "asked Backlog to withdraw a ticket it filed", recordDoubleUndo: "recorded an undo",
  }
  return name === undefined ? "used a granted action" : words[name] ?? "used a granted action"
}

const questionOf = (decision: DoubleDecision): string => decision.question.replace(/\s+/g, " ").trim().slice(0, 180) || "nothing needed"

/** Every returned daemon call gets one Log line. Model words enrich only a
 * call whose exact input digest matches the saved decision. */
export const doubleLogEntries = (
  book: DoubleClaimBook,
  calls: readonly GrantCallSummary[],
  dayId: string,
  workersId: string,
): DoubleLogEntry[] => {
  const claims = book.claims
  const decisionByCall = new Map(book.decisions.flatMap((decision) => {
    const claim = claims.find((entry) => entry.id === decision.claimId)
    return claim === undefined ? [] : [[decisionKey(grantEpochOf(claim), decision.doubleId, decision.workerId, decisionInputHash(decision)), decision] as const]
  }))
  const verified = verifiedAnswerCalls(book, calls, workersId, dayId)
  const checks = new Map(book.checks.map((check) => [check.claimId, check]))
  const answerByCall = new Map([...verified].flatMap(([claimId, call]) => {
    const decision = book.decisions.find((entry) => entry.claimId === claimId)
    return decision === undefined ? [] : [[call.id, decision] as const]
  }))
  const defaultByCall = new Map([...verifiedDefaultCalls(book, calls, workersId)].flatMap(([claimId, call]) => {
    const decision = book.decisions.find((entry) => entry.claimId === claimId)
    return decision === undefined ? [] : [[call.id, decision] as const]
  }))
  return calls.map((call): DoubleLogEntry => {
    const regranted = (book.undoGrants ?? []).find((grant) => grant.epoch === call.epoch && grant.doubleId === call.sessionId)?.claimId
    const claim = claims.find((entry) => entry.id === regranted || grantEpochOf(entry) === call.epoch && (entry.sessionId === call.resource || entry.ticket?.proposalId === call.resource))
    const title = claim?.workerTitle ?? call.resource
    const at = Date.parse(call.at)
    if (!Number.isFinite(at)) throw new Error("Day's grant journal has an invalid call time.")
    const base = { id: call.id, at, workerId: claim?.sessionId ?? call.resource }
    const answered = answerByCall.get(call.id)
    if (answered !== undefined) {
      const check = checks.get(answered.claimId)
      return { ...base, what: `${title} · ${questionOf(answered)} · answered · ${answered.reach}${check?.verdict === "waits" ? " · checker waits" : ""}`,
        settlement: "answered",
        ...(answered.reading === undefined ? {} : { reading: answered.reading }),
        ...(check?.verdict === "waits" ? { checkerReason: check.reason } : {}) }
    }
    const defaulted = defaultByCall.get(call.id)
    if (defaulted !== undefined) return { ...base,
      what: `${title} · ${questionOf(defaulted)} · timed default answered · ${defaulted.reach}`,
      settlement: "answered", ...(defaulted.reading === undefined ? {} : { reading: defaulted.reading }) }
    const decision = call.operation === `actions.${dayId}.recordDoubleDecision`
      ? decisionByCall.get(decisionKey(call.epoch, call.sessionId, call.resource, call.inputHash))
      : undefined
    if (decision !== undefined && call.outcome === "succeeded") {
      const settlement = decision.outcome === "answered" ? "" : decision.outcome
      return { ...base, what: `${title} · ${questionOf(decision)} · double reported ${decision.outcome} · ${decision.reach}`, settlement,
        ...(decision.reading === undefined ? {} : { reading: decision.reading }) }
    }
    return { ...base, what: `${title} · ${actionWord(call.operation)} · ${call.outcome}`, settlement: "" }
  })
}
