// nudge.ts — a double ends every turn with a call unless it is answering the person in its chat (Brian, 2026-10-01). When it rests with a claim open — nothing reached the worker, nothing recorded — and the last words it heard were Day's mail, Day sends it one nudge for that claim; resting so again after hearing the nudge, the claim goes silent and its question waits on Brian. Pure; the transcript is read at the boundary. No Tend import but types.

import type { ConversationTranscriptAnswer } from "tend"

import type { DoubleClaimBook, DoubleNudge, DoubleSignal } from "./claims"

/** The daemon's sentinel on mail it delivers into a conversation (packages/protocol conversation-pages MAIL_DELIVERY_HEADER): what tells Day's mail from the person's own words. */
const MAIL_SENTINEL = "[tend mail]"

/** Where a double stands as Day reads it: resting or at work, and every input it took, oldest first — each the person's own words or delivered mail. */
export type DoubleRest = { readonly isResting: boolean; readonly inputs: readonly { readonly isMail: boolean; readonly text: string }[] }

const RESTING: ReadonlySet<ConversationTranscriptAnswer["status"]> = new Set(["idle", "exited"])

const textOf = (row: ConversationTranscriptAnswer["items"][number]): string =>
  row.item.parts.flatMap((part) => (part.kind === "text" ? [part.text] : [])).join("\n")

export const restOf = (transcript: Pick<ConversationTranscriptAnswer, "status" | "items">, isAlive: boolean): DoubleRest => ({
  isResting: !isAlive || RESTING.has(transcript.status),
  inputs: transcript.items.flatMap((row) => (row.item.role === "user" ? [{ isMail: textOf(row).startsWith(MAIL_SENTINEL), text: textOf(row) }] : [])),
})

export const nudgeBodyOf = (claimId: string): string =>
  `You ended your turn without deciding claim ${claimId}: reply to the agent, hold the question, or record that nothing is needed.`

export const nudgeRequestIdOf = (claimId: string): string => `double-nudge-${claimId}`

const hasHeard = (rest: DoubleRest, words: string): boolean => rest.inputs.some((input) => input.isMail && input.text.includes(words))

/** At rest after Day's mail, the claim's own mail heard: the person is not in conversation with it, and it has the claim before it. */
const isRestingOnDay = (rest: DoubleRest, claim: DoubleSignal): boolean =>
  rest.isResting && rest.inputs.at(-1)?.isMail === true && hasHeard(rest, claim.mailBody)

export type NudgeStep = { readonly kind: "nudge"; readonly claimId: string; readonly doubleId: string; readonly body: string; readonly requestId: string } | { readonly kind: "silent"; readonly claimId: string }

const nudgeOf = (book: DoubleClaimBook, claimId: string): DoubleNudge | undefined => (book.nudges ?? []).find((entry) => entry.claimId === claimId)

/** Whether a claim went silent: its double rested again, without deciding, after Day's one nudge. */
export const isSilent = (book: DoubleClaimBook, claimId: string): boolean => nudgeOf(book, claimId)?.state === "silent"

const stepOf = (book: DoubleClaimBook, claim: DoubleSignal & { doubleId: string }, rest: DoubleRest): NudgeStep[] => {
  if (!isRestingOnDay(rest, claim)) return []
  const nudge = nudgeOf(book, claim.id)
  if (nudge === undefined) return [{ kind: "nudge", claimId: claim.id, doubleId: claim.doubleId, body: nudgeBodyOf(claim.id), requestId: nudgeRequestIdOf(claim.id) }]
  if (nudge.state === "sent" && hasHeard(rest, nudgeBodyOf(claim.id))) return [{ kind: "silent", claimId: claim.id }]
  return []
}

const hasDouble = (claim: DoubleSignal): claim is DoubleSignal & { doubleId: string } => claim.doubleId !== undefined

/** What Day owes the doubles in the open window: a claim still open — no answer reached the worker, no decision recorded, its worker still waiting on it — whose double rests on Day's mail gets one nudge, and silence after it waits on Brian. */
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

/** Saved once the nudge was committed to the double's mailbox; the same claim is never nudged twice. */
export const markNudged = (book: DoubleClaimBook, claimId: string, at: string): DoubleClaimBook => {
  if (nudgeOf(book, claimId) !== undefined) return book
  return { ...book, nudges: [...book.nudges ?? [], { claimId, state: "sent", at }] }
}

export const markSilent = (book: DoubleClaimBook, claimId: string, at: string): DoubleClaimBook =>
  ({ ...book, nudges: (book.nudges ?? []).map((entry) => (entry.claimId === claimId && entry.state === "sent" ? { claimId, state: "silent", at } : entry)) })
