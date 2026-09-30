// block.ts — a block in my lane: a start, an end and a name — a ticket or a project as its source published it (the key it prints, its tickets inside it, done or not), or a line of text — and the repository attached to it by hand, and nothing else; no budget. The cut that adds one, the move or resize that carries one by hand, each one entry in the edit history, and the words a block wears: its title, its chips, its tickets, and `State · fact · fact` with the decider's reason after the dot. Imports cutting, lib/decode, log, undo; types from memory, time and tend/kit. No Tend value; nothing here reaches node.

import type { LifeState } from "tend/kit"

import { isOnRail } from "./cutting"
import type { PrRef } from "./lib/land-requests"
import { boundedLine, isRecord, isString } from "./lib/decode"
import { lineOf, refersTo } from "./log"
import type { State } from "./memory"
import type { Instant, PlanningClock } from "./time"
import { acted, LATER_UNTOUCHED } from "./undo"

export type Ticket = { id: string; key: string; title: string; isDone: boolean }
/** A line of text is `isResolving` while its words, which matched nothing published, wait on the publisher's answer to whether they name one of its items. */
export type BlockName =
  | { kind: "text"; line: string; isResolving: boolean }
  | ({ kind: "ticket" } & Ticket)
  | { kind: "project"; id: string; name: string; source: string; tickets: Ticket[] }
/** `repository` is the one attached by hand, by the name Workers manages it under; empty when none was. `pr` points a Land block at one of PRs' pull requests. */
export type Block = { id: string; name: BlockName; start: Instant; end: Instant; reason: string; repository: string; purpose?: "afk"; goalId?: string; pr?: PrRef }

export type BlockChild = { id: string; title: string; state: LifeState; word: string; age: string }
export type BlockWords = { title: string; chips: string[]; state: LifeState; headline: string; children: BlockChild[] }

const NAME_AT_MOST = 200
const STORE = "day.json"

/** The name a cut was given, trimmed, or the reason it is not one. */
export const readName = (typed: string): string => {
  const name = typed.trim()
  if (!boundedLine(name, NAME_AT_MOST)) throw new Error(`A block's name is one line of at most ${NAME_AT_MOST} characters: a ticket, a project or a line of text.`)
  return name
}

export const textName = (line: string, isResolving: boolean): BlockName => ({ kind: "text", line, isResolving })

export const cutBlock = (state: State, block: Block, clock: PlanningClock, at: Instant): State => {
  if (!(block.end > block.start)) throw new Error("A block ends after it starts.")
  const title = titleOf(block.name)
  const span = `${clock.timeOf(block.start)} – ${clock.timeOf(block.end)}`
  const cut = { ...state, blocks: [...state.blocks, block], log: [...state.log, lineOf(at, `block cut · ${title} · ${span}`, refersTo(block.id))] }
  return acted(state, cut, { what: `cut ${title} ${span}`, before: [], after: [block], later: LATER_UNTOUCHED }, at)
}

type Span = { start: Instant; end: Instant }
type Edge = "start" | "end"

/** What a hand's move or resize wrote: the day after it, and the blocks it moved — none when the drop was where the block already stood. */
export type Arranged = { state: State; moved: Block[] }

const EDGES: readonly Edge[] = ["start", "end"]

/** A move or a resize: the block's two new instants and nothing else of it. An edge moves only to where the rail shows it; an edge that stays may stand anywhere. */
export const arrangeBlock = (state: State, id: string, span: Span, rail: Span, clock: PlanningClock, at: Instant): Arranged => {
  const block = state.blocks.find((each) => each.id === id)
  if (block === undefined) throw new Error(`There is no block ${id} in the day to move.`)
  if (!(span.end > span.start)) throw new Error("A block ends after it starts.")
  const carried = EDGES.filter((edge) => span[edge] !== block[edge])
  if (carried.length === 0) return { state, moved: [] }
  const offRail = carried.find((edge) => !isOnRail(span[edge], rail))
  if (offRail !== undefined) throw new Error(`${titleOf(block.name)} would ${offRail} at ${clock.timeOf(span[offRail])}, off the rail: a drag moves an edge only where the rail shows it (${clock.timeOf(rail.start)} – ${clock.timeOf(rail.end)}).`)
  const moved = { ...block, start: span.start, end: span.end }
  const title = titleOf(block.name)
  const spanLabel = `${clock.timeOf(span.start)} – ${clock.timeOf(span.end)}`
  const isMove = carried.length === EDGES.length
  const verb = isMove ? "moved" : "resized"
  const arranged = {
    ...state,
    blocks: state.blocks.map((each) => (each.id === id ? moved : each)),
    log: [...state.log, lineOf(at, `block ${verb} · ${title} · ${spanLabel}`, refersTo(id))],
  }
  const what = isMove ? `moved ${title} to ${clock.timeOf(span.start)}` : `resized ${title} to ${spanLabel}`
  return { state: acted(state, arranged, { what, before: [block], after: [moved], later: LATER_UNTOUCHED }, at), moved: [moved] }
}

