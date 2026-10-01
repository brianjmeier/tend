import { createHash } from "node:crypto"

import type { AfkWindow } from "../afk"
import type { DayWorkerFeed, DayWorkerLifecycleFact } from "../lib/day-worker-feed"

/** A ticket a Worker suggested (needs-you rulings): the proposal it rides on — a north's or a Goal's —, by its id, and the words. */
export type DoubleTicket = { readonly kind: "north" | "goal"; readonly proposalId: string; readonly title: string }

/** The Day action a double files each kind of suggestion through: Brian's own press, opened to it by a grant. */
export const TICKET_DOORS: Readonly<Record<DoubleTicket["kind"], string>> = { north: "fileProposalTicket", goal: "fileGoalTicket" }
/** The Day action that takes a double-filed ticket back, for the double undoing its own filing. */
export const WITHDRAW_DOOR = "withdrawFiledTicket"

export type DoubleSignal = {
  readonly id: string
  /** Saved before mint and delivery so an archived double can still be revoked. */
  readonly doubleId?: string
  /** Fresh authority generation, distinct even when AFK restarts in one ms. */
  readonly epoch: string
  readonly slot: string
  readonly sessionId: string
  readonly workerTitle: string
  readonly lifecycle: "resting" | "dialog-waiting" | "ticket-suggested" | "blocker-appeared"
  readonly signalAt: string
  /** Present exactly when the claim is a suggested ticket rather than a Worker's rest. */
  readonly ticket?: DoubleTicket
  /** Present exactly when the claim is a new blocker on work running tonight anyway (ruling 15, 2026-10-01): Backlog's words for it. */
  readonly blocker?: string
  /** Captured from Workers' publication when Day claimed this signal. */
  readonly inputRevision?: number
  /** Committed with the claim so a retry says identical words after a reload. */
  readonly mailBody: string
}

/** Brian, 2026-10-01: `provisional` is a choice taken under uncertainty — `answer` what was chosen, `reason` why, `undo` how to revisit it; `folded` and `not needed` set a suggested ticket aside — done in this pull request, or not wanted — with the reason. */
export const DOUBLE_OUTCOMES = ["answered", "held", "declined", "nothing needed", "provisional", "folded", "not needed"] as const
export type DoubleOutcome = (typeof DOUBLE_OUTCOMES)[number]

/** What each outcome is: whether it carries an answer, which kind of claim it may settle, and whether it sets a suggested ticket aside. One table, so a rule is a row. */
type OutcomeRule = { readonly hasAnswer: boolean; readonly on: "question" | "ticket" | "either"; readonly setsTicketAside: boolean }
const OUTCOME_RULES: Readonly<Record<DoubleOutcome, OutcomeRule>> = {
  answered: { hasAnswer: true, on: "either", setsTicketAside: false },
  held: { hasAnswer: false, on: "either", setsTicketAside: false },
  declined: { hasAnswer: false, on: "either", setsTicketAside: false },
  "nothing needed": { hasAnswer: false, on: "either", setsTicketAside: false },
  provisional: { hasAnswer: true, on: "question", setsTicketAside: false },
  folded: { hasAnswer: false, on: "ticket", setsTicketAside: true },
  "not needed": { hasAnswer: false, on: "ticket", setsTicketAside: true },
}

const isOutcome = (value: unknown): value is DoubleOutcome => DOUBLE_OUTCOMES.includes(value as DoubleOutcome)

/** Whether an outcome may settle this claim: a ticket set aside only on a ticket claim, a provisional choice only on a question. */
const isOutcomeFor = (claim: DoubleSignal, outcome: DoubleOutcome): boolean => {
  const on = OUTCOME_RULES[outcome].on
  return on === "either" || (on === "ticket") === isTicketClaim(claim)
}

/** Decisions Catch up lists as Brian's to mark, though nothing may have reached the worker: a provisional choice, a ticket set aside. */
export const isRecordedDecision = (decision: Pick<DoubleDecisionInput, "outcome">): boolean =>
  decision.outcome === "provisional" || OUTCOME_RULES[decision.outcome].setsTicketAside

/** The proposals whose suggested ticket a double set aside — folded or not needed — and Brian has not Changed: off his open list, still in Catch up. */
export const setAsideProposalsOf = (book: DoubleClaimBook): Set<string> => {
  const changed = new Set(book.changed ?? [])
  return new Set(book.decisions.flatMap((decision) => {
    const claim = book.claims.find((entry) => entry.id === decision.claimId)
    return OUTCOME_RULES[decision.outcome].setsTicketAside && !changed.has(decision.claimId) && claim?.ticket !== undefined ? [claim.ticket.proposalId] : []
  }))
}

export type DoubleDecisionInput = {
  readonly claimId: string
  readonly workerId: string
  readonly outcome: DoubleOutcome
  readonly question: string
  readonly options: readonly string[]
  readonly answer: string
  readonly reason: string
  readonly undo: string
  readonly reading?: string
  readonly reach: "local" | "shared" | "product" | "architecture"
  /** Exact input the double says it sent to Workers. Day compares its digest
   * with the daemon journal before treating the reported answer as observed. */
  readonly performedOperation?: string
  readonly performedInputJson?: string
  /** A refusal's optional, already-worded cheap fallback. Only local/shared
   * refusals can carry it to a timed escalation. */
  readonly proposedDefault?: string
  readonly inputRevision?: number
}

export type DoubleDecision = DoubleDecisionInput & { readonly doubleId: string; readonly recordedAt: string }

