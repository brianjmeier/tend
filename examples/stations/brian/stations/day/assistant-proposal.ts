// assistant-proposal.ts — what Day's assistant proposes and Brian takes (Q1, Q4, 2026-09-30). A proposal is a row in day.json, checked by `if`s when it is filed (its span inside today, its Later row, item and Goal standing) and again when taken. Taking one runs the same act as Brian's own press — cut, plan from Later, put in Later, create or revise a Goal, cut a Land block, put a thing on tonight's list, ask Backlog to file and spec a ticket (ruling 11) — and every Take lands in the edit history (needs-you rulings): undoing it puts the proposal back on the plate (ruling 13), a Goal as it stood, tonight's list without it, and a spec asked of Backlog to withdraw; Take all is one entry. A block whose span passed is placed at the next free time today. The kinds are a table, so a later slice adds a kind by adding a row. Imports block, goal, later, log, names, night, spec, undo; types from asked, memory, time and lib. No Tend import; nothing here reaches node.

import type { Opening } from "./asked"
import { cutBlock, readName, textName, titleOf, type Block, type BlockName } from "./block"
import { createGoal, goalOf, reviseGoal } from "./goal"
import { encodePr, isPrRef } from "./land"
import { hasLength, type Span } from "./cutting"
import { addLaterRow, freeForDuration, planRowAt } from "./later"
import { boundedLine, isRecord, isString, isTimestamp } from "./lib/decode"
import type { PrRef } from "./lib/land-requests"
import type { PrFeed } from "./lib/pr-items"
import type { Items } from "./lib/published-items"
import { clip } from "./lib/text"
import { lineOf, refersToGoal } from "./log"
import type { State } from "./memory"
import { pickedName, textNameOf } from "./names"
import { addTonight, isTonightRef, keyOf, titleOfRef, tonightRefusalOf, type Eligibility, type TonightRef } from "./night"
import type { DayRepositories } from "./repository"
import { DROP_PROPOSAL, TAKE_PRESS, type DrawnDayProposal } from "./presentation"
import { writtenOf, type Instant, type PlanningClock } from "./time"
import { askSpec, specRequestOfTitle, WITHDRAWING } from "./spec"
import { acted, squashedLast, withTakenProposal } from "./undo"

export type ItemRef = { kind: "ticket" | "project"; id: string }
type Filed = { id: string; reason: string; at: Instant; cut: string }
/** A block for today; `later` names the Later row it plans, `item` a published item it is named by, `goalId` a standing Goal — each "" or absent when none. */
export type BlockProposal = Filed & { kind: "block"; title: string; start: Instant; end: Instant; later: string; item?: ItemRef; goalId: string }
export type LaterProposal = Filed & { kind: "later"; title: string; item?: ItemRef; goalId: string }
/** A new Goal, or — with `goalId` — a revision of a standing one. */
export type GoalLineProposal = Filed & { kind: "goal"; line: string; goalId: string; repository: string }
/** A Land block (slice 7): a block for today pointing at one of PRs' pull requests, titled in PRs' words. Taking it cuts the block; landing it stays Brian's press on the block. */
export type LandProposal = Filed & { kind: "land"; title: string; start: Instant; end: Instant; pr: PrRef }
/** Slice 8 (Q6): a thing for tonight's list — a block, a row of Later or a Backlog item — with the brief its worker gets when its name is none. Filed only once it passes Night's `if`; taking it puts it on the list. */
export type TonightProposal = Filed & { kind: "tonight"; title: string; ref: TonightRef; note: string }
/** Ruling 11: a ticket for Backlog to file and open a spec conversation about, with the assistant's notes and the repository the spec reads ("" for Backlog's own). Taking it opens Backlog's `file-and-spec` request. */
export type SpecProposal = Filed & { kind: "spec"; title: string; notes: string; repository: string }
export type DayProposal = BlockProposal | LaterProposal | GoalLineProposal | LandProposal | TonightProposal | SpecProposal

export const PROPOSALS_AT_MOST = 40
export const CUT_AT_MOST = 24
const REASON_AT_MOST = 300
const ID_AT_MOST = 200
const STORE = "day.json"

const refuse = (reason: string): never => { throw new Error(reason) }

export type ProposalInput = { title: string; start: number; end: number; later?: string; item?: ItemRef; goalId?: string; reason: string }
export type FilingPorts = { clock: PlanningClock; now: Instant; items: Items; newId: () => string; repositories: DayRepositories }

