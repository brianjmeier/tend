// proposal.ts — a north a worker proposes for its block's scope, standing until Brian agrees it, edits it or dismisses it. Only a worker Day stamped into a block may propose — placed by the request Day asked Workers by, or the slot Workers answered with, joined to the session on Workers' roster — and a block that belongs to a project proposes for that project alone. Agreeing writes the north through agreeNorth, Brian the approver, the history keeping whose proposal it was; a ticket the proposal suggests is filed only on Brian's press, as a `file-ticket` request in the publisher's inbox, read back on a later tick. The record, its states and the approval are code; the words are the worker's. None of it is an entry in the edit history. Imports block, lib/decode, lib/published-items, log, north, start, time; types from lib/caller, lib/requests, memory. No Tend import; nothing here reaches node.

import { titleOf } from "./block"
import type { Caller } from "./lib/caller"
import { boundedLine, isRecord, isString, isTimestamp } from "./lib/decode"
import { decodeResolved, FILE_TICKET, type FileTicket, type Items } from "./lib/published-items"
import type { Inbox, Outcome } from "./lib/requests"
import { lineOf, refersToNorth } from "./log"
import type { State } from "./memory"
import { agreeNorth, SCOPE_KINDS, type Scope, type ScopeKind } from "./north"
import { isStarting, projectOf, type WorkerStart } from "./start"
import { writtenOf, type Instant } from "./time"

/** The ticket a proposal suggests: its words, and where filing it stands — suggested until Brian presses, asked of the publisher, filed (`note` the key it printed) or refused (`note` the reason). */
export type SuggestedTicket = { title: string; filing: "suggested" | "asked" | "filed" | "refused"; note: string }
export type NorthProposal = { id: string; scope: Scope; line: string; proposedBy: string; block: string; at: Instant; ticket: SuggestedTicket }
/** What a worker hands over: the scope, the line, and the words of a ticket it suggests. */
export type Proposing = { scope: Scope; line: string; ticket?: string }
/** A worker as Workers' roster places it: its slot, its session once it has one, the request it was asked by. */
export type Seat = { slot: string; sessionId?: string; requestId?: string }

export const NO_TICKET: SuggestedTicket = { title: "", filing: "suggested", note: "" }

const STORE = "day.json"
const LINE_AT_MOST = 200
const FILINGS: readonly SuggestedTicket["filing"][] = ["suggested", "asked", "filed", "refused"]

export const hasTicket = (proposal: NorthProposal): boolean => proposal.ticket.title !== ""

const ticketRequestOf = (id: string): string => `file-${id}`

const isSeatOf = (start: WorkerStart, sessionId: string) => (seat: Seat): boolean =>
  seat.sessionId === sessionId && (seat.requestId === start.requestId || (start.state === "accepted" && seat.slot === start.slot))

/** The block a session works for Day: the one whose start placed it, or none. */
export const stampedBlockOf = (starts: readonly WorkerStart[], seats: readonly Seat[], sessionId: string): string =>
  starts.filter(isStarting).find((start) => seats.some(isSeatOf(start, sessionId)))?.block ?? ""

const refuse = (reason: string): never => {
  throw new Error(reason)
}

const isScope = (value: Scope): boolean => SCOPE_KINDS.includes(value.kind as ScopeKind) && boundedLine(value.id, LINE_AT_MOST) && boundedLine(value.name, LINE_AT_MOST)

const idFor = (state: State, at: Instant): string => {
  const taken = new Set(state.proposals.map((proposal) => proposal.id))
  let index = 0
  while (taken.has(`p-${at.toString(36)}-${index}`)) index += 1
  return `p-${at.toString(36)}-${index}`
}

/** A block's scope, when it has one: the project it belongs to. A line of text has none. */
const scopeOfBlock = (state: State, blockId: string, items: Items): { id: string; name: string } => {
  const block = state.blocks.find((each) => each.id === blockId)
  const id = block === undefined ? "" : projectOf(block.name, items)
  const name = items.items.find((item) => item.kind === "project" && item.id === id)?.title ?? id
  return { id, name }
}

const isOtherScope = (owned: { id: string }, scope: Scope): boolean => owned.id !== "" && (scope.kind !== "project" || scope.id !== owned.id)

