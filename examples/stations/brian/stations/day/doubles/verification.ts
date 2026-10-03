import { createHash } from "node:crypto"

import { canonicalJson, type GrantCallSummary } from "tend"

import { grantEpochOf, TICKET_DOORS, type DoubleClaimBook, type DoubleDecision, type DoubleReview, type DoubleSignal } from "./claims"
import { UNDO_ACTION } from "./undo-grant"

export const digestOf = (value: unknown): string => createHash("sha256").update(canonicalJson(value)).digest("hex")

export const decisionInputHash = (decision: DoubleDecision): string => {
  const { doubleId: _doubleId, recordedAt: _recordedAt, ...input } = decision
  return digestOf(input)
}

export type DoubleDoors = { readonly dayId: string; readonly workersId: string }

export type DoorKind = "read" | "record" | "answer" | "reach"

const kindsOf = (doors: DoubleDoors): Readonly<Record<string, DoorKind>> => ({
  [`actions.${doors.workersId}.readWorkerTranscript`]: "read",
  [`actions.${doors.dayId}.doubleBrief`]: "read",
  [`actions.${doors.dayId}.recordDoubleDecision`]: "record",
  [`actions.${doors.dayId}.${UNDO_ACTION}`]: "record",
  [`actions.${doors.workersId}.answer`]: "answer",
  [`actions.${doors.workersId}.replyToWorker`]: "answer",
  [`actions.${doors.dayId}.${TICKET_DOORS.north}`]: "answer",
  [`actions.${doors.dayId}.${TICKET_DOORS.goal}`]: "answer",
})

export const doorKindOf = (doors: DoubleDoors, operation: string): DoorKind => kindsOf(doors)[operation] ?? "reach"

type CallIdentity = Pick<GrantCallSummary, "epoch" | "resource" | "sessionId" | "at">

export const claimOfCall = (book: Pick<DoubleClaimBook, "claims" | "undoGrants">, call: CallIdentity): DoubleSignal | undefined => {
  const regranted = (book.undoGrants ?? []).find((grant) => grant.epoch === call.epoch && grant.doubleId === call.sessionId)?.claimId
  if (regranted !== undefined) return book.claims.find((claim) => claim.id === regranted)
  const ticket = book.claims.find((claim) => claim.ticket !== undefined && grantEpochOf(claim) === call.epoch)
  if (ticket !== undefined) return ticket
  const at = Date.parse(call.at)
  const questions = book.claims.filter((claim) => claim.ticket === undefined && claim.epoch === call.epoch && claim.sessionId === call.resource)
  return questions.filter((claim) => Date.parse(claim.signalAt) <= at).at(-1) ?? questions[0]
}

const isAnswerTo = (call: GrantCallSummary, claim: DoubleSignal, doors: DoubleDoors): boolean =>
  claim.ticket === undefined
    ? [`actions.${doors.workersId}.answer`, `actions.${doors.workersId}.replyToWorker`].includes(call.operation) && call.resource === claim.sessionId
    : call.operation === `actions.${doors.dayId}.${TICKET_DOORS[claim.ticket.kind]}` && call.resource === claim.ticket.proposalId

const answerCallsWith = (book: DoubleClaimBook, calls: readonly GrantCallSummary[], doors: DoubleDoors, outcome: GrantCallSummary["outcome"]): Map<string, GrantCallSummary> =>
  new Map(calls.flatMap((call) => {
    const claim = call.outcome === outcome ? claimOfCall(book, call) : undefined
    return claim !== undefined && isAnswerTo(call, claim, doors) ? [[claim.id, call] as const] : []
  }))

export const executedAnswers = (book: DoubleClaimBook, calls: readonly GrantCallSummary[], doors: DoubleDoors): Map<string, GrantCallSummary> =>
  answerCallsWith(book, calls, doors, "succeeded")

export const refusedAnswers = (book: DoubleClaimBook, calls: readonly GrantCallSummary[], doors: DoubleDoors): Map<string, GrantCallSummary> =>
  answerCallsWith(book, calls, doors, "refused")

const VERDICT_OF: Readonly<Record<GrantCallSummary["outcome"], DoubleReview["verdict"] | null>> = { admitted: "allow", succeeded: "allow", unknown: "allow", refused: "refuse" }

export const reviewOfCall = (book: Pick<DoubleClaimBook, "reviews">, call: GrantCallSummary): DoubleReview | undefined =>
  (book.reviews ?? []).filter((review) => review.doubleId === call.sessionId && review.operation === call.operation && review.resource === call.resource &&
    review.grantEpoch === call.epoch && review.inputHash === call.inputHash && review.verdict === VERDICT_OF[call.outcome]).at(-1)
