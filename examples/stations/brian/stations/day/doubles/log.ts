import type { GrantCallSummary } from "tend"

import { ASSISTANT_MAIL, isAssistantEpoch } from "../assistant"
import { oneLine } from "../lib/text"
import type { Settlement } from "../presentation"
import { grantEpochOf, type DoubleClaimBook, type DoubleDecision } from "./claims"
import { claimOfCall, decisionInputHash, doorKindOf, executedAnswers, reviewOfCall } from "./verification"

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

const clippedLine = (words: string): string => oneLine(words).slice(0, 180)

const refusalOf = (call: GrantCallSummary): string =>
  call.review !== undefined && call.review.verdict !== "allowed" ? call.review.reason : "refused"

/** The Log filter each reported outcome stands under; an answer is the journal's to say. A provisional choice is an answer taken for now; a ticket set aside needed nothing filed. */
const SETTLEMENTS: Readonly<Record<DoubleDecision["outcome"], Settlement>> = { answered: "", held: "held", declined: "declined", "nothing needed": "nothing needed", provisional: "answered", folded: "nothing needed", "not needed": "nothing needed" }

/** Every returned daemon call gets one Log line. An answer that reached the worker reads as answered, with the gate's reason; a call the gate refused reads as refused, with why; the double's own account enriches only the line of the call it matches. */
export const doubleLogEntries = (
  book: DoubleClaimBook,
  calls: readonly GrantCallSummary[],
  dayId: string,
  workersId: string,
): DoubleLogEntry[] => {
  const doors = { dayId, workersId }
  const decisionByCall = new Map(book.decisions.flatMap((decision) => {
    const claim = book.claims.find((entry) => entry.id === decision.claimId)
    return claim === undefined ? [] : [[decisionKey(grantEpochOf(claim), decision.doubleId, decision.workerId, decisionInputHash(decision)), decision] as const]
  }))
  const answering = new Set([...executedAnswers(book, calls, doors).values()].map((call) => call.id))
  const decisionOf = (claimId: string | undefined): DoubleDecision | undefined => book.decisions.find((entry) => entry.claimId === claimId)
  return calls.filter((call) => !isAssistantEpoch(call.epoch)).map((call): DoubleLogEntry => {
    const claim = claimOfCall(book, call)
    const title = claim?.workerTitle ?? call.resource
    const at = Date.parse(call.at)
    if (!Number.isFinite(at)) throw new Error("Day's grant journal has an invalid call time.")
    const base = { id: call.id, at, workerId: claim?.sessionId ?? call.resource }
    const review = reviewOfCall(book, call)
    if (answering.has(call.id)) {
      const decision = decisionOf(claim?.id)
      const question = clippedLine(decision?.question ?? review?.question ?? "") || "the worker's question"
      return { ...base, what: [title, question, "answered", ...(decision === undefined ? [] : [decision.reach])].join(" · "), settlement: "answered",
        ...(decision?.reading === undefined ? {} : { reading: decision.reading }),
        ...(review === undefined ? {} : { checkerReason: review.reason }) }
    }
    if (call.outcome === "refused" && doorKindOf(doors, call.operation) !== "read") {
      return { ...base, what: `${title} · ${actionWord(call.operation)} · refused · ${clippedLine(refusalOf(call))}`, settlement: "", checkerReason: refusalOf(call) }
    }
    const decision = call.operation === `actions.${dayId}.recordDoubleDecision`
      ? decisionByCall.get(decisionKey(call.epoch, call.sessionId, call.resource, call.inputHash))
      : undefined
    if (decision !== undefined && call.outcome === "succeeded") {
      const settlement = SETTLEMENTS[decision.outcome]
      return { ...base, what: `${title} · ${clippedLine(decision.question) || "nothing needed"} · double reported ${decision.outcome} · ${decision.reach}`, settlement,
        ...(decision.reading === undefined ? {} : { reading: decision.reading }) }
    }
    return { ...base, what: `${title} · ${actionWord(call.operation)} · ${call.outcome}`, settlement: "" }
  })
}

const isRefusedMail = (call: GrantCallSummary): boolean => isAssistantEpoch(call.epoch) && call.operation === ASSISTANT_MAIL && call.outcome === "refused"

/** Answer 2 (2026-10-01): a message of the assistant's the gate refused is a Log line, as a double's refusal is, read from the daemon's journal of the assistant's reviewed grants; what it read and what was delivered are not. */
export const assistantLogEntries = (calls: readonly GrantCallSummary[], titles: ReadonlyMap<string, string>): DoubleLogEntry[] =>
  calls.filter(isRefusedMail).map((call): DoubleLogEntry => {
    const at = Date.parse(call.at)
    if (!Number.isFinite(at)) throw new Error("Day's grant journal has an invalid call time.")
    const reason = refusalOf(call)
    return { id: call.id, at, workerId: call.resource, settlement: "", what: `${titles.get(call.resource) ?? call.resource} · Day assistant's message · refused · ${clippedLine(reason)}`, checkerReason: reason }
  })