const isSameProposal = (scope: Scope, proposedBy: string) => (proposal: NorthProposal): boolean =>
  proposal.proposedBy === proposedBy && proposal.scope.kind === scope.kind && proposal.scope.id === scope.id

/** A worker's proposal: refused unless Day stamped the caller into a block, for its block's scope and in one line; its own earlier proposal for that scope replaced. */
export const proposedState = (state: State, caller: Caller, proposing: Proposing, seats: readonly Seat[], items: Items, at: Instant): State => {
  if (caller.kind === "user") return refuse("Brian writes a north with ✎ or +; proposing one is a worker's act.")
  const blockId = stampedBlockOf(state.starts, seats, caller.sessionId)
  if (blockId === "") return refuse("Not on today's roster.")
  if (!isScope(proposing.scope)) return refuse("A scope is a project, a repo or a station, with its id and its name, each one line.")
  if (!boundedLine(proposing.line, LINE_AT_MOST)) return refuse(`A north is one line of at most ${LINE_AT_MOST} characters, with nothing around it.`)
  const words = proposing.ticket ?? ""
  if (words !== "" && !boundedLine(words, LINE_AT_MOST)) return refuse(`A suggested ticket is one line of at most ${LINE_AT_MOST} characters, with nothing around it.`)
  const owned = scopeOfBlock(state, blockId, items)
  if (isOtherScope(owned, proposing.scope)) return refuse(`Your block answers to the north of ${owned.name}: propose it for that scope.`)
  const scope: Scope = { kind: proposing.scope.kind, id: proposing.scope.id, name: proposing.scope.name }
  const proposal: NorthProposal = { id: idFor(state, at), scope, line: proposing.line, proposedBy: caller.sessionId, block: blockId, at, ticket: { ...NO_TICKET, title: words } }
  return {
    ...state,
    proposals: [...state.proposals.filter((each) => !isSameProposal(scope, caller.sessionId)(each)), proposal],
    log: [...state.log, lineOf(at, `north proposed · ${scope.name} · ${proposal.line}`)],
  }
}

const proposalIn = (state: State, id: string): NorthProposal => state.proposals.find((proposal) => proposal.id === id) ?? refuse("That proposal is no longer standing.")

const withoutProposal = (state: State, id: string): NorthProposal[] => state.proposals.filter((proposal) => proposal.id !== id)

/** Brian's agree: the proposed line — or, edited, his own — written through agreeNorth as a new revision, whose proposal it was kept in the history; the proposal gone. */
export const agreedProposalState = (state: State, id: string, edited: string, at: Instant): State => {
  const proposal = proposalIn(state, id)
  const line = edited === "" ? proposal.line : edited
  const agreed = agreeNorth(state.norths, { scope: proposal.scope, line, steer: [], approver: { kind: "user" }, at, proposedBy: proposal.proposedBy })
  const proposals = withoutProposal(state, id)
  if (agreed.approval === null) return { ...state, proposals }
  return {
    ...state,
    norths: agreed.norths,
    approvals: [...state.approvals, agreed.approval],
    proposals,
    log: [...state.log, lineOf(at, `north agreed · ${proposal.scope.name} · ${line}`, refersToNorth(proposal.scope))],
  }
}

export const dismissedState = (state: State, id: string, at: Instant): State => {
  const proposal = proposalIn(state, id)
  return { ...state, proposals: withoutProposal(state, id), log: [...state.log, lineOf(at, `north proposal dismissed · ${proposal.scope.name} · ${proposal.line}`)] }
}

const withTicket = (state: State, id: string, ticket: SuggestedTicket): NorthProposal[] => state.proposals.map((proposal) => (proposal.id === id ? { ...proposal, ticket } : proposal))

/** Brian's press to file the suggested ticket: the request opened in the publisher's inbox, the ticket asked until it answers. */
export const ticketAskedState = (state: State, id: string, inbox: Pick<Inbox, "open">, from: string, at: Instant): State => {
  const proposal = proposalIn(state, id)
  if (!hasTicket(proposal)) return refuse("This proposal suggests no ticket.")
  if (proposal.ticket.filing === "asked" || proposal.ticket.filing === "filed") return refuse("The ticket is already asked for.")
  inbox.open<FileTicket>(FILE_TICKET, { title: proposal.ticket.title }, { id: ticketRequestOf(id), from })
  return { ...state, proposals: withTicket(state, id, { ...proposal.ticket, filing: "asked", note: "" }), log: [...state.log, lineOf(at, `filing as a ticket · ${proposal.ticket.title}`)] }
}