const readReason = (reason: string): string => {
  const line = reason.replace(/\s+/g, " ").trim()
  if (!boundedLine(line, REASON_AT_MOST)) return refuse(`A proposal's reason is one line of at most ${REASON_AT_MOST} characters.`)
  return line
}

const standingGoal = (state: State, goalId: string | undefined): string => {
  if (goalId === undefined || goalId === "") return ""
  if (goalOf(state.goals, goalId) === null) return refuse(`There is no Goal ${goalId}.`)
  return goalId
}

const standingItem = (items: Items, item: ItemRef | undefined): ItemRef | undefined => {
  if (item === undefined) return undefined
  pickedName(items, item)
  return { kind: item.kind, id: item.id }
}

const standingRow = (state: State, later: string | undefined): string => {
  if (later === undefined || later === "") return ""
  if (!state.later.some((row) => row.id === later)) return refuse(`There is no row ${later} in Later.`)
  return later
}

/** A proposed span, checked: an end after its start, both inside today. */
const checkSpan = (title: string, span: { start: number; end: number }, ports: FilingPorts): void => {
  if (!Number.isSafeInteger(span.start) || !Number.isSafeInteger(span.end) || !(span.end > span.start)) refuse(`${title}: a block ends after it starts, both instants in milliseconds.`)
  const today = ports.clock.boundsOf(ports.clock.dayOf(ports.now))
  if (span.start < today.start || span.end > today.end) refuse(`${title}: a proposed block stands inside today, ${ports.clock.timeOf(today.start)} to ${ports.clock.timeOf(today.end)}.`)
}

/** A proposed block, checked: one line of title, its span inside today, and whatever it names standing. */
const blockOf = (state: State, input: ProposalInput, ports: FilingPorts, cut: string): BlockProposal => {
  const title = readName(input.title)
  checkSpan(title, input, ports)
  const later = standingRow(state, input.later)
  if (later !== "" && input.item !== undefined) return refuse(`${title}: name a Later row or a published item, not both.`)
  const item = standingItem(ports.items, input.item)
  return { id: ports.newId(), kind: "block", title, start: input.start, end: input.end, later, ...(item === undefined ? {} : { item }), goalId: standingGoal(state, input.goalId), reason: readReason(input.reason), at: ports.now, cut }
}

const withProposals = (state: State, proposals: readonly DayProposal[], at: Instant, words: string): State => {
  if (proposals.length > PROPOSALS_AT_MOST) return refuse(`Brian has ${PROPOSALS_AT_MOST} proposals waiting already; let him take or drop some first.`)
  return { ...state, assistantProposals: [...proposals], log: [...state.log, lineOf(at, words)] }
}

export const proposeBlock = (state: State, input: ProposalInput, ports: FilingPorts): { state: State; id: string } => {
  const proposal = blockOf(state, input, ports, "")
  return { state: withProposals(state, [...state.assistantProposals, proposal], ports.now, `Day proposed · ${proposal.title}`), id: proposal.id }
}

export const proposeLater = (state: State, input: { title: string; item?: ItemRef; goalId?: string; reason: string }, ports: FilingPorts): { state: State; id: string } => {
  const title = readName(input.title)
  const item = standingItem(ports.items, input.item)
  const proposal: LaterProposal = { id: ports.newId(), kind: "later", title, ...(item === undefined ? {} : { item }), goalId: standingGoal(state, input.goalId), reason: readReason(input.reason), at: ports.now, cut: "" }
  return { state: withProposals(state, [...state.assistantProposals, proposal], ports.now, `Day proposed for Later · ${title}`), id: proposal.id }
}

export const proposeGoalLine = (state: State, input: { line: string; goalId?: string; repository?: string; reason: string }, ports: FilingPorts): { state: State; id: string } => {
  if (!boundedLine(input.line, ID_AT_MOST)) return refuse("A proposed Goal is one line of at most 200 characters.")
  const repository = input.repository ?? ""
  if (repository !== "" && !boundedLine(repository, ID_AT_MOST)) return refuse("A Goal repository is one line of at most 200 characters.")
  const proposal: GoalLineProposal = { id: ports.newId(), kind: "goal", line: input.line, goalId: standingGoal(state, input.goalId), repository, reason: readReason(input.reason), at: ports.now, cut: "" }
  return { state: withProposals(state, [...state.assistantProposals, proposal], ports.now, `Day proposed a Goal · ${input.line}`), id: proposal.id }
}

