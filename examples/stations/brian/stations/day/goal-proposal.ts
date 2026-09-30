// A Worker may suggest a new Goal, a revision, or attachment to a Goal. Only
// Brian's explicit approval chooses the target and whether its source block
// attaches. A suggested ticket survives that approval as a separate action.

import { createGoal, reviseGoal } from "./goal"
import type { Goal } from "./goal"
import type { Asked } from "./asked"
import { boundedLine, exactKeys, isRecord, isTimestamp } from "./lib/decode"
import { decodeResolved } from "./lib/published-items"
import { lineOf } from "./log"
import type { State } from "./memory"
import type { WorkerStart } from "./start"
import { writtenOf, type Instant } from "./time"

export type WorkerSeat = { sessionId: string; slot: string; requestId?: string }
export type GoalProposalSource = { worker: string; slot: string; requestId: string; block: string }
export type GoalProposalIntent =
  | { kind: "new"; line: string; repository?: string }
  | { kind: "existing"; goalId: string; basedOnRevision: number; line?: string }
export type ProposingGoal = { id: string; intent: { kind: "new"; line: string; repository?: string } | { kind: "existing"; goalId: string; line?: string }; ticket?: string }
export type GoalTicket = { title: string; filing: "suggested" | "asked"; note: string; attempts: number }

type ProposalBase = { id: string; source: GoalProposalSource; intent: GoalProposalIntent; at: Instant }
export type GoalProposal =
  | (ProposalBase & { status: "pending"; ticket: GoalTicket | null })
  | (ProposalBase & { status: "approved"; approvedAt: Instant; approvedGoalId: string; attachedToBlock: boolean; ticket: GoalTicket })
export type GoalProposalState = State
export type GoalApproval = {
  target: { kind: "new"; id: string; repository?: string } | { kind: "existing"; id: string; expectedRevision: number }
  attachToBlock: boolean
  editedLine?: string
}
export type GoalTicketRequest = { id: string; proposalId: string; title: string }
export type GoalTicketOutcome = { kind: "filed"; key: string } | { kind: "refused"; reason: string }

const STORE = "day.json"
const MAX_LINE = 200
const MAX_NOTE = 1_000
const isLine = (value: unknown): value is string => boundedLine(value, MAX_LINE)
const isInstant = (value: number): boolean => Number.isSafeInteger(value)
const isRevision = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value > 0
const refuse = (reason: string): never => { throw new Error(reason) }

const seatMatchesStart = (start: WorkerStart, seat: WorkerSeat): boolean =>
  (start.state === "accepted" || start.state === "started") &&
  start.slot === seat.slot &&
  (seat.requestId === undefined || start.requestId === seat.requestId)

/** The session id comes from authenticated caller identity; seats come from Workers' roster. */
const sourceOf = (state: State, worker: string, seats: readonly WorkerSeat[]): GoalProposalSource => {
  const matched = seats.filter((seat) => seat.sessionId === worker)
    .flatMap((seat) => state.starts.filter((start) => seatMatchesStart(start, seat)).map((start) => ({ seat, start })))
  if (matched.length !== 1) return refuse("Not on today's roster.")
  const { seat, start } = matched[0]!
  if (!state.blocks.some((block) => block.id === start.block)) return refuse("The Worker's block is no longer in the day.")
  return { worker, slot: seat.slot, requestId: start.requestId, block: start.block }
}

const intentOf = (goals: readonly Goal[], input: ProposingGoal["intent"]): GoalProposalIntent => {
  if (input.kind === "new") {
    if (!isLine(input.line)) return refuse("A proposed Goal is one line of at most 200 characters.")
    if (input.repository !== undefined && !isLine(input.repository)) return refuse("A Goal repository is one line of at most 200 characters.")
    return { kind: "new", line: input.line, ...(input.repository === undefined ? {} : { repository: input.repository }) }
  }
  if (!isLine(input.goalId) || (input.line !== undefined && !isLine(input.line))) return refuse("An existing Goal proposal needs a Goal id and, if revised, one line.")
  const goal = goals.find((entry) => entry.id === input.goalId)
  if (goal === undefined) return refuse(`There is no Goal ${input.goalId} to propose.`)
  return { kind: "existing", goalId: goal.id, basedOnRevision: goal.revision, ...(input.line === undefined ? {} : { line: input.line }) }
}