export type DoubleClaimBook = {
  readonly claims: readonly DoubleSignal[]
  /** Committed before mint or mail, so archive cannot hide an active grant's owner. */
  readonly doubleSessions?: readonly { workerId: string; epoch: string; doubleId: string }[]
  readonly retiredSlots: readonly string[]
  readonly decisions: readonly DoubleDecision[]
  /** Saved only after the daemon confirms that worker's epoch is revoked. */
  readonly closedEpochs: readonly { workerId: string; epoch: string }[]
  /** Claims whose answer Brian marked Stands or Change. */
  readonly reviewed: readonly string[]
  readonly escalations: readonly DoubleEscalation[]
  /** What each filed ticket claim asked Backlog, and what became of it. */
  readonly tickets?: readonly DoubleTicketFiling[]
  /** One-claim grants minted after Back so a double can undo its own decision (needs-you rulings). */
  readonly undoGrants?: readonly DoubleUndoGrant[]
  /** Doubles archived once their Worker retired and every answer they gave was reviewed. */
  readonly retiredDoubles?: readonly DoubleRetirement[]
  /** Day's review of each call a double made under a reviewed grant, saved before the verdict returns (the gate). */
  readonly reviews?: readonly DoubleReview[]
  /** Claims Brian marked Change rather than Stands: a ticket set aside comes back to his list. */
  readonly changed?: readonly string[]
  /** One standing checker per reviewed session — a double, or the assistant — reused across its calls (Brian, 2026-10-01). */
  readonly reviewers?: readonly Reviewer[]
  /** The one nudge Day sent a double that rested with the claim open, and whether it rested so again after it (nudge.ts). */
  readonly nudges?: readonly DoubleNudge[]
}

export type DoubleNudge = { readonly claimId: string; readonly state: "sent" | "silent"; readonly at: string }

/** A long-standing checker: whose calls it judges (`owner`), its session, the workers it holds a read grant on, the last item of the owner's transcript it was shown (`seen`), and when it was spawned. */
export type Reviewer = { readonly owner: string; readonly checkerId: string; readonly workers: readonly string[]; readonly seen: string; readonly at: string }

/** One reviewed call: the claim it was judged under, the call's identity as the daemon journals it — so the journal entry joins it —, the words it would put to the worker, and the verdict with the checker session that gave it. */
export type DoubleReview = {
  readonly claimId: string
  readonly doubleId: string
  readonly operation: string
  readonly resource: string
  readonly grantEpoch: string
  readonly inputHash: string
  readonly said: string
  readonly question: string
  readonly verdict: "allow" | "refuse"
  readonly reason: string
  readonly checkerId?: string
  readonly at: string
}

/** `withdraw` is "" until Change or the double's undo asks Backlog to take the ticket back. */
export type DoubleTicketFiling = { readonly claimId: string; readonly requestId: string; readonly key: string; readonly refusal: string; readonly withdraw: "" | "asked" | "withdrawn" | "refused" }
export type DoubleUndoGrant = {
  readonly claimId: string
  readonly doubleId: string
  readonly epoch: string
  readonly resources: readonly string[]
  readonly operations: readonly string[]
  readonly at: string
  readonly until: string
  readonly state: "active" | "revoked"
  readonly undone?: { readonly what: string; readonly reason: string; readonly at: string }
}
export type DoubleRetirement = { readonly doubleId: string; readonly workerId: string; readonly at: string }

export type DoubleEscalation = { readonly claimId: string; readonly state: "pending" | "sent" | "suppressed"; readonly at?: string }

export const EMPTY_DOUBLE_CLAIMS: DoubleClaimBook = { claims: [], doubleSessions: [], retiredSlots: [], decisions: [], closedEpochs: [], reviewed: [], escalations: [] }

export const assignDouble = (book: DoubleClaimBook, workerId: string, epoch: string, doubleId: string): DoubleClaimBook => {
  const claims = book.claims.filter((claim) => claim.sessionId === workerId && claim.epoch === epoch)
  if (doubleId.length === 0 || doubleId.length > 200 || claims.length === 0) {
    throw new Error("Day has no claim or double for that Worker epoch.")
  }
  const prior = book.doubleSessions?.find((entry) => entry.workerId === workerId && entry.epoch === epoch)
  if (prior !== undefined && prior.doubleId !== doubleId ||
      claims.some((claim) => claim.doubleId !== undefined && claim.doubleId !== doubleId) ||
      book.decisions.some((decision) => claims.some((claim) => claim.id === decision.claimId) && decision.doubleId !== doubleId)) {
    throw new Error("Day's Worker epoch has conflicting double identities.")
  }
  if (prior !== undefined && claims.every((claim) => claim.doubleId === doubleId)) return book
  return { ...book,
    claims: book.claims.map((claim) => claim.sessionId === workerId && claim.epoch === epoch ? { ...claim, doubleId } : claim),
    doubleSessions: prior === undefined ? [...book.doubleSessions ?? [], { workerId, epoch, doubleId }] : book.doubleSessions,
  }
}

/** Saved once per review, before its verdict returns; the same review again is the same record. */
export const recordReview = (book: DoubleClaimBook, review: DoubleReview): DoubleClaimBook => {
  const bounded = decodeReview(book.claims)(review)
  const reviews = book.reviews ?? []
  return reviews.some((each) => JSON.stringify(each) === JSON.stringify(bounded)) ? book : { ...book, reviews: [...reviews, bounded] }
}

const flattened = (facts: readonly DayWorkerLifecycleFact[]): DayWorkerLifecycleFact[] =>
  facts.flatMap((fact) => [fact, ...flattened(fact.children)])

const TICKET_ID_PARTS = (ticket: DoubleTicket | undefined): string[] => (ticket === undefined ? [] : [ticket.proposalId])
const BLOCKER_ID_PARTS = (blocker: string | undefined): string[] => (blocker === undefined ? [] : [blocker])

