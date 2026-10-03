
import { MAIL_DELIVERY_HEADER, type ConversationTranscriptAnswer } from "tend"

import type { DoubleClaimBook, DoubleNudge, DoubleSignal } from "./claims"

export type DoubleRest = { readonly isResting: boolean; readonly inputs: readonly { readonly isMail: boolean; readonly text: string }[] }

const RESTING: ReadonlySet<ConversationTranscriptAnswer["status"]> = new Set(["idle", "exited"])

const textOf = (row: ConversationTranscriptAnswer["items"][number]): string =>
  row.item.parts.flatMap((part) => (part.kind === "text" ? [part.text] : [])).join("\n")

export const restOf = (transcript: Pick<ConversationTranscriptAnswer, "status" | "items">, isAlive: boolean): DoubleRest => ({
  isResting: !isAlive || RESTING.has(transcript.status),
  inputs: transcript.items.flatMap((row) => (row.item.role === "user" ? [{ isMail: textOf(row).startsWith(MAIL_DELIVERY_HEADER), text: textOf(row) }] : [])),
})

export const nudgeBodyOf = (claimId: string): string =>
  `You ended your turn without deciding claim ${claimId}: reply to the agent, hold the question, or record that nothing is needed.`

export const nudgeRequestIdOf = (claimId: string): string => `double-nudge-${claimId}`

const hasHeard = (rest: DoubleRest, words: string): boolean => rest.inputs.some((input) => input.isMail && input.text.includes(words))

const isRestingOnDay = (rest: DoubleRest, claim: DoubleSignal): boolean =>
  rest.isResting && rest.inputs.at(-1)?.isMail === true && hasHeard(rest, claim.mailBody)

export type NudgeStep = { readonly kind: "nudge"; readonly claimId: string; readonly doubleId: string; readonly body: string; readonly requestId: string } | { readonly kind: "silent"; readonly claimId: string }

const nudgeOf = (book: DoubleClaimBook, claimId: string): DoubleNudge | undefined => (book.nudges ?? []).find((entry) => entry.claimId === claimId)

export const isSilent = (book: DoubleClaimBook, claimId: string): boolean => nudgeOf(book, claimId)?.state === "silent"

const stepOf = (book: DoubleClaimBook, claim: DoubleSignal & { doubleId: string }, rest: DoubleRest): NudgeStep[] => {
  if (!isRestingOnDay(rest, claim)) return []
  const nudge = nudgeOf(book, claim.id)
  if (nudge === undefined) return [{ kind: "nudge", claimId: claim.id, doubleId: claim.doubleId, body: nudgeBodyOf(claim.id), requestId: nudgeRequestIdOf(claim.id) }]
  if (nudge.state === "sent" && hasHeard(rest, nudgeBodyOf(claim.id))) return [{ kind: "silent", claimId: claim.id }]
  return []
}

const hasDouble = (claim: DoubleSignal): claim is DoubleSignal & { doubleId: string } => claim.doubleId !== undefined

export const nudgeStepsOf = (
  book: DoubleClaimBook,
  epoch: string,
  answered: ReadonlySet<string>,
  isStillWaiting: (claim: DoubleSignal) => boolean,
  restOfDouble: ReadonlyMap<string, DoubleRest>,
): NudgeStep[] => {
  const decided = new Set([...book.decisions.map((decision) => decision.claimId), ...answered])
  return book.claims
    .filter(hasDouble)
    .filter((claim) => claim.epoch === epoch && !decided.has(claim.id) && isStillWaiting(claim))
    .flatMap((claim) => {
      const rest = restOfDouble.get(claim.doubleId)
      return rest === undefined ? [] : stepOf(book, claim, rest)
    })
}

export const markNudged = (book: DoubleClaimBook, claimId: string, at: string): DoubleClaimBook => {
  if (nudgeOf(book, claimId) !== undefined) return book
  return { ...book, nudges: [...book.nudges ?? [], { claimId, state: "sent", at }] }
}

export const markSilent = (book: DoubleClaimBook, claimId: string, at: string): DoubleClaimBook =>
  ({ ...book, nudges: (book.nudges ?? []).map((entry) => (entry.claimId === claimId && entry.state === "sent" ? { claimId, state: "silent", at } : entry)) })
