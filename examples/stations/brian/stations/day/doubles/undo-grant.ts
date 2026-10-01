// undo-grant.ts — a double after Back can act to undo (needs-you rulings, 2026-09-30): "Talk to the double" on a Catch up or held row re-grants that double for exactly the one claim — its Worker and the proposal involved, the doors it used, a fresh epoch —, saved in Day's book before the daemon mints it; the grant ends when the double records its undo, or when its time runs out. While its window's grant still stands nothing is minted. The brief says: undo or correct your own earlier decision, only. Pure: the verbs are station.ts's. Imports claims and node:crypto; no Tend import.

import { createHash } from "node:crypto"

import { WITHDRAW_DOOR, type DoubleClaimBook, type DoubleDecision, type DoubleSignal, type DoubleUndoGrant } from "./claims"

/** How long a re-granted double may act: long enough for a conversation, bounded so a forgotten one closes itself. */
export const UNDO_GRANT_MS = 30 * 60_000
export const UNDO_ACTION = "recordDoubleUndo"

type Doors = { readonly dayId: string; readonly workersId: string }

/** What pressing Talk to the double does: open it as it is — its window's grant still stands, or a re-grant does —, or mint the one-claim grant first. */
export type UndoPlan =
  | { readonly kind: "open"; readonly doubleId: string }
  | { readonly kind: "mint"; readonly doubleId: string; readonly grant: DoubleUndoGrant; readonly brief: string }

const epochOf = (claimId: string, at: string): string =>
  `double-undo-${createHash("sha256").update(JSON.stringify([claimId, at])).digest("hex").slice(0, 48)}`

const isClosed = (book: DoubleClaimBook, claim: DoubleSignal): boolean =>
  book.closedEpochs.some((entry) => entry.workerId === claim.sessionId && entry.epoch === claim.epoch)

const standingGrantOf = (book: DoubleClaimBook, claimId: string, at: number): DoubleUndoGrant | undefined =>
  (book.undoGrants ?? []).find((grant) => grant.claimId === claimId && grant.state === "active" && grant.undone === undefined && Date.parse(grant.until) > at)

/** The doors the double used on this claim, and the one that records its undo: a question's are Workers' answer doors on the Worker; a ticket's is taking the ticket back. */
export const undoScopeOf = (doors: Doors, claim: DoubleSignal): { resources: string[]; operations: string[] } => {
  const reading = [`actions.${doors.workersId}.readWorkerTranscript`, `actions.${doors.dayId}.${UNDO_ACTION}`]
  if (claim.ticket !== undefined) return { resources: [claim.sessionId, claim.ticket.proposalId], operations: [...reading, `actions.${doors.dayId}.${WITHDRAW_DOOR}`] }
  return { resources: [claim.sessionId], operations: [...reading, `actions.${doors.workersId}.answer`, `actions.${doors.workersId}.replyToWorker`] }
}

const OUTCOME_WORDS: Readonly<Record<DoubleDecision["outcome"], string>> = { answered: "answered", held: "held", declined: "declined", "nothing needed": "found nothing needed on", provisional: "decided provisionally on", folded: "folded into the pull request", "not needed": "set aside as not needed" }

/** A double that filed no account of its claim acted all the same: the brief says only that it answered. */
const accountOf = (decision: DoubleDecision | undefined): Pick<DoubleDecision, "outcome" | "question" | "answer" | "reason"> =>
  decision ?? { outcome: "answered", question: "the Worker's question", answer: "", reason: "" }

/** The double's brief for this mode (ruling): undo or correct your own earlier decision, only — and never say to the Worker who answered or why. */
export const undoBriefOf = (doors: Doors, claim: DoubleSignal, recorded: DoubleDecision | undefined, grant: DoubleUndoGrant): string => {
  const decision = accountOf(recorded)
  const asked = recorded === undefined ? decision.question : `"${decision.question}"`
  const what = claim.ticket === undefined ? asked : `the ticket the Worker suggested, "${claim.ticket.title}"`
  const answer = decision.answer === "" ? "" : ` with "${decision.answer}"`
  const because = decision.reason === "" ? "." : ` because ${decision.reason}`
  const door = claim.ticket === undefined
    ? `To correct it, use actions.${doors.workersId}.answer or actions.${doors.workersId}.replyToWorker on Worker ${claim.sessionId}, as before.`
    : `To take the ticket back, call actions.${doors.dayId}.${WITHDRAW_DOOR} with {"id": "${claim.ticket.proposalId}"}; Backlog withdraws it.`
  return [
    `The person reviewing your earlier decision is in this chat, about claim ${claim.id}: you ${OUTCOME_WORDS[decision.outcome]} ${what}${answer}${because}`,
    `Until ${grant.until} you may undo or correct your own earlier decision on this one claim — nothing else. ${door} You may read Worker ${claim.sessionId} through actions.${doors.workersId}.readWorkerTranscript.`,
    `Once you have undone or corrected it, or you and the person reviewing it agree it stands, record that once through actions.${doors.dayId}.${UNDO_ACTION} with the claimId, the workerId, what you did and why. That ends this permission.`,
    "Do not tell the Worker who answered before, or why.",
  ].join("\n\n")
}

