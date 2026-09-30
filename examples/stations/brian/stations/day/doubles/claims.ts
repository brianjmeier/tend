import { createHash } from "node:crypto"

import type { AfkWindow } from "../afk"
import type { DayWorkerFeed, DayWorkerLifecycleFact } from "../lib/day-worker-feed"
import type { DoubleCheckVerdict } from "./checker"
import { decodeDoubleCheckVerdict } from "./checker"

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
  readonly lifecycle: "resting" | "dialog-waiting" | "ticket-suggested"
  readonly signalAt: string
  /** Present exactly when the claim is a suggested ticket rather than a Worker's rest. */
  readonly ticket?: DoubleTicket
  /** Captured from Workers' publication when Day claimed this signal. */
  readonly inputRevision?: number
  /** Committed with the claim so a retry says identical words after a reload. */
  readonly mailBody: string
}

export type DoubleDecisionInput = {
  readonly claimId: string
  readonly workerId: string
  readonly outcome: "answered" | "held" | "declined" | "nothing needed"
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
  readonly reviewed: readonly string[]
  readonly checks: readonly ({ readonly claimId: string; readonly sessionId?: string } & Partial<DoubleCheckVerdict>)[]
  readonly escalations: readonly DoubleEscalation[]
  /** What each filed ticket claim asked Backlog, and what became of it. */
  readonly tickets?: readonly DoubleTicketFiling[]
  /** One-claim grants minted after Back so a double can undo its own decision (needs-you rulings). */
  readonly undoGrants?: readonly DoubleUndoGrant[]
  /** Doubles archived once their Worker retired and every answer they gave was reviewed. */
  readonly retiredDoubles?: readonly DoubleRetirement[]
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

export const EMPTY_DOUBLE_CLAIMS: DoubleClaimBook = { claims: [], doubleSessions: [], retiredSlots: [], decisions: [], closedEpochs: [], reviewed: [], checks: [], escalations: [] }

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

export const attachDoubleCheckSession = (book: DoubleClaimBook, claimId: string, sessionId: string): DoubleClaimBook => {
  if (!book.decisions.some((decision) => decision.claimId === claimId) || sessionId.length === 0) throw new Error("The double check has no decision or session.")
  const prior = book.checks.find((check) => check.claimId === claimId)
  if (prior?.sessionId === sessionId) return book
  if (prior?.sessionId !== undefined) throw new Error("This double decision already has a checker session.")
  return { ...book, checks: [...book.checks.filter((check) => check.claimId !== claimId), { ...prior, claimId, sessionId }] }
}

export const settleDoubleCheck = (book: DoubleClaimBook, claimId: string, verdict: DoubleCheckVerdict): DoubleClaimBook => {
  if (!book.decisions.some((decision) => decision.claimId === claimId)) throw new Error("The double check has no decision.")
  const bounded = decodeDoubleCheckVerdict(verdict)
  const prior = book.checks.find((check) => check.claimId === claimId)
  if (prior?.verdict !== undefined) return book
  return { ...book, checks: [...book.checks.filter((check) => check.claimId !== claimId), { ...prior, claimId, ...bounded }] }
}

const flattened = (facts: readonly DayWorkerLifecycleFact[]): DayWorkerLifecycleFact[] =>
  facts.flatMap((fact) => [fact, ...flattened(fact.children)])

const TICKET_ID_PARTS = (ticket: DoubleTicket | undefined): string[] => (ticket === undefined ? [] : [ticket.proposalId])

export const doubleSignalId = (signal: Pick<DoubleSignal, "epoch" | "sessionId" | "lifecycle" | "signalAt" | "ticket">): string =>
  `double-claim-${createHash("sha256")
    .update(JSON.stringify([signal.epoch, signal.sessionId, signal.lifecycle, signal.signalAt, ...TICKET_ID_PARTS(signal.ticket)]))
    .digest("hex")}`

/** A ticket claim holds a grant of its own: the Worker's grant for the window is minted once, and a daemon grant's scope never changes under its epoch. */
export const grantEpochOf = (claim: Pick<DoubleSignal, "id" | "epoch" | "ticket">): string =>
  claim.ticket === undefined ? claim.epoch : `double-ticket-${claim.id.slice("double-claim-".length, "double-claim-".length + 48)}`

/** Every grant epoch a window's claims were served under: the window's own, and each ticket claim's. */
export const grantEpochsOfWindow = (book: Pick<DoubleClaimBook, "claims">, epoch: string): string[] =>
  [...new Set([epoch, ...book.claims.filter((claim) => claim.epoch === epoch).map(grantEpochOf)])]

export const isTicketClaim = (claim: Pick<DoubleSignal, "ticket">): boolean => claim.ticket !== undefined

const claimKey = (claim: DoubleSignal): string => claim.id

const mailBodyFor = (signal: Pick<DoubleSignal, "id" | "sessionId" | "lifecycle" | "signalAt" | "ticket">): string => {
  if (signal.ticket !== undefined) {
    return `Claim ${signal.id}: Worker ${signal.sessionId} suggested a ticket at ${signal.signalAt} on its ${signal.ticket.kind} proposal ${signal.ticket.proposalId}: "${signal.ticket.title}". Decide under your mandate whether to file it, and file one decision for this claim.`
  }
  return `Claim ${signal.id}: Worker ${signal.sessionId} became ${signal.lifecycle} at ${signal.signalAt}. Read what changed, decide under your mandate, and file one decision for this claim.`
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
  ["answered", "held", "declined", "nothing needed"].includes(decision.outcome) &&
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

/** The decision is double-supplied. The daemon grant journal remains the fact
 * of which answer actions really ran; Catch up must reconcile the two. */
export const settleClaim = (book: DoubleClaimBook, input: DoubleDecisionInput, doubleId: string, recordedAt: string): DoubleClaimBook => {
  const claim = book.claims.find((entry) => entry.id === input.claimId && entry.sessionId === input.workerId)
  if (claim === undefined) throw new Error("That double claim is not for this Worker.")
  if (!decisionIsBounded(input) || doubleId.length === 0 || !Number.isFinite(Date.parse(recordedAt)) ||
      input.outcome === "answered" && input.answer.trim() === "" ||
      input.outcome !== "answered" && input.answer !== "" ||
      !hasDefaultItNeeds(claim, input) ||
      input.outcome === "answered" && input.performedInputJson === undefined) throw new Error("The double decision is malformed.")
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

export const reviewDoubleAnswers = (book: DoubleClaimBook, claimIds: readonly string[], verifiedDefaults: ReadonlySet<string> = new Set()): DoubleClaimBook => {
  const known = new Set([...book.decisions.filter((decision) => decision.outcome === "answered").map((decision) => decision.claimId), ...verifiedDefaults])
  if (claimIds.some((id) => !known.has(id))) throw new Error("Only a recorded answer can stand in Catch up.")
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
  value === "resting" || value === "dialog-waiting" || value === "ticket-suggested"
const decodeTicket = (value: unknown): DoubleTicket => {
  if (!isRecord(value) || (value.kind !== "north" && value.kind !== "goal") || !isText(value.proposalId, 200) || value.proposalId.length === 0 ||
      !isText(value.title, 200) || value.title.length === 0) throw malformedBook()
  return { kind: value.kind, proposalId: value.proposalId, title: value.title }
}
const ticketOf = (value: Record<string, unknown>): Pick<DoubleSignal, "ticket"> => {
  if ((value.lifecycle === "ticket-suggested") !== (value.ticket !== undefined)) throw malformedBook()
  return value.ticket === undefined ? {} : { ticket: decodeTicket(value.ticket) }
}
const isOutcome = (value: unknown): value is DoubleDecisionInput["outcome"] =>
  value === "answered" || value === "held" || value === "declined" || value === "nothing needed"
const isReach = (value: unknown): value is DoubleDecisionInput["reach"] =>
  value === "local" || value === "shared" || value === "product" || value === "architecture"

const decodeSignal = (value: unknown): DoubleSignal => {
  if (!isRecord(value) || !isText(value.slot, 200) || !isText(value.sessionId, 200) ||
      !(value.workerTitle === undefined || isText(value.workerTitle, 200)) ||
      !(value.doubleId === undefined || isText(value.doubleId, 200) && value.doubleId.length > 0) ||
      !isSignalLife(value.lifecycle) || !isText(value.signalAt, 50) ||
      !(value.inputRevision === undefined || Number.isSafeInteger(value.inputRevision) && (value.inputRevision as number) >= 0) ||
      !(value.mailBody === undefined || isText(value.mailBody, 1024) && value.mailBody.length > 0)) throw malformedBook()
  const signal = { epoch: claimEpochOf(value.epoch), slot: value.slot, sessionId: value.sessionId, workerTitle: value.workerTitle ?? value.slot,
    lifecycle: value.lifecycle, signalAt: value.signalAt, ...ticketOf(value) }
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
const laterPartsOf = (value: Record<string, unknown>, claims: readonly DoubleSignal[]): Pick<DoubleClaimBook, "tickets" | "undoGrants" | "retiredDoubles"> => {
  const parts: { tickets?: DoubleTicketFiling[]; undoGrants?: DoubleUndoGrant[]; retiredDoubles?: DoubleRetirement[] } = {}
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
  const rawChecks = value.checks ?? []
  const rawEscalations = value.escalations ?? []
  if (!Array.isArray(rawDecisions) || !Array.isArray(rawDoubleSessions) || !Array.isArray(rawClosed) || !Array.isArray(rawReviewed) ||
      !Array.isArray(rawChecks) || !Array.isArray(rawEscalations) ||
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
  const checks = rawChecks.map((entry: unknown) => {
    if (!isRecord(entry) || !isText(entry.claimId, 128) ||
        !(entry.sessionId === undefined || isText(entry.sessionId, 200) && entry.sessionId.length > 0) ||
        !(entry.verdict === undefined || entry.verdict === "stands" || entry.verdict === "waits") ||
        !(entry.reason === undefined || isText(entry.reason, 500) && entry.reason.trim().length > 0) ||
        (entry.verdict === undefined) !== (entry.reason === undefined) ||
        !decisions.some((decision) => decision.claimId === entry.claimId)) throw malformedBook()
    return { claimId: entry.claimId, ...(entry.sessionId === undefined ? {} : { sessionId: entry.sessionId }),
      ...(entry.verdict === undefined ? {} : { verdict: entry.verdict as DoubleCheckVerdict["verdict"], reason: entry.reason as string }) }
  })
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
      new Set(checks.map((entry) => entry.claimId)).size !== checks.length ||
      new Set(escalations.map((entry) => entry.claimId)).size !== escalations.length ||
      new Set(rawReviewed).size !== rawReviewed.length ||
      rawReviewed.some((id: string) => !decisions.some((decision) => decision.claimId === id &&
        (decision.outcome === "answered" || escalations.some((entry) => entry.claimId === id))))) throw malformedBook()
  return { claims, ...(value.doubleSessions === undefined && normalizedDoubleSessions.length === 0 ? {} : { doubleSessions: normalizedDoubleSessions }), retiredSlots: [...value.retiredSlots] as string[], decisions, closedEpochs, reviewed: rawReviewed as string[], checks, escalations, ...laterPartsOf(value, claims) }
}