export const doubleSignalId = (signal: Pick<DoubleSignal, "epoch" | "sessionId" | "lifecycle" | "signalAt" | "ticket" | "blocker">): string =>
  `double-claim-${createHash("sha256")
    .update(JSON.stringify([signal.epoch, signal.sessionId, signal.lifecycle, signal.signalAt, ...TICKET_ID_PARTS(signal.ticket), ...BLOCKER_ID_PARTS(signal.blocker)]))
    .digest("hex")}`

/** A ticket claim holds a grant of its own: the Worker's grant for the window is minted once, and a daemon grant's scope never changes under its epoch. */
export const grantEpochOf = (claim: Pick<DoubleSignal, "id" | "epoch" | "ticket">): string =>
  claim.ticket === undefined ? claim.epoch : `double-ticket-${claim.id.slice("double-claim-".length, "double-claim-".length + 48)}`

/** Every grant epoch a window's claims were served under: the window's own, and each ticket claim's. */
export const grantEpochsOfWindow = (book: Pick<DoubleClaimBook, "claims">, epoch: string): string[] =>
  [...new Set([epoch, ...book.claims.filter((claim) => claim.epoch === epoch).map(grantEpochOf)])]

export const isTicketClaim = (claim: Pick<DoubleSignal, "ticket">): boolean => claim.ticket !== undefined

const claimKey = (claim: DoubleSignal): string => claim.id

const mailBodyFor = (signal: Pick<DoubleSignal, "id" | "sessionId" | "lifecycle" | "signalAt" | "ticket" | "blocker">): string => {
  if (signal.blocker !== undefined) {
    return `Claim ${signal.id}: a new blocker appeared on the work in session ${signal.sessionId}: "${signal.blocker}". The work was running over the blockers known before; this one is new. Judge whether the agent should pause until it clears, leaning towards pausing, or carry on with what it does not touch. Tell the agent, and record a provisional decision for this claim if it carries on.`
  }
  if (signal.ticket !== undefined) {
    return `Claim ${signal.id}: the agent in session ${signal.sessionId} suggested a separate ticket at ${signal.signalAt} on its ${signal.ticket.kind} proposal ${signal.ticket.proposalId}: "${signal.ticket.title}". First ask whether it needs a ticket at all: file it, fold it into this pull request, or drop it as not needed, and record folded or not needed for this claim.`
  }
  return `Claim ${signal.id}: session ${signal.sessionId} became ${signal.lifecycle} at ${signal.signalAt}. Read what changed and keep the work moving toward its goal. A question you hold or a provisional decision you take is recorded for this claim.`
}

/** Pure claim transition. Publication freshness, AFK epoch, and signal time
 * gate claims; durable state suppresses repeated ticks and survives restarts. */
export const claimSignals = (
  book: DoubleClaimBook,
  feed: DayWorkerFeed,
  openWindow: Pick<AfkWindow, "epoch" | "from"> | undefined,
): { readonly book: DoubleClaimBook; readonly added: readonly DoubleSignal[] } => {
  if (feed.status !== "fresh" || openWindow === undefined) return { book, added: [] }
  const known = new Set(book.claims.map(claimKey))
  const retired = new Set(book.retiredSlots)
  const added: DoubleSignal[] = []
  const eligible = flattened(feed.workers)
  for (const worker of eligible) if (worker.lifecycle === "retired") retired.add(worker.slot)
  for (const worker of eligible) {
    const signal = signalOf(worker, openWindow, retired)
    if (signal === undefined || known.has(claimKey(signal))) continue
    known.add(claimKey(signal))
    added.push(signal)
  }
  if (added.length === 0 && retired.size === book.retiredSlots.length) return { book, added }
  return {
    book: { ...book, claims: [...book.claims, ...added], retiredSlots: [...retired] },
    added,
  }
}

/** A new blocker on work running tonight anyway, as Night reads it (ruling 15, 2026-10-01). */
export type BlockerSuggestion = { readonly workerId: string; readonly slot: string; readonly workerTitle: string; readonly at: number; readonly blocker: string }

const blockerSignalOf = (suggestion: BlockerSuggestion, window: Pick<AfkWindow, "epoch">): DoubleSignal => {
  const signal = { epoch: window.epoch, slot: suggestion.slot, sessionId: suggestion.workerId, workerTitle: suggestion.workerTitle,
    lifecycle: "blocker-appeared" as const, signalAt: new Date(suggestion.at).toISOString(), blocker: suggestion.blocker }
  const id = doubleSignalId(signal)
  return { ...signal, id, mailBody: mailBodyFor({ ...signal, id }) }
}

/** Ruling 15: each new blocker on a worker running tonight anyway is claimed for its double once per window — the double, not Day, judges whether the worker pauses. */
export const claimBlockers = (
  book: DoubleClaimBook,
  blockers: readonly BlockerSuggestion[],
  openWindow: Pick<AfkWindow, "epoch" | "from"> | undefined,
): { readonly book: DoubleClaimBook; readonly added: readonly DoubleSignal[] } => {
  if (openWindow === undefined) return { book, added: [] }
  const known = new Set(book.claims.map(claimKey))
  const retired = new Set(book.retiredSlots)
  const added = blockers.filter((blocker) => !retired.has(blocker.slot)).map((blocker) => blockerSignalOf(blocker, openWindow)).filter((signal) => !known.has(claimKey(signal)))
  if (added.length === 0) return { book, added }
  return { book: { ...book, claims: [...book.claims, ...added] }, added }
}

/** A ticket a Worker suggested, as Day holds it on the Worker's proposal. */
export type TicketSuggestion = { readonly workerId: string; readonly slot: string; readonly workerTitle: string; readonly at: number; readonly ticket: DoubleTicket }