/** Proposing changes neither Goals nor blocks. A pending proposal is durable. */
export const proposeGoal = (state: GoalProposalState, worker: string, seats: readonly WorkerSeat[], input: ProposingGoal, at: Instant): GoalProposalState => {
  if (!isInstant(at) || !isLine(input.id) || state.goalProposals.some((each) => each.id === input.id)) return refuse("A Goal proposal needs a new id and a valid instant.")
  const source = sourceOf(state, worker, seats)
  const intent = intentOf(state.goals, input.intent)
  const title = input.ticket ?? ""
  if (title !== "" && !isLine(title)) return refuse("A suggested ticket is one line of at most 200 characters.")
  const ticket: GoalTicket | null = title === "" ? null : { title, filing: "suggested", note: "", attempts: 0 }
  return { ...state, goalProposals: [...state.goalProposals, { id: input.id, status: "pending", source, intent, at, ticket }] }
}

const proposalIn = (state: GoalProposalState, id: string): GoalProposal =>
  state.goalProposals.find((entry) => entry.id === id) ?? refuse("That Goal proposal is no longer standing.")

const without = (state: GoalProposalState, id: string): GoalProposal[] => state.goalProposals.filter((entry) => entry.id !== id)

type PendingGoalProposal = Extract<GoalProposal, { status: "pending" }>

const goalsOnApproval = (goals: Goal[], proposal: PendingGoalProposal, decision: GoalApproval, at: Instant): Goal[] => {
  const target = decision.target
  if (target.kind === "new") {
    const line = decision.editedLine ?? proposal.intent.line
    if (line === undefined) return refuse("Creating a Goal needs its line.")
    const repository = target.repository ?? (proposal.intent.kind === "new" ? proposal.intent.repository : undefined)
    return createGoal(goals, { id: target.id, line, at, proposedBy: proposal.source.worker, ...(repository === undefined ? {} : { repository }) })
  }
  const current = goals.find((goal) => goal.id === target.id)
  if (current === undefined) return refuse(`There is no Goal ${target.id} to approve.`)
  if (!isRevision(target.expectedRevision) || current.revision !== target.expectedRevision) return refuse(`Goal ${target.id} changed since this approval was prepared.`)
  const line = decision.editedLine ?? (proposal.intent.kind === "existing" && proposal.intent.goalId === target.id ? proposal.intent.line : undefined)
  return line === undefined ? goals : reviseGoal(goals, target.id, line, at, proposal.source.worker)
}

const blocksOnApproval = (state: State, proposal: PendingGoalProposal, decision: GoalApproval): State["blocks"] => {
  if (!decision.attachToBlock) return state.blocks
  if (!state.blocks.some((block) => block.id === proposal.source.block)) return refuse("The Worker's block is no longer in the day.")
  return state.blocks.map((block) => block.id === proposal.source.block ? { ...block, goalId: decision.target.id } : block)
}

const proposalsOnApproval = (state: State, proposal: PendingGoalProposal, decision: GoalApproval, at: Instant): GoalProposal[] => {
  const ticket = proposal.ticket
  if (ticket === null) return without(state, proposal.id)
  return state.goalProposals.map((entry) => entry.id === proposal.id
    ? { ...proposal, status: "approved", approvedAt: at, approvedGoalId: decision.target.id, attachedToBlock: decision.attachToBlock, ticket }
    : entry)
}

/** Approval is one pure decision: chosen Goal, optional revision, source block only if explicitly requested. */
export const approveGoalProposal = (state: GoalProposalState, id: string, decision: GoalApproval, at: Instant): GoalProposalState => {
  const proposal = proposalIn(state, id)
  if (proposal.status !== "pending") return refuse("This Goal proposal was already approved.")
  if (!isInstant(at) || at < proposal.at) return refuse("Approval needs an instant after the proposal.")
  if (typeof decision?.attachToBlock !== "boolean") return refuse("Approval must say whether to attach the source block.")
  const target = decision.target
  if (target === undefined || !isLine(target.id)) return refuse("Approval must choose a Goal target.")
  if (target.kind !== "new" && target.kind !== "existing") return refuse("Approval must choose a Goal target.")
  if (decision.editedLine !== undefined && !isLine(decision.editedLine)) return refuse("An edited Goal is one line of at most 200 characters.")
  return {
    ...state,
    goals: goalsOnApproval(state.goals, proposal, decision, at),
    blocks: blocksOnApproval(state, proposal, decision),
    goalProposals: proposalsOnApproval(state, proposal, decision, at),
  }
}