const LAND_TITLE_AT_MOST = 200

/** A Land block, checked: the pull request standing in PRs' list, titled `Land #n · <its title>`, its span inside today. */
export const proposeLand = (state: State, input: { pr: number; start: number; end: number; reason: string }, ports: FilingPorts, prs: PrFeed): { state: State; id: string } => {
  if (prs.status === "missing") return refuse("PRs has published no pull requests yet; read the day again once it has.")
  const item = prs.items.find((each) => each.number === input.pr) ?? refuse(`#${input.pr} is not among PRs' pull requests; read the day again.`)
  const title = clip(`Land #${item.number} · ${item.title}`.replace(/\s+/g, " ").trim(), LAND_TITLE_AT_MOST)
  checkSpan(title, input, ports)
  const proposal: LandProposal = { id: ports.newId(), kind: "land", title, start: input.start, end: input.end, pr: { repository: item.repository, number: item.number }, reason: readReason(input.reason), at: ports.now, cut: "" }
  return { state: withProposals(state, [...state.assistantProposals, proposal], ports.now, `Day proposed · ${title}`), id: proposal.id }
}

/** Q6: a Tonight candidate, filed only when it passes Night's `if` — the same one Brian's press passes — and not already on the list or waiting as a proposal. */
export const proposeTonight = (state: State, input: { ref: TonightRef; note?: string; reason: string }, ports: FilingPorts): { state: State; id: string } => {
  if (!isTonightRef(input.ref)) return refuse("Name what runs tonight by its kind — block, later, ticket or project — and its id, as read gives them.")
  const ref: TonightRef = { kind: input.ref.kind, id: input.ref.id }
  const note = (input.note ?? "").replace(/\s+/g, " ").trim()
  if (state.night.list.some((item) => keyOf(item.ref) === keyOf(ref))) return refuse("It is already on tonight's list.")
  if (state.assistantProposals.some((proposal) => proposal.kind === "tonight" && keyOf(proposal.ref) === keyOf(ref))) return refuse("You already proposed it for tonight.")
  const refusal = tonightRefusalOf(state, ref, note, ports, "assistant")
  if (refusal !== "") return refuse(`Not for tonight: ${refusal}`)
  const title = clip(titleOfRef(state, ref, ports.items), ID_AT_MOST)
  const proposal: TonightProposal = { id: ports.newId(), kind: "tonight", title, ref, note, reason: readReason(input.reason), at: ports.now, cut: "" }
  return { state: withProposals(state, [...state.assistantProposals, proposal], ports.now, `Day proposed for tonight · ${title}`), id: proposal.id }
}

const NOTES_AT_MOST = 4_000

/** Ruling 11: a ticket to file and spec with Backlog, filed as a proposal: one line of title, notes and a repository as Backlog takes them, not one already asked or already proposed. */
export const proposeSpec = (state: State, input: { title: string; notes?: string; repository?: string; reason: string }, ports: FilingPorts): { state: State; id: string } => {
  const title = readName(input.title.replace(/\s+/g, " "))
  const notes = (input.notes ?? "").trim()
  if (notes.length > NOTES_AT_MOST) return refuse(`A spec's notes are at most ${NOTES_AT_MOST} characters.`)
  const repository = (input.repository ?? "").trim()
  if (repository !== "" && !boundedLine(repository, ID_AT_MOST)) return refuse("A spec's repository is one line of at most 200 characters.")
  if (state.specs.some((spec) => spec.id === specRequestOfTitle(title) && spec.state !== "refused")) return refuse(`Backlog was already asked to spec ${title}.`)
  if (state.assistantProposals.some((proposal) => proposal.kind === "spec" && proposal.title === title)) return refuse("You already proposed that spec.")
  const proposal: SpecProposal = { id: ports.newId(), kind: "spec", title, notes, repository, reason: readReason(input.reason), at: ports.now, cut: "" }
  return { state: withProposals(state, [...state.assistantProposals, proposal], ports.now, `Day proposed a spec · ${title}`), id: proposal.id }
}