const ticketSignalOf = (suggestion: TicketSuggestion, window: Pick<AfkWindow, "epoch">): DoubleSignal => {
  const signal = { epoch: window.epoch, slot: suggestion.slot, sessionId: suggestion.workerId, workerTitle: suggestion.workerTitle,
    lifecycle: "ticket-suggested" as const, signalAt: new Date(suggestion.at).toISOString(), ticket: suggestion.ticket }
  const id = doubleSignalId(signal)
  return { ...signal, id, mailBody: mailBodyFor({ ...signal, id }) }
}

/** Needs-you rulings: every ticket a Worker suggested that is still unfiled — while he is away, or before and left waiting — is claimed for its double once per window: the double carries on with his work as he would. */
export const claimTicketSuggestions = (
  book: DoubleClaimBook,
  suggestions: readonly TicketSuggestion[],
  openWindow: Pick<AfkWindow, "epoch" | "from"> | undefined,
): { readonly book: DoubleClaimBook; readonly added: readonly DoubleSignal[] } => {
  if (openWindow === undefined) return { book, added: [] }
  const known = new Set(book.claims.map(claimKey))
  const retired = new Set(book.retiredSlots)
  const added = suggestions
    .filter((suggestion) => !retired.has(suggestion.slot))
    .map((suggestion) => ticketSignalOf(suggestion, openWindow))
    .filter((signal) => !known.has(claimKey(signal)))
  if (added.length === 0) return { book, added }
  return { book: { ...book, claims: [...book.claims, ...added] }, added }
}

const signalOf = (worker: DayWorkerLifecycleFact, window: Pick<AfkWindow, "epoch" | "from">, retired: ReadonlySet<string>): DoubleSignal | undefined => {
  if (retired.has(worker.slot) || worker.sessionId === null || worker.signalAt === undefined) return undefined
  if (worker.lifecycle !== "resting" && worker.lifecycle !== "dialog-waiting") return undefined
  const signalTime = Date.parse(worker.signalAt)
  if (!Number.isFinite(signalTime) || signalTime <= window.from) return undefined
  const signal = { epoch: window.epoch, slot: worker.slot, sessionId: worker.sessionId, workerTitle: worker.title, lifecycle: worker.lifecycle, signalAt: worker.signalAt,
    ...(worker.inputRevision === undefined ? {} : { inputRevision: worker.inputRevision }) }
  const id = doubleSignalId(signal)
  return { ...signal, id, mailBody: mailBodyFor({ ...signal, id }) }
}

const decisionIsBounded = (decision: DoubleDecisionInput): boolean =>
  decision.question.length <= 2_000 && decision.answer.length <= 2_000 &&
  decision.reason.length <= 4_000 && decision.undo.length <= 1_000 &&
  (decision.reading === undefined || decision.reading.length <= 4_000) &&
  (decision.proposedDefault === undefined || decision.proposedDefault.length > 0 && decision.proposedDefault.length <= 2_000) &&
  (decision.inputRevision === undefined || Number.isSafeInteger(decision.inputRevision) && decision.inputRevision >= 0) &&
  decision.options.length <= 12 && decision.options.every((option) => option.length > 0 && option.length <= 300) &&
  isOutcome(decision.outcome) &&
  ["local", "shared", "product", "architecture"].includes(decision.reach) &&
  (decision.performedOperation === undefined && decision.performedInputJson === undefined ||
    typeof decision.performedOperation === "string" && decision.performedOperation.length <= 128 &&
    typeof decision.performedInputJson === "string" && decision.performedInputJson.length <= 16_384 && isJsonObject(decision.performedInputJson))

const isJsonObject = (text: string): boolean => {
  try {
    const parsed: unknown = JSON.parse(text)
    return parsed !== null && typeof parsed === "object" && !Array.isArray(parsed)
  } catch { return false }
}

const isSameDecision = (standing: DoubleDecision, input: DoubleDecisionInput, doubleId: string): boolean =>
  standing.doubleId === doubleId && standing.claimId === input.claimId && standing.workerId === input.workerId &&
  standing.outcome === input.outcome && standing.question === input.question && standing.answer === input.answer &&
  standing.reason === input.reason && standing.undo === input.undo && standing.reach === input.reach &&
  standing.reading === input.reading &&
  standing.performedOperation === input.performedOperation && standing.performedInputJson === input.performedInputJson &&
  standing.proposedDefault === input.proposedDefault && standing.inputRevision === input.inputRevision &&
  standing.options.length === input.options.length && standing.options.every((option, index) => option === input.options[index])

const isRefusal = (input: DoubleDecisionInput): boolean => input.outcome === "held" || input.outcome === "declined"

/** A held question waits a minute for its default; a held ticket simply stays Brian's to file, so it carries none. */
const hasDefaultItNeeds = (claim: DoubleSignal, input: DoubleDecisionInput): boolean => {
  if (isTicketClaim(claim)) return input.proposedDefault === undefined && input.inputRevision === undefined
  if (!isRefusal(input)) return true
  if ((input.proposedDefault === undefined) !== (input.inputRevision === undefined)) return false
  return !(input.reach === "local" || input.reach === "shared") || input.proposedDefault !== undefined
}

/** The decision is the double's optional account. The daemon grant journal is
 * the fact of which calls ran; Catch up joins the account onto them. */