/** A pending filing cannot be dismissed before Backlog answers. */
export const dismissGoalProposal = (state: GoalProposalState, id: string): GoalProposalState => {
  const proposal = proposalIn(state, id)
  if (proposal.ticket?.filing === "asked") return refuse("The ticket is being filed; wait for Backlog's answer before dismissing it.")
  return { ...state, goalProposals: without(state, id) }
}

const askedTicketOf = (state: GoalProposalState, proposal: GoalProposal, standing: GoalTicket): { state: GoalProposalState; request: GoalTicketRequest } => {
  if (standing.filing === "asked") return refuse("The ticket is already being filed.")
  const attempts = standing.attempts + 1
  if (!Number.isSafeInteger(attempts)) return refuse("The ticket has too many filing attempts.")
  const ticket: GoalTicket = { ...standing, filing: "asked", note: "", attempts }
  return {
    state: { ...state, goalProposals: state.goalProposals.map((entry) => entry.id === proposal.id ? { ...proposal, ticket } as GoalProposal : entry) },
    request: { id: `goal-ticket-${proposal.id}-${attempts}`, proposalId: proposal.id, title: ticket.title },
  }
}

/** Explicit user press to file. The caller opens this request before saving its returned state. */
export const askGoalTicket = (state: GoalProposalState, id: string): { state: GoalProposalState; request: GoalTicketRequest } => {
  const proposal = proposalIn(state, id)
  if (proposal.status !== "approved") return refuse("Approve the Goal before filing its suggested ticket.")
  return askedTicketOf(state, proposal, proposal.ticket)
}

/** Needs-you rulings: a Worker's double may file the ticket its Worker suggested before Brian has decided the Goal; the Goal suggestion stays his. */
export const askSuggestedGoalTicket = (state: GoalProposalState, id: string): { state: GoalProposalState; request: GoalTicketRequest } => {
  const proposal = proposalIn(state, id)
  if (proposal.ticket === null) return refuse("This Goal suggestion carries no ticket.")
  return askedTicketOf(state, proposal, proposal.ticket)
}

const isFiling = (proposal: GoalProposal): boolean => proposal.ticket?.filing === "asked"

/** A filed suggestion leaves the attention list — a pending Goal suggestion stays, without its ticket; a refusal remains actionable. */
export const settleGoalTicket = (state: GoalProposalState, id: string, outcome: GoalTicketOutcome): GoalProposalState => {
  const proposal = proposalIn(state, id)
  if (!isFiling(proposal)) return refuse("This ticket was not awaiting a filing answer.")
  const standing = proposal.ticket!
  if (outcome.kind === "filed") {
    if (!isLine(outcome.key)) return refuse("A filed ticket needs the publisher's key.")
    if (proposal.status === "approved") return { ...state, goalProposals: without(state, id) }
    return { ...state, goalProposals: state.goalProposals.map((entry) => entry.id === id ? { ...proposal, ticket: null } : entry) }
  }
  if (typeof outcome.reason !== "string" || outcome.reason.length === 0 || outcome.reason.length > MAX_NOTE) return refuse("A ticket refusal needs a reason.")
  const ticket: GoalTicket = { ...standing, filing: "suggested", note: outcome.reason }
  return { ...state, goalProposals: state.goalProposals.map((entry) => entry.id === id ? { ...proposal, ticket } as GoalProposal : entry) }
}

const filingAnswer = (outcome: NonNullable<ReturnType<Asked["get"]>>): GoalTicketOutcome => {
  if (outcome.state === "refused") return { kind: "refused", reason: outcome.refusal }
  const filed = decodeResolved(outcome.state === "settled" ? outcome.result : null)
  return filed.item === null ? { kind: "refused", reason: "Nothing was filed." } : { kind: "filed", key: filed.item.key }
}