/** The morning cut (B8): a whole plan for today. A new cut replaces the rows of an earlier one Brian has not taken. */
export const proposeCut = (state: State, blocks: readonly ProposalInput[], ports: FilingPorts): { state: State; ids: string[] } => {
  if (blocks.length === 0 || blocks.length > CUT_AT_MOST) return refuse(`A cut holds 1 to ${CUT_AT_MOST} blocks.`)
  const cut = `cut-${ports.newId()}`
  const proposed = blocks.map((block) => blockOf(state, block, ports, cut))
  const kept = state.assistantProposals.filter((proposal) => proposal.cut === "")
  return { state: withProposals(state, [...kept, ...proposed], ports.now, `Day proposed a cut · ${proposed.length} ${proposed.length === 1 ? "block" : "blocks"}`), ids: proposed.map((proposal) => proposal.id) }
}

export type TakingPorts = { clock: PlanningClock; items: Items; newId: () => string; newGoalId: () => string; at: Instant; repositories: DayRepositories; rail: Span }
/** What taking one proposal did: the day after it — every Take an act in the edit history (needs-you rulings) —, the blocks the calendar is told were cut, and the requests to open with Backlog. */
type Taken = { state: State; cut: Block[]; asks: Opening[] }

const NO_TIME_LEFT = "Its span passed and no free time is left today."

/** Needs-you rulings: a proposed span that passed keeps Take — taking it places the block at the same length at the next free time today; none, when no such time is left. */
export const placedSpanOf = (state: State, proposal: BlockProposal | LandProposal, rail: Span, at: Instant): Span =>
  proposal.end > at ? { start: proposal.start, end: proposal.end } : freeForDuration(state.blocks, rail, at, proposal.end - proposal.start)

const placedOrRefused = (state: State, proposal: BlockProposal | LandProposal, ports: TakingPorts): Span => {
  const span = placedSpanOf(state, proposal, ports.rail, ports.at)
  return hasLength(span) ? span : refuse(`${proposal.title}: ${NO_TIME_LEFT}`)
}

const nameOf = (title: string, item: ItemRef | undefined, items: Items): BlockName => (item === undefined ? textNameOf(title, items.items) : pickedName(items, item))

const takeBlock = (state: State, proposal: BlockProposal, ports: TakingPorts): Taken => {
  const goalId = standingGoal(state, proposal.goalId)
  const span = placedOrRefused(state, proposal, ports)
  if (proposal.later !== "") {
    const planned = planRowAt(state, standingRow(state, proposal.later), span, ports.clock, ports.at, goalId)
    return { ...planned, asks: [] }
  }
  const block: Block = { id: ports.newId(), name: nameOf(proposal.title, proposal.item, ports.items), ...span, reason: "", repository: "", ...(goalId === "" ? {} : { goalId }) }
  return { state: cutBlock(state, block, ports.clock, ports.at), cut: [block], asks: [] }
}

const takeLater = (state: State, proposal: LaterProposal, ports: TakingPorts): Taken => {
  const goalId = standingGoal(state, proposal.goalId)
  const row = { id: ports.newId(), name: nameOf(proposal.title, proposal.item, ports.items), at: ports.at, isParked: false, isFiling: false, reason: "", ...(goalId === "" ? {} : { goalId }) }
  return { state: addLaterRow(state, row, ports.at), cut: [], asks: [] }
}

/** A Goal's own history is kept, and the Take undoes: undo puts the Goal back as it stood, or takes a new one away. */
const takeGoal = (state: State, proposal: GoalLineProposal, ports: TakingPorts): Taken => {
  if (proposal.goalId === "") {
    const id = ports.newGoalId()
    const goals = createGoal(state.goals, { id, line: proposal.line, ...(proposal.repository === "" ? {} : { repository: proposal.repository }), at: ports.at })
    const next = { ...state, goals, log: [...state.log, lineOf(ports.at, `Goal agreed · ${proposal.line}`, refersToGoal(id))] }
    return { state: acted(state, next, { what: `took the Goal ${proposal.line}`, before: [], after: [], goals: { before: [], after: [goalOf(goals, id)!] } }, ports.at), cut: [], asks: [] }
  }
  const before = goalOf(state.goals, standingGoal(state, proposal.goalId))!
  const goals = reviseGoal(state.goals, before.id, proposal.line, ports.at)
  const next = { ...state, goals, log: [...state.log, lineOf(ports.at, `Goal revised · ${proposal.line}`, refersToGoal(before.id))] }
  return { state: acted(state, next, { what: `took the Goal ${proposal.line}`, before: [], after: [], goals: { before: [before], after: [goalOf(goals, before.id)!] } }, ports.at), cut: [], asks: [] }
}