export const settleClaim = (book: DoubleClaimBook, input: DoubleDecisionInput, doubleId: string, recordedAt: string): DoubleClaimBook => {
  const claim = book.claims.find((entry) => entry.id === input.claimId && entry.sessionId === input.workerId)
  if (claim === undefined) throw new Error("That double claim is not for this Worker.")
  if (!decisionIsBounded(input) || doubleId.length === 0 || !Number.isFinite(Date.parse(recordedAt)) ||
      OUTCOME_RULES[input.outcome].hasAnswer === (input.answer.trim() === "") ||
      !isOutcomeFor(claim, input.outcome) ||
      isRecordedDecision(input) && input.reason.trim() === "" ||
      input.outcome === "provisional" && input.undo.trim() === "" ||
      !hasDefaultItNeeds(claim, input)) throw new Error("The double decision is malformed.")
  const previous = book.decisions.find((entry) => entry.claimId === input.claimId)
  if (previous !== undefined) {
    if (!isSameDecision(previous, input, doubleId)) throw new Error("This claim already has a different decision.")
    return book
  }
  const eligible = (input.outcome === "held" || input.outcome === "declined") &&
    (input.reach === "local" || input.reach === "shared") && input.proposedDefault !== undefined &&
    claim.inputRevision !== undefined && claim.inputRevision === input.inputRevision
  return { ...book, decisions: [...book.decisions, { ...input, doubleId, recordedAt }],
    escalations: eligible ? [...book.escalations, { claimId: input.claimId, state: "pending" }] : book.escalations }
}

export const finishDoubleEscalation = (book: DoubleClaimBook, claimId: string, state: "sent" | "suppressed", at: string): DoubleClaimBook => {
  const prior = book.escalations.find((entry) => entry.claimId === claimId)
  if (prior?.state !== "pending") return book
  if (!Number.isFinite(Date.parse(at))) throw new Error("Invalid double escalation time.")
  return { ...book, escalations: book.escalations.map((entry) => entry.claimId === claimId ? { claimId, state, at } : entry) }
}

export const markDoubleEpochClosed = (book: DoubleClaimBook, workerId: string, epoch: string): DoubleClaimBook => {
  if (!book.claims.some((claim) => claim.sessionId === workerId && claim.epoch === epoch)) throw new Error("Day has no double claim for that Worker epoch.")
  if (book.closedEpochs.some((entry) => entry.workerId === workerId && entry.epoch === epoch)) return book
  return { ...book, closedEpochs: [...book.closedEpochs, { workerId, epoch }] }
}

export const rememberDouble = (book: DoubleClaimBook, workerId: string, epoch: string, doubleId: string): DoubleClaimBook => {
  if (doubleId.length === 0 || doubleId.length > 200) throw new Error("The double session id is malformed.")
  const claims = book.claims.filter((claim) => claim.sessionId === workerId && claim.epoch === epoch)
  if (claims.length === 0) throw new Error("Day has no double claim for that Worker epoch.")
  if (claims.some((claim) => claim.doubleId !== undefined && claim.doubleId !== doubleId)) throw new Error("Day's Worker epoch has conflicting double identities.")
  if (claims.every((claim) => claim.doubleId === doubleId)) return book
  return { ...book, claims: book.claims.map((claim) => claim.sessionId === workerId && claim.epoch === epoch ? { ...claim, doubleId } : claim) }
}

/** `answered` is what Catch up lists as Brian's to mark: an answer the daemon journal shows reached the worker, or a decision recorded as one. */
export const reviewDoubleAnswers = (book: DoubleClaimBook, claimIds: readonly string[], answered: ReadonlySet<string>): DoubleClaimBook => {
  if (claimIds.some((id) => !answered.has(id) || !book.claims.some((claim) => claim.id === id))) throw new Error("Only an answer that reached the worker can stand in Catch up.")
  const reviewed = new Set([...book.reviewed, ...claimIds])
  return reviewed.size === book.reviewed.length ? book : { ...book, reviewed: [...reviewed] }
}

const claimEpochOf = (value: unknown): string => {
  if (typeof value === "string" && value.length > 0 && value.length <= 128) return value
  if (typeof value === "number" && Number.isFinite(value)) return `legacy-${value.toString(36)}`
  throw malformedBook()
}

const malformedBook = (): Error => new Error("Day's double claims are malformed.")
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)
const isText = (value: unknown, max = 2_000): value is string =>
  typeof value === "string" && value.length <= max
const isSignalLife = (value: unknown): value is DoubleSignal["lifecycle"] =>
  value === "resting" || value === "dialog-waiting" || value === "ticket-suggested" || value === "blocker-appeared"
const blockerOf = (value: Record<string, unknown>): Pick<DoubleSignal, "blocker"> => {
  if ((value.lifecycle === "blocker-appeared") !== (value.blocker !== undefined)) throw malformedBook()
  if (value.blocker === undefined) return {}
  if (!isText(value.blocker, 1_000) || value.blocker.length === 0) throw malformedBook()
  return { blocker: value.blocker }
}
/** Change, not Stands: kept beside `reviewed` so a ticket set aside returns to the list. */
export const markDoubleChanged = (book: DoubleClaimBook, claimId: string): DoubleClaimBook => {
  if (!book.claims.some((claim) => claim.id === claimId)) throw new Error("Day has no double claim by that id.")
  const changed = book.changed ?? []
  return changed.includes(claimId) ? book : { ...book, changed: [...changed, claimId] }
}

/** The reviewer saved for its owner, replacing the one it had. */
export const withReviewer = (book: DoubleClaimBook, reviewer: Reviewer): DoubleClaimBook => {
  const bounded = decodeReviewer(reviewer)
  const standing = book.reviewers ?? []
  const prior = standing.find((each) => each.owner === bounded.owner)
  if (prior !== undefined && JSON.stringify(prior) === JSON.stringify(bounded)) return book
  return { ...book, reviewers: [...standing.filter((each) => each.owner !== bounded.owner), bounded] }
}