/** Hear each answered filing once; a refused suggestion remains for another press. */
export const hearGoalTicketAnswers = (state: GoalProposalState, asked: Asked, at: Instant): GoalProposalState => {
  let next = state
  const answered = state.goalProposals.filter(isFiling).flatMap((proposal) => {
    const ticket = proposal.ticket!
    const outcome = asked.get(`goal-ticket-${proposal.id}-${ticket.attempts}`)
    return outcome === undefined || outcome.state === "pending" ? [] : [{ proposal, ticket, answer: filingAnswer(outcome) }]
  })
  for (const { proposal, ticket, answer } of answered) {
    next = settleGoalTicket(next, proposal.id, answer)
    const words = answer.kind === "filed"
      ? `filed as a ticket · ${ticket.title} · ${answer.key}`
      : `not filed · ${ticket.title} · ${answer.reason}`
    next = { ...next, log: [...next.log, lineOf(at, words)] }
  }
  return next
}

export const encodeGoalProposal = (proposal: GoalProposal) => ({
  id: proposal.id, status: proposal.status, source: { ...proposal.source }, intent: { ...proposal.intent }, at: writtenOf(proposal.at),
  ticket: proposal.ticket === null ? null : { ...proposal.ticket },
  ...(proposal.status === "approved" ? { approvedAt: writtenOf(proposal.approvedAt), approvedGoalId: proposal.approvedGoalId, attachedToBlock: proposal.attachedToBlock } : {}),
})

const isSource = (value: unknown): value is GoalProposalSource => isRecord(value) && exactKeys(value, ["worker", "slot", "requestId", "block"]) && isLine(value.worker) && isLine(value.slot) && isLine(value.requestId) && isLine(value.block)
const isIntent = (value: unknown): value is GoalProposalIntent => {
  if (!isRecord(value)) return false
  if (value.kind === "new") return exactKeys(value, ["kind", "line"], ["repository"]) && isLine(value.line) && (value.repository === undefined || isLine(value.repository))
  return value.kind === "existing" && exactKeys(value, ["kind", "goalId", "basedOnRevision"], ["line"]) && isLine(value.goalId) && isRevision(value.basedOnRevision) && (value.line === undefined || isLine(value.line))
}
const isTicket = (value: unknown): value is GoalTicket => isRecord(value) && exactKeys(value, ["title", "filing", "note", "attempts"]) && isLine(value.title) && (value.filing === "suggested" || value.filing === "asked") && typeof value.note === "string" && value.note.length <= MAX_NOTE && typeof value.attempts === "number" && Number.isSafeInteger(value.attempts) && value.attempts >= 0 && (value.filing !== "asked" || value.attempts > 0)
const invalid = (): never => refuse(`A Goal proposal in ${STORE} is not one: Worker and block provenance, a Goal intent, UTC instants and a valid ticket state are required.`)

export const decodeGoalProposal = (value: unknown): GoalProposal => {
  if (!isRecord(value) || !isLine(value.id) || !isSource(value.source) || !isIntent(value.intent) || !isTimestamp(value.at) || (value.ticket !== null && !isTicket(value.ticket))) return invalid()
  const base = { id: value.id, source: { ...value.source }, intent: { ...value.intent }, at: Date.parse(value.at) }
  const ticket = value.ticket === null ? null : { ...value.ticket }
  if (value.status === "pending" && exactKeys(value, ["id", "status", "source", "intent", "at", "ticket"])) return { ...base, status: "pending", ticket }
  if (value.status === "approved" && exactKeys(value, ["id", "status", "source", "intent", "at", "ticket", "approvedAt", "approvedGoalId", "attachedToBlock"]) && ticket !== null && isTimestamp(value.approvedAt) && Date.parse(value.approvedAt) >= base.at && isLine(value.approvedGoalId) && typeof value.attachedToBlock === "boolean") {
    return { ...base, status: "approved", approvedAt: Date.parse(value.approvedAt), approvedGoalId: value.approvedGoalId, attachedToBlock: value.attachedToBlock, ticket }
  }
  return invalid()
}