const takeLand = (state: State, proposal: LandProposal, ports: TakingPorts): Taken => {
  const block: Block = { id: ports.newId(), name: textName(proposal.title, false), ...placedOrRefused(state, proposal, ports), reason: "", repository: "", pr: { ...proposal.pr } }
  return { state: cutBlock(state, block, ports.clock, ports.at), cut: [block], asks: [] }
}

/** Undo takes it off tonight's list again — refused once its worker started tonight. */
const takeTonight = (state: State, proposal: TonightProposal, ports: TakingPorts): Taken => {
  const eligibility: Eligibility = { items: ports.items, repositories: ports.repositories }
  const next = addTonight(state, proposal.ref, proposal.note, eligibility, ports.at)
  const item = next.night.list.find((each) => keyOf(each.ref) === keyOf(proposal.ref))!
  return { state: acted(state, next, { what: `took ${proposal.title} for tonight`, before: [], after: [], tonight: { before: [], after: [item] } }, ports.at), cut: [], asks: [] }
}

/** Ruling 11 and the needs-you rulings: the request to Backlog opens now, and undo asks Backlog to withdraw what it filed — no redo files it again. */
const takeSpec = (state: State, proposal: SpecProposal, ports: TakingPorts): Taken => {
  const id = specRequestOfTitle(proposal.title)
  const asked = askSpec(state, { id, title: proposal.title, later: "", ...(proposal.notes === "" ? {} : { notes: proposal.notes }), ...(proposal.repository === "" ? {} : { repository: proposal.repository }) }, ports.at)
  const spec = asked.state.specs.find((each) => each.id === id)!
  return { state: acted(state, asked.state, { what: `took the spec ${proposal.title}`, before: [], after: [], specs: { before: [], after: [spec] } }, ports.at), cut: [], asks: [asked.request] }
}

const TAKES: { readonly [K in DayProposal["kind"]]: (state: State, proposal: Extract<DayProposal, { kind: K }>, ports: TakingPorts) => Taken } = {
  block: takeBlock,
  later: takeLater,
  goal: takeGoal,
  land: takeLand,
  tonight: takeTonight,
  spec: takeSpec,
}

const takeOne = (state: State, proposal: DayProposal, ports: TakingPorts): Taken => {
  const take = TAKES[proposal.kind] as (state: State, proposal: DayProposal, ports: TakingPorts) => Taken
  const taken = take(state, proposal, ports)
  const off = { ...taken.state, assistantProposals: taken.state.assistantProposals.filter((each) => each.id !== proposal.id) }
  return { ...taken, state: withTakenProposal(off, proposal) }
}

const proposalIn = (state: State, id: string): DayProposal =>
  state.assistantProposals.find((proposal) => proposal.id === id) ?? refuse("That proposal is no longer waiting.")

export const takeProposal = (state: State, id: string, ports: TakingPorts): Taken => takeOne(state, proposalIn(state, id), ports)

/** Every waiting proposal in the order it came, as one press: all land or none, and ⌘Z takes the day back whole. */
export const takeAllProposals = (state: State, ports: TakingPorts): Taken => {
  if (state.assistantProposals.length === 0) return refuse("Day has no proposals waiting.")
  const done = state.assistantProposals.reduce((sofar: Taken, proposal) => {
    const taken = takeOne(sofar.state, proposal, ports)
    return { state: taken.state, cut: [...sofar.cut, ...taken.cut], asks: [...sofar.asks, ...taken.asks] }
  }, { state, cut: [], asks: [] })
  const what = `took ${countOf(state.assistantProposals.length)} from Day`
  return { state: squashedLast(done.state, state.assistantProposals.length, what), cut: done.cut, asks: done.asks }
}

const countOf = (count: number): string => `${count} ${count === 1 ? "proposal" : "proposals"}`

export const dropProposal = (state: State, id: string, at: Instant): State => {
  const proposal = proposalIn(state, id)
  return { ...state, assistantProposals: state.assistantProposals.filter((each) => each.id !== id), log: [...state.log, lineOf(at, `Day's proposal dropped · ${titleOfProposal(proposal)}`)] }
}