export const titleOf = (name: BlockName): string => {
  if (name.kind === "text") return name.line
  if (name.kind === "ticket") return name.title === "" ? name.key : name.title
  return name.name
}

const isWritten = (word: string): boolean => word !== ""

/** `Project · <the source's label>`, the label as the source published it. */
export const projectChipOf = (source: string): string => ["Project", source].filter(isWritten).join(" · ")

export const chipsOf = (name: BlockName): string[] => {
  if (name.kind === "project") return [projectChipOf(name.source)]
  if (name.kind === "ticket" && name.title !== "") return [name.key].filter(isWritten)
  return []
}

export const ticketsOf = (name: BlockName): Ticket[] => (name.kind === "project" ? name.tickets : [])

const isEveryTicketDone = (tickets: readonly Ticket[]): boolean => tickets.length > 0 && tickets.every((ticket) => ticket.isDone)

export const isNameDone = (name: BlockName): boolean => (name.kind === "ticket" ? name.isDone : isEveryTicketDone(ticketsOf(name)))

/** The block Brian is in: not done, and now within its span. */
export const overlaps = (block: Block, from: Instant, to: Instant): boolean => block.start < to && block.end > from

export const isInProgress = (block: Block, now: Instant): boolean => !isNameDone(block.name) && block.start <= now && now < block.end

export type BlockStateWord = "Not started" | "In progress" | "Ended" | "Done"

/** The block's state word and the life it wears: Done once every ticket is, In progress while now is within its span, Not started before it, Ended after. */
export const blockStateOf = (block: Block, now: Instant): { word: BlockStateWord; life: LifeState } => {
  if (isNameDone(block.name)) return { word: "Done", life: "settled" }
  if (isInProgress(block, now)) return { word: "In progress", life: "working" }
  return { word: now < block.start ? "Not started" : "Ended", life: "resting" }
}

const ticketFacts = (tickets: readonly Ticket[]): string[] =>
  tickets.length === 0 ? [] : [`${tickets.filter((ticket) => ticket.isDone).length} of ${tickets.length} tickets done`]

const childOf = (ticket: Ticket): BlockChild => ({ id: ticket.key, title: ticket.title, state: ticket.isDone ? "settled" : "resting", word: "", age: "" })

/** `facts` are the draw's own, said after the tickets and before the decider's reason; `lead` stands first in the state word's place when the draw has a word of its own (`Starting…`). */
export const blockWordsOf = (block: Block, now: Instant, facts: readonly string[] = [], lead = ""): BlockWords => {
  const tickets = ticketsOf(block.name)
  const state = blockStateOf(block, now)
  const reason = block.reason === "" ? [] : [block.reason]
  return {
    title: titleOf(block.name),
    chips: chipsOf(block.name),
    state: state.life,
    headline: [lead === "" ? state.word : lead, ...ticketFacts(tickets), ...facts, ...reason].join(" · "),
    children: tickets.map(childOf),
  }
}

export const encodeName = (name: BlockName): BlockName => (name.kind === "project" ? { ...name, tickets: name.tickets.map((ticket) => ({ ...ticket })) } : { ...name })

const isLine = (value: unknown): value is string => boundedLine(value, NAME_AT_MOST)

const isTicket = (value: unknown): value is Ticket => isRecord(value) && isLine(value.id) && isString(value.key) && isString(value.title) && typeof value.isDone === "boolean"

const isName = (value: unknown): value is BlockName => {
  if (!isRecord(value)) return false
  if (value.kind === "text") return isLine(value.line) && typeof value.isResolving === "boolean"
  if (value.kind === "ticket") return isTicket(value)
  return value.kind === "project" && isLine(value.id) && isLine(value.name) && isString(value.source) && Array.isArray(value.tickets) && value.tickets.every(isTicket)
}

export const decodeName = (value: unknown): BlockName => {
  if (!isName(value)) throw new Error(`A block's name in ${STORE} is not one: a ticket, a project or a line of text.`)
  return encodeName(value)
}