type Answered = { id: string; ticket: SuggestedTicket; log: string }

const answeredOf = (proposal: NorthProposal, outcome: Outcome<unknown>): Answered => {
  const { title } = proposal.ticket
  if (outcome.state === "refused") return { id: proposal.id, ticket: { title, filing: "refused", note: outcome.refusal }, log: `not filed · ${title} · ${outcome.refusal}` }
  const filed = decodeResolved(outcome.state === "settled" ? outcome.result : null)
  if (filed.item === null) return { id: proposal.id, ticket: { title, filing: "refused", note: "Nothing was filed." }, log: `not filed · ${title} · Nothing was filed.` }
  return { id: proposal.id, ticket: { title, filing: "filed", note: filed.item.key }, log: `filed as a ticket · ${title} · ${filed.item.key}` }
}

const isAsked = (proposal: NorthProposal): boolean => proposal.ticket.filing === "asked"

/** One tick's reading of the publisher's answers for suggested tickets: each asked one filed with its key, or refused with the reason. Save the state, then forget `answered`. */
export const ticketsFiledState = (state: State, inbox: Pick<Inbox, "status">, at: Instant): { state: State; answered: string[] } => {
  const answers = state.proposals.filter(isAsked).flatMap((proposal): Answered[] => {
    const outcome = inbox.status(ticketRequestOf(proposal.id))?.outcome ?? { state: "pending" }
    return outcome.state === "pending" ? [] : [answeredOf(proposal, outcome)]
  })
  if (answers.length === 0) return { state, answered: [] }
  const byId = new Map(answers.map((answer) => [answer.id, answer.ticket]))
  return {
    state: { ...state, proposals: state.proposals.map((proposal) => ({ ...proposal, ticket: byId.get(proposal.id) ?? proposal.ticket })), log: [...state.log, ...answers.map((answer) => lineOf(at, answer.log))] },
    answered: answers.map((answer) => ticketRequestOf(answer.id)),
  }
}

/** The words a block's title gives a proposal row: whose block it came from. */
export const blockTitleOf = (state: State, proposal: NorthProposal): string => {
  const block = state.blocks.find((each) => each.id === proposal.block)
  return block === undefined ? "" : titleOf(block.name)
}

export const encodeProposal = (proposal: NorthProposal) => ({ ...proposal, scope: { ...proposal.scope }, at: writtenOf(proposal.at), ticket: { ...proposal.ticket } })

const isTicket = (value: unknown): value is SuggestedTicket =>
  isRecord(value) && isString(value.title) && FILINGS.includes(value.filing as SuggestedTicket["filing"]) && isString(value.note)

const isWrittenScope = (value: unknown): value is Scope => isRecord(value) && isScope(value as Scope)

const isWrittenProposal = (value: unknown): value is ReturnType<typeof encodeProposal> =>
  isRecord(value) && boundedLine(value.id, LINE_AT_MOST) && isWrittenScope(value.scope) && boundedLine(value.line, LINE_AT_MOST) &&
  boundedLine(value.proposedBy, LINE_AT_MOST) && boundedLine(value.block, LINE_AT_MOST) && isTimestamp(value.at) && isTicket(value.ticket)

export const decodeProposal = (value: unknown): NorthProposal => {
  if (!isWrittenProposal(value)) return refuse(`A north proposal in ${STORE} is not one: an id, a scope, one line, who proposed it from which block, a UTC instant and the ticket it suggests.`)
  return {
    id: value.id,
    scope: { kind: value.scope.kind, id: value.scope.id, name: value.scope.name },
    line: value.line,
    proposedBy: value.proposedBy,
    block: value.block,
    at: Date.parse(value.at),
    ticket: { title: value.ticket.title, filing: value.ticket.filing, note: value.ticket.note },
  }
}