export const titleOfProposal = (proposal: DayProposal): string => (proposal.kind === "goal" ? proposal.line : proposal.title)

const isPlacedProposal = (proposal: DayProposal): proposal is BlockProposal | LandProposal => proposal.kind === "block" || proposal.kind === "land"

/** A proposal as the assistant reads it back, one line. */
export const proposalLineOf = (proposal: DayProposal, clock: PlanningClock): string => {
  const span = isPlacedProposal(proposal) ? ` · ${clock.timeOf(proposal.start)}–${clock.timeOf(proposal.end)}` : ""
  return `${proposal.id} · ${proposal.kind} · ${titleOfProposal(proposal)}${span}`
}

/** Whether a Later row or a Goal a proposal names has gone since, and so why Take would refuse. */
export const staleReasonOf = (state: State, proposal: DayProposal): string => {
  if (proposal.kind === "block" && proposal.later !== "" && !state.later.some((row) => row.id === proposal.later)) return "Its Later row is gone."
  if ((proposal.kind === "block" || proposal.kind === "later") && proposal.goalId !== "" && goalOf(state.goals, proposal.goalId) === null) return "Its Goal is gone."
  if (proposal.kind === "goal" && proposal.goalId !== "" && goalOf(state.goals, proposal.goalId) === null) return "That Goal is gone."
  if (proposal.kind === "tonight" && state.night.list.some((item) => keyOf(item.ref) === keyOf(proposal.ref))) return "It is already on tonight's list."
  if (proposal.kind === "spec" && state.specs.some((spec) => spec.id === specRequestOfTitle(proposal.title) && spec.state === "withdrawing")) return WITHDRAWING
  if (proposal.kind === "spec" && state.specs.some((spec) => spec.id === specRequestOfTitle(proposal.title) && spec.state !== "refused")) return "Backlog was already asked to spec it."
  return ""
}

const WORDS: { readonly [K in DayProposal["kind"]]: string } = { block: "block", later: "Later", goal: "Goal", land: "Land", tonight: "Tonight", spec: "Spec" }

const factOf = (state: State, proposal: DayProposal): string => {
  if (proposal.kind === "block") return proposal.later === "" ? "" : "from Later"
  if (proposal.kind === "later" || proposal.kind === "land" || proposal.kind === "tonight" || proposal.kind === "spec") return ""
  const goal = goalOf(state.goals, proposal.goalId)
  return goal === null ? "new Goal" : `revises ${goal.line}`
}

const isWritten = (words: string): boolean => words !== ""

/** Where a proposal's span stands now: its own while it has not passed; past it, where Take would place it, or nowhere. */
type Placing = { rail: Span; at: Instant }
const NOT_PLACING: Placing = { rail: { start: 0, end: 0 }, at: 0 }

const passedWordsOf = (state: State, proposal: DayProposal, clock: PlanningClock, placing: Placing): { fact: string; stale: string } => {
  if (!isPlacedProposal(proposal) || proposal.end > placing.at) return { fact: "", stale: "" }
  const span = placedSpanOf(state, proposal, placing.rail, placing.at)
  if (!hasLength(span)) return { fact: "span passed", stale: NO_TIME_LEFT }
  return { fact: `span passed · Take places it ${clock.timeOf(span.start)} – ${clock.timeOf(span.end)}`, stale: "" }
}

/** A waiting proposal as the page draws it: Take leads, disabled saying why once what it names is gone, or its span passed with no time left today; a span that passed says where Take places it; Drop in its ⋯. */
export const drawnProposalOf = (state: State, clock: PlanningClock, placing: Placing = NOT_PLACING) => (proposal: DayProposal): DrawnDayProposal => {
  const passed = passedWordsOf(state, proposal, clock, placing)
  const stale = staleReasonOf(state, proposal) || passed.stale
  return {
    id: proposal.id,
    title: titleOfProposal(proposal),
    word: WORDS[proposal.kind],
    headline: [passed.fact, factOf(state, proposal), proposal.reason].filter(isWritten).join(" · "),
    spanLabel: isPlacedProposal(proposal) ? `${clock.timeOf(proposal.start)} – ${clock.timeOf(proposal.end)}` : "",
    press: stale === "" ? TAKE_PRESS : { ...TAKE_PRESS, reason: stale },
    menu: [DROP_PROPOSAL],
    at: proposal.at,
  }
}