/** Talk to the double (ruling): a double whose window closed is re-granted for this one claim under a fresh epoch; while its window's grant or a standing re-grant holds, it only opens. A claim no double was handed, or whose double retired, is refused. The double's own account is optional: the claim names its double. */
export const undoPlanOf = (book: DoubleClaimBook, claimId: string, at: number, doors: Doors): UndoPlan => {
  const claim = book.claims.find((entry) => entry.id === claimId)
  const decision = book.decisions.find((entry) => entry.claimId === claimId)
  const doubleId = decision?.doubleId ?? claim?.doubleId
  if (claim === undefined || doubleId === undefined) throw new Error("No double decided that.")
  if ((book.retiredDoubles ?? []).some((entry) => entry.doubleId === doubleId)) throw new Error("That double is archived.")
  if (!isClosed(book, claim) || standingGrantOf(book, claimId, at) !== undefined) return { kind: "open", doubleId }
  const since = new Date(at).toISOString()
  const grant: DoubleUndoGrant = { claimId, doubleId, epoch: epochOf(claimId, since), ...undoScopeOf(doors, claim),
    at: since, until: new Date(at + UNDO_GRANT_MS).toISOString(), state: "active" }
  return { kind: "mint", doubleId, grant, brief: undoBriefOf(doors, claim, decision, grant) }
}

/** Saved before the mint: a crash between the two leaves a record whose expiry revokes the epoch, minted or not. */
export const openUndoGrant = (book: DoubleClaimBook, grant: DoubleUndoGrant): DoubleClaimBook =>
  (book.undoGrants ?? []).some((entry) => entry.epoch === grant.epoch) ? book : { ...book, undoGrants: [...(book.undoGrants ?? []), grant] }

/** The re-grants to end now: out of time, or undone. */
export const undoGrantsToRevoke = (book: DoubleClaimBook, at: number): DoubleUndoGrant[] =>
  (book.undoGrants ?? []).filter((grant) => grant.state === "active" && (grant.undone !== undefined || Date.parse(grant.until) <= at))

/** Called only once the daemon confirmed the revocation. */
export const markUndoRevoked = (book: DoubleClaimBook, doubleId: string, epoch: string): DoubleClaimBook => {
  const grants = book.undoGrants ?? []
  if (!grants.some((grant) => grant.doubleId === doubleId && grant.epoch === epoch && grant.state === "active")) return book
  return { ...book, undoGrants: grants.map((grant) => (grant.doubleId === doubleId && grant.epoch === epoch ? { ...grant, state: "revoked" as const } : grant)) }
}

/** The double's own account of its undo, under a re-grant that still stands for that claim; saved once. */
export const recordUndo = (book: DoubleClaimBook, input: { claimId: string; workerId: string; what: string; reason: string }, doubleId: string, at: number): DoubleClaimBook => {
  const grant = standingGrantOf(book, input.claimId, at)
  const claim = book.claims.find((entry) => entry.id === input.claimId)
  if (grant === undefined || grant.doubleId !== doubleId || claim?.sessionId !== input.workerId) throw new Error("A double records an undo only for the claim it was re-granted.")
  if (input.what.trim() === "" || input.what.length > 2_000 || input.reason.length > 4_000) throw new Error("An undo says what was done, in at most 2,000 characters, and why.")
  const undone = { what: input.what, reason: input.reason, at: new Date(at).toISOString() }
  return { ...book, undoGrants: book.undoGrants!.map((entry) => (entry.epoch === grant.epoch ? { ...entry, undone } : entry)) }
}

/** The re-grant a double's withdraw rides on: standing, for a ticket claim on that proposal. */
export const undoTicketClaimOf = (book: DoubleClaimBook, doubleId: string, proposalId: string, at: number): DoubleSignal | undefined =>
  book.claims.find((entry) => entry.ticket?.proposalId === proposalId && standingGrantOf(book, entry.id, at)?.doubleId === doubleId)