const decodeReviewer = (value: unknown): Reviewer => {
  if (!isRecord(value) || !isLabel(value.owner) || !isLabel(value.checkerId) || !Array.isArray(value.workers) || value.workers.length > 512 ||
      !value.workers.every(isLabel) || !isText(value.seen, 200) || !isInstantText(value.at)) throw malformedBook()
  return { owner: value.owner, checkerId: value.checkerId, workers: [...value.workers as string[]], seen: value.seen, at: value.at }
}

const decodeTicket = (value: unknown): DoubleTicket => {
  if (!isRecord(value) || (value.kind !== "north" && value.kind !== "goal") || !isText(value.proposalId, 200) || value.proposalId.length === 0 ||
      !isText(value.title, 200) || value.title.length === 0) throw malformedBook()
  return { kind: value.kind, proposalId: value.proposalId, title: value.title }
}
const ticketOf = (value: Record<string, unknown>): Pick<DoubleSignal, "ticket"> => {
  if ((value.lifecycle === "ticket-suggested") !== (value.ticket !== undefined)) throw malformedBook()
  return value.ticket === undefined ? {} : { ticket: decodeTicket(value.ticket) }
}
const isReach = (value: unknown): value is DoubleDecisionInput["reach"] =>
  value === "local" || value === "shared" || value === "product" || value === "architecture"

const decodeSignal = (value: unknown): DoubleSignal => {
  if (!isRecord(value) || !isText(value.slot, 200) || !isText(value.sessionId, 200) ||
      !(value.workerTitle === undefined || isText(value.workerTitle, 200)) ||
      !(value.doubleId === undefined || isText(value.doubleId, 200) && value.doubleId.length > 0) ||
      !isSignalLife(value.lifecycle) || !isText(value.signalAt, 50) ||
      !(value.inputRevision === undefined || Number.isSafeInteger(value.inputRevision) && (value.inputRevision as number) >= 0) ||
      !(value.mailBody === undefined || isText(value.mailBody, 2_048) && value.mailBody.length > 0)) throw malformedBook()
  const signal = { epoch: claimEpochOf(value.epoch), slot: value.slot, sessionId: value.sessionId, workerTitle: value.workerTitle ?? value.slot,
    lifecycle: value.lifecycle, signalAt: value.signalAt, ...ticketOf(value), ...blockerOf(value) }
  const id = doubleSignalId(signal)
  if (value.id !== undefined && value.id !== id) throw malformedBook()
  return { ...signal, ...(value.doubleId === undefined ? {} : { doubleId: value.doubleId }), ...(value.inputRevision === undefined ? {} : { inputRevision: value.inputRevision as number }), id, mailBody: value.mailBody ?? mailBodyFor({ ...signal, id }) }
}

const decodeDecision = (value: unknown, claims: readonly DoubleSignal[]): DoubleDecision => {
  if (!isRecord(value) || !isText(value.claimId, 128) || !isText(value.workerId, 200) ||
      !isText(value.doubleId, 200) || !isText(value.recordedAt, 50) ||
      !isOutcome(value.outcome) || !isReach(value.reach) ||
      !isText(value.question) || !Array.isArray(value.options) || !value.options.every((option: unknown) => isText(option, 300)) ||
      !isText(value.answer) || !isText(value.reason, 4_000) || !isText(value.undo, 1_000) ||
      !(value.reading === undefined || isText(value.reading, 4_000)) ||
      !(value.performedOperation === undefined || isText(value.performedOperation, 128)) ||
      !(value.performedInputJson === undefined || isText(value.performedInputJson, 16_384)) ||
      !(value.proposedDefault === undefined || isText(value.proposedDefault, 2_000)) ||
      !(value.inputRevision === undefined || Number.isSafeInteger(value.inputRevision) && (value.inputRevision as number) >= 0)) throw malformedBook()
  const decision: DoubleDecision = {
    claimId: value.claimId, workerId: value.workerId, doubleId: value.doubleId, recordedAt: value.recordedAt,
    outcome: value.outcome, reach: value.reach, question: value.question, options: value.options as string[],
    answer: value.answer, reason: value.reason, undo: value.undo,
    ...(value.reading === undefined ? {} : { reading: value.reading }),
    ...(value.performedOperation === undefined ? {} : { performedOperation: value.performedOperation }),
    ...(value.performedInputJson === undefined ? {} : { performedInputJson: value.performedInputJson }),
    ...(value.proposedDefault === undefined ? {} : { proposedDefault: value.proposedDefault as string }),
    ...(value.inputRevision === undefined ? {} : { inputRevision: value.inputRevision as number }),
  }
  if (!decisionIsBounded(decision) || !Number.isFinite(Date.parse(decision.recordedAt)) ||
      !claims.some((claim) => claim.id === decision.claimId && claim.sessionId === decision.workerId)) throw malformedBook()
  return decision
}

const decodeClosedEpoch = (value: unknown, claims: readonly DoubleSignal[]): { workerId: string; epoch: string } => {
  if (!isRecord(value) || !isText(value.workerId, 200) || !isText(value.epoch, 128) ||
      !claims.some((claim) => claim.sessionId === value.workerId && claim.epoch === value.epoch)) throw malformedBook()
  return { workerId: value.workerId, epoch: value.epoch }
}

const isInstantText = (value: unknown): value is string => isText(value, 50) && Number.isFinite(Date.parse(value))
const isLabel = (value: unknown): value is string => isText(value, 128) && value.length > 0
const WITHDRAWS: readonly DoubleTicketFiling["withdraw"][] = ["", "asked", "withdrawn", "refused"]