export const encodeProposal = (proposal: DayProposal) => ({
  ...proposal,
  at: writtenOf(proposal.at),
  ...(isPlacedProposal(proposal) ? { start: writtenOf(proposal.start), end: writtenOf(proposal.end) } : {}),
  ...(proposal.kind === "land" ? { pr: encodePr(proposal.pr) } : {}),
  ...(proposal.kind === "tonight" ? { ref: { kind: proposal.ref.kind, id: proposal.ref.id } } : {}),
  ...("item" in proposal && proposal.item !== undefined ? { item: { ...proposal.item } } : {}),
})

const isLineOrNone = (value: unknown): boolean => value === "" || boundedLine(value, ID_AT_MOST)
const isItemRef = (value: unknown): value is ItemRef => isRecord(value) && (value.kind === "ticket" || value.kind === "project") && boundedLine(value.id, ID_AT_MOST)
const isFiled = (value: Record<string, unknown>): boolean =>
  boundedLine(value.id, ID_AT_MOST) && isString(value.reason) && isTimestamp(value.at) && isLineOrNone(value.cut)

const DECODERS: { readonly [K in DayProposal["kind"]]: (value: Record<string, unknown>) => Extract<DayProposal, { kind: K }> | null } = {
  block: (value) => (boundedLine(value.title, ID_AT_MOST) && isTimestamp(value.start) && isTimestamp(value.end) && isLineOrNone(value.later) && isLineOrNone(value.goalId) && (value.item === undefined || isItemRef(value.item))
    ? { id: value.id as string, kind: "block", title: value.title, start: Date.parse(value.start), end: Date.parse(value.end), later: value.later as string, ...(value.item === undefined ? {} : { item: { ...(value.item as ItemRef) } }), goalId: value.goalId as string, reason: value.reason as string, at: Date.parse(value.at as string), cut: value.cut as string }
    : null),
  later: (value) => (boundedLine(value.title, ID_AT_MOST) && isLineOrNone(value.goalId) && (value.item === undefined || isItemRef(value.item))
    ? { id: value.id as string, kind: "later", title: value.title, ...(value.item === undefined ? {} : { item: { ...(value.item as ItemRef) } }), goalId: value.goalId as string, reason: value.reason as string, at: Date.parse(value.at as string), cut: value.cut as string }
    : null),
  goal: (value) => (boundedLine(value.line, ID_AT_MOST) && isLineOrNone(value.goalId) && isLineOrNone(value.repository)
    ? { id: value.id as string, kind: "goal", line: value.line, goalId: value.goalId as string, repository: value.repository as string, reason: value.reason as string, at: Date.parse(value.at as string), cut: value.cut as string }
    : null),
  land: (value) => (boundedLine(value.title, ID_AT_MOST) && isTimestamp(value.start) && isTimestamp(value.end) && isPrRef(value.pr)
    ? { id: value.id as string, kind: "land", title: value.title, start: Date.parse(value.start), end: Date.parse(value.end), pr: encodePr(value.pr), reason: value.reason as string, at: Date.parse(value.at as string), cut: value.cut as string }
    : null),
  tonight: (value) => (boundedLine(value.title, ID_AT_MOST) && isTonightRef(value.ref) && isString(value.note)
    ? { id: value.id as string, kind: "tonight", title: value.title, ref: { kind: value.ref.kind, id: value.ref.id }, note: value.note, reason: value.reason as string, at: Date.parse(value.at as string), cut: value.cut as string }
    : null),
  spec: (value) => (boundedLine(value.title, ID_AT_MOST) && isString(value.notes) && value.notes.length <= NOTES_AT_MOST && isLineOrNone(value.repository)
    ? { id: value.id as string, kind: "spec", title: value.title, notes: value.notes, repository: value.repository as string, reason: value.reason as string, at: Date.parse(value.at as string), cut: value.cut as string }
    : null),
}

const isKind = (value: unknown): value is DayProposal["kind"] => typeof value === "string" && Object.hasOwn(DECODERS, value)

export const decodeProposal = (value: unknown): DayProposal => {
  const decoded = isRecord(value) && isKind(value.kind) && isFiled(value) ? DECODERS[value.kind](value) : null
  if (decoded === null) throw new Error(`A proposal of Day's assistant in ${STORE} is not one: a block, a Later row, a Goal, a Land block, a Tonight item or a spec, with its id, reason and instant.`)
  return decoded
}
