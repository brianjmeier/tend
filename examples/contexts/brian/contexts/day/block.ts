// block.ts — a block in my lane: a start, an end and a name — a Linear ticket (its mono id), a Linear project (its tickets inside it) or a line of text — and nothing else; no budget. The cut that adds one, and the words a block wears: its title, its chips, its tickets, and `State · fact · fact` with the decider's reason after the dot. Imports lib/decode; types from memory, time and tend/kit. No Tend value; nothing here reaches node.

import type { LifeState } from "tend/kit"

import { boundedLine, isRecord, isString } from "./lib/decode"
import type { State } from "./memory"
import type { Instant, PlanningClock } from "./time"

export type Ticket = { id: string; title: string; isDone: boolean }
export type BlockName =
  | { kind: "text"; line: string }
  | { kind: "ticket"; id: string; title: string }
  | { kind: "project"; id: string; name: string; tickets: Ticket[] }
export type Block = { id: string; name: BlockName; start: Instant; end: Instant; reason: string }

export type BlockChild = { id: string; title: string; state: LifeState; word: string; age: string }
export type BlockWords = { title: string; chips: string[]; state: LifeState; headline: string; children: BlockChild[] }

export const PROJECT_CHIP = "Project · Linear"

const NAME_AT_MOST = 200
const STORE = "day.json"
const TICKET_ID = /^[A-Za-z][A-Za-z0-9]*-\d+$/

/** The name a cut was given, trimmed, or the reason it is not one. */
export const readName = (typed: string): string => {
  const name = typed.trim()
  if (!boundedLine(name, NAME_AT_MOST)) throw new Error(`A block's name is one line of at most ${NAME_AT_MOST} characters: a ticket, a project or a line of text.`)
  return name
}

/** What a name is without Linear to ask: a ticket's id is a ticket, anything else a line of text. */
export const nameOf = (name: string): BlockName => (TICKET_ID.test(name) ? { kind: "ticket", id: name.toUpperCase(), title: "" } : { kind: "text", line: name })

export type Cut = { id: string; name: BlockName; start: Instant; end: Instant }

export const cutBlock = (state: State, cut: Cut, clock: PlanningClock, at: Instant): State => {
  if (!(cut.end > cut.start)) throw new Error("A block ends after it starts.")
  const block: Block = { ...cut, reason: "" }
  return {
    ...state,
    blocks: [...state.blocks, block],
    log: [...state.log, { at, what: `block cut · ${titleOf(block.name)} · ${clock.timeOf(cut.start)} – ${clock.timeOf(cut.end)}` }],
  }
}

const titleOf = (name: BlockName): string => {
  if (name.kind === "text") return name.line
  if (name.kind === "ticket") return name.title === "" ? name.id : name.title
  return name.name
}

const chipsOf = (name: BlockName): string[] => {
  if (name.kind === "project") return [PROJECT_CHIP]
  if (name.kind === "ticket" && name.title !== "") return [name.id]
  return []
}

const ticketsOf = (name: BlockName): Ticket[] => (name.kind === "project" ? name.tickets : [])

const isEveryTicketDone = (tickets: readonly Ticket[]): boolean => tickets.length > 0 && tickets.every((ticket) => ticket.isDone)

const stateOf = (block: Block, now: Instant): { word: string; life: LifeState } => {
  if (isEveryTicketDone(ticketsOf(block.name))) return { word: "Done", life: "settled" }
  if (now < block.start) return { word: "Not begun", life: "resting" }
  if (now < block.end) return { word: "In progress", life: "working" }
  return { word: "Ended", life: "resting" }
}

const ticketFacts = (tickets: readonly Ticket[]): string[] =>
  tickets.length === 0 ? [] : [`${tickets.filter((ticket) => ticket.isDone).length} of ${tickets.length} tickets done`]

const childOf = (ticket: Ticket): BlockChild => ({ id: ticket.id, title: ticket.title, state: ticket.isDone ? "settled" : "resting", word: "", age: "" })

export const blockWordsOf = (block: Block, now: Instant): BlockWords => {
  const tickets = ticketsOf(block.name)
  const state = stateOf(block, now)
  const reason = block.reason === "" ? [] : [block.reason]
  return {
    title: titleOf(block.name),
    chips: chipsOf(block.name),
    state: state.life,
    headline: [state.word, ...ticketFacts(tickets), ...reason].join(" · "),
    children: tickets.map(childOf),
  }
}

export const encodeName = (name: BlockName): BlockName => (name.kind === "project" ? { ...name, tickets: name.tickets.map((ticket) => ({ ...ticket })) } : { ...name })

const isLine = (value: unknown): value is string => boundedLine(value, NAME_AT_MOST)

const isTicket = (value: unknown): value is Ticket => isRecord(value) && isLine(value.id) && isString(value.title) && typeof value.isDone === "boolean"

const isName = (value: unknown): value is BlockName => {
  if (!isRecord(value)) return false
  if (value.kind === "text") return isLine(value.line)
  if (value.kind === "ticket") return isLine(value.id) && isString(value.title)
  return value.kind === "project" && isLine(value.id) && isLine(value.name) && Array.isArray(value.tickets) && value.tickets.every(isTicket)
}

export const decodeName = (value: unknown): BlockName => {
  if (!isName(value)) throw new Error(`A block's name in ${STORE} is not one: a ticket, a project or a line of text.`)
  return encodeName(value)
}