const decodeTicketFiling = (claims: readonly DoubleSignal[]) => (value: unknown): DoubleTicketFiling => {
  if (!isRecord(value) || !isText(value.claimId, 128) || !isText(value.requestId, 200) || value.requestId.length === 0 ||
      !isText(value.key, 200) || !isText(value.refusal, 1_000) || !WITHDRAWS.includes(value.withdraw as DoubleTicketFiling["withdraw"]) ||
      !claims.some((claim) => claim.id === value.claimId && isTicketClaim(claim))) throw malformedBook()
  return { claimId: value.claimId, requestId: value.requestId, key: value.key, refusal: value.refusal, withdraw: value.withdraw as DoubleTicketFiling["withdraw"] }
}

const decodeUndone = (value: unknown): DoubleUndoGrant["undone"] => {
  if (!isRecord(value) || !isText(value.what, 2_000) || !isText(value.reason, 4_000) || !isInstantText(value.at)) throw malformedBook()
  return { what: value.what, reason: value.reason, at: value.at }
}

const decodeUndoGrant = (claims: readonly DoubleSignal[]) => (value: unknown): DoubleUndoGrant => {
  if (!isRecord(value) || !isText(value.claimId, 128) || !isText(value.doubleId, 200) || value.doubleId.length === 0 || !isLabel(value.epoch) ||
      !Array.isArray(value.resources) || value.resources.length === 0 || !value.resources.every(isLabel) ||
      !Array.isArray(value.operations) || value.operations.length === 0 || !value.operations.every(isLabel) ||
      !isInstantText(value.at) || !isInstantText(value.until) || (value.state !== "active" && value.state !== "revoked") ||
      !claims.some((claim) => claim.id === value.claimId)) throw malformedBook()
  return { claimId: value.claimId, doubleId: value.doubleId, epoch: value.epoch, resources: [...value.resources as string[]], operations: [...value.operations as string[]],
    at: value.at, until: value.until, state: value.state, ...(value.undone === undefined ? {} : { undone: decodeUndone(value.undone) }) }
}

const decodeRetirement = (value: unknown): DoubleRetirement => {
  if (!isRecord(value) || !isText(value.doubleId, 200) || value.doubleId.length === 0 || !isText(value.workerId, 200) || !isInstantText(value.at)) throw malformedBook()
  return { doubleId: value.doubleId, workerId: value.workerId, at: value.at }
}

/** The parts a later slice added, each absent from a book written before it. */
const decodeReview = (claims: readonly DoubleSignal[]) => (value: unknown): DoubleReview => {
  if (!isRecord(value) || !claims.some((claim) => claim.id === value.claimId) || !isLabel(value.doubleId) || !isLabel(value.operation) || !isLabel(value.resource) ||
      !isLabel(value.grantEpoch) || !isLabel(value.inputHash) || !isText(value.said, 2_000) || !isText(value.question, 2_000) ||
      (value.verdict !== "allow" && value.verdict !== "refuse") || !isText(value.reason, 2_000) || value.reason.trim() === "" ||
      !(value.checkerId === undefined || isLabel(value.checkerId)) || !isInstantText(value.at)) throw malformedBook()
  return { claimId: value.claimId as string, doubleId: value.doubleId, operation: value.operation, resource: value.resource, grantEpoch: value.grantEpoch,
    inputHash: value.inputHash, said: value.said, question: value.question, verdict: value.verdict, reason: value.reason,
    ...(value.checkerId === undefined ? {} : { checkerId: value.checkerId }), at: value.at }
}

const decodeNudge = (claims: readonly DoubleSignal[]) => (value: unknown): DoubleNudge => {
  if (!isRecord(value) || !claims.some((claim) => claim.id === value.claimId) || (value.state !== "sent" && value.state !== "silent") || !isInstantText(value.at)) throw malformedBook()
  return { claimId: value.claimId as string, state: value.state, at: value.at }
}

const laterPartsOf = (value: Record<string, unknown>, claims: readonly DoubleSignal[]): Pick<DoubleClaimBook, "tickets" | "undoGrants" | "retiredDoubles" | "reviews" | "changed" | "reviewers" | "nudges"> => {
  const parts: { tickets?: DoubleTicketFiling[]; undoGrants?: DoubleUndoGrant[]; retiredDoubles?: DoubleRetirement[]; reviews?: DoubleReview[]; changed?: string[]; reviewers?: Reviewer[]; nudges?: DoubleNudge[] } = {}
  if (value.nudges !== undefined) {
    if (!Array.isArray(value.nudges)) throw malformedBook()
    parts.nudges = value.nudges.map(decodeNudge(claims))
    if (new Set(parts.nudges.map((entry) => entry.claimId)).size !== parts.nudges.length) throw malformedBook()
  }
  if (value.changed !== undefined) {
    if (!Array.isArray(value.changed) || !value.changed.every((id: unknown) => isText(id, 128) && claims.some((claim) => claim.id === id))) throw malformedBook()
    parts.changed = [...new Set(value.changed as string[])]
  }
  if (value.reviewers !== undefined) {
    if (!Array.isArray(value.reviewers)) throw malformedBook()
    parts.reviewers = value.reviewers.map(decodeReviewer)
    if (new Set(parts.reviewers.map((entry) => entry.owner)).size !== parts.reviewers.length) throw malformedBook()
  }
  if (value.tickets !== undefined) {
    if (!Array.isArray(value.tickets)) throw malformedBook()
    parts.tickets = value.tickets.map(decodeTicketFiling(claims))
    if (new Set(parts.tickets.map((entry) => entry.claimId)).size !== parts.tickets.length) throw malformedBook()
  }
  if (value.undoGrants !== undefined) {
    if (!Array.isArray(value.undoGrants)) throw malformedBook()
    parts.undoGrants = value.undoGrants.map(decodeUndoGrant(claims))
    if (new Set(parts.undoGrants.map((entry) => JSON.stringify([entry.doubleId, entry.epoch]))).size !== parts.undoGrants.length) throw malformedBook()
  }
  if (value.retiredDoubles !== undefined) {
    if (!Array.isArray(value.retiredDoubles)) throw malformedBook()
    parts.retiredDoubles = value.retiredDoubles.map(decodeRetirement)
    if (new Set(parts.retiredDoubles.map((entry) => entry.doubleId)).size !== parts.retiredDoubles.length) throw malformedBook()
  }
  if (value.reviews !== undefined) {
    if (!Array.isArray(value.reviews)) throw malformedBook()
    parts.reviews = value.reviews.map(decodeReview(claims))
  }
  return parts
}

export const decodeDoubleClaimBook = (value: unknown): DoubleClaimBook => {
  if (!isRecord(value) || !Array.isArray(value.claims) || !Array.isArray(value.retiredSlots) ||
      !value.retiredSlots.every((slot: unknown) => isText(slot, 200))) throw malformedBook()
  const claims = value.claims.map(decodeSignal)
  const rawDecisions = value.decisions ?? []
  const rawDoubleSessions = value.doubleSessions ?? []
  const rawClosed = value.closedEpochs ?? []
  const rawReviewed = value.reviewed ?? []
  const rawEscalations = value.escalations ?? []
  if (!Array.isArray(rawDecisions) || !Array.isArray(rawDoubleSessions) || !Array.isArray(rawClosed) || !Array.isArray(rawReviewed) ||
      !Array.isArray(rawEscalations) ||
      !rawReviewed.every((id: unknown) => isText(id, 128))) throw malformedBook()
  const doubleSessions: NonNullable<DoubleClaimBook["doubleSessions"]>[number][] = rawDoubleSessions.map((entry: unknown) => {
    if (!isRecord(entry) || !isText(entry.workerId, 200) || !isText(entry.epoch, 128) || !isText(entry.doubleId, 200) ||
        entry.workerId.length === 0 || entry.epoch.length === 0 || entry.doubleId.length === 0 ||
        !claims.some((claim) => claim.sessionId === entry.workerId && claim.epoch === entry.epoch)) throw malformedBook()
    return { workerId: entry.workerId, epoch: entry.epoch, doubleId: entry.doubleId }
  })
  if (new Set(doubleSessions.map((entry) => JSON.stringify([entry.workerId, entry.epoch]))).size !== doubleSessions.length) throw malformedBook()
  const assigned = new Map(doubleSessions.map((entry) => [JSON.stringify([entry.workerId, entry.epoch]), entry]))
  for (const [index, raw] of value.claims.entries()) {
    const legacyId = (raw as Record<string, unknown>).doubleId
    if (legacyId === undefined || legacyId === null) continue
    if (!isText(legacyId, 200) || legacyId.length === 0) throw malformedBook()
    const claim = claims[index]!
    const key = JSON.stringify([claim.sessionId, claim.epoch])
    const prior = assigned.get(key)
    if (prior !== undefined && prior.doubleId !== legacyId) throw malformedBook()
    assigned.set(key, { workerId: claim.sessionId, epoch: claim.epoch, doubleId: legacyId })
  }
  const normalizedDoubleSessions = [...assigned.values()]
  const decisions = rawDecisions.map((entry) => decodeDecision(entry, claims))
  for (const decision of decisions) {
    const claim = claims.find((entry) => entry.id === decision.claimId)!
    const double = assigned.get(JSON.stringify([claim.sessionId, claim.epoch]))
    if (double !== undefined && double.doubleId !== decision.doubleId) throw malformedBook()
  }
  const closedEpochs = rawClosed.map((entry) => decodeClosedEpoch(entry, claims))
  const escalations: DoubleEscalation[] = rawEscalations.map((entry: unknown) => {
    if (!isRecord(entry) || !isText(entry.claimId, 128) ||
        (entry.state !== "pending" && entry.state !== "sent" && entry.state !== "suppressed") ||
        !(entry.at === undefined || isText(entry.at, 50) && Number.isFinite(Date.parse(entry.at))) ||
        !decisions.some((decision) => decision.claimId === entry.claimId &&
          (decision.outcome === "held" || decision.outcome === "declined") &&
          (decision.reach === "local" || decision.reach === "shared") &&
          decision.proposedDefault !== undefined && claims.some((claim) => claim.id === decision.claimId &&
            claim.inputRevision !== undefined && claim.inputRevision === decision.inputRevision))) throw malformedBook()
    return { claimId: entry.claimId, state: entry.state, ...(entry.at === undefined ? {} : { at: entry.at }) }
  })
  if (new Set(claims.map((claim) => claim.id)).size !== claims.length ||
      new Set(decisions.map((entry) => entry.claimId)).size !== decisions.length ||
      new Set(closedEpochs.map((entry) => JSON.stringify([entry.workerId, entry.epoch]))).size !== closedEpochs.length ||
      new Set(escalations.map((entry) => entry.claimId)).size !== escalations.length ||
      new Set(rawReviewed).size !== rawReviewed.length ||
      rawReviewed.some((id: string) => !claims.some((claim) => claim.id === id))) throw malformedBook()
  return { claims, ...(value.doubleSessions === undefined && normalizedDoubleSessions.length === 0 ? {} : { doubleSessions: normalizedDoubleSessions }), retiredSlots: [...value.retiredSlots] as string[], decisions, closedEpochs, reviewed: rawReviewed as string[], escalations, ...laterPartsOf(value, claims) }
}
