// assistant-proposal.ts — what Day's assistant proposes and Brian takes (Q1, Q4, 2026-09-30). A proposal is a row in day.json, checked by `if`s when it is filed (its span inside today, its Later row, item and Goal standing) and again when taken. Taking one runs the same act as Brian's own press — cut, plan from Later, put in Later, create or revise a Goal, cut a Land block, put a thing on tonight's list — or run one listed anyway —, ask Backlog to file and spec a ticket (ruling 11), attach a repository or ask Backlog to remove a blocker (the refusal audit) — or, for another station's own action (DAY-05), press it on the page as Brian, never in Day's code — and every Take of Day's own acts lands in the edit history (needs-you rulings): undoing it puts the proposal back on the plate (ruling 13), a Goal as it stood, tonight's list without it, a spec asked of Backlog to withdraw, and a blocker asked of it to put back; Take all is one entry. A block whose span passed is placed at the next free time today. The kinds are a table, so a later slice adds a kind by adding a row. Imports block, goal, later, log, names, night, repository, spec, unblock, undo; types from asked, memory, time and lib. No Tend value; nothing here reaches node.

import type { StationActionListing } from "tend"

import type { Opening } from "./asked"
import { cutBlock, readName, textName, titleOf, type Block, type BlockName } from "./block"
import { createGoal, goalOf, reviseGoal } from "./goal"
import { encodePr, isNotClosed, isPrRef } from "./land"
import { hasLength, type Span } from "./cutting"
import { addLaterRow, freeForDuration, planRowAt } from "./later"
import { boundedLine, isRecord, isString, isTimestamp } from "./lib/decode"
import type { PrRef } from "./lib/land-requests"
import type { PrFeed } from "./lib/pr-items"
import { NO_ITEMS, type Items } from "./lib/item-shapes"
import { clip, countWord, oneLine } from "./lib/text"
import { lineOf, refersToGoal } from "./log"
import type { State } from "./memory"
import { pickedName, textNameOf } from "./names"
import { addTonight, heldOf, isAnywayStanding, isOnTonight, isTonightRef, keyOf, runTonightAnyway, titleOfRef, type Eligibility, type Hold, type TonightRef } from "./night"
import { attachRepository, checkedRepository, type DayRepositories } from "./repository"
import { DROP_PROPOSAL, TAKE_PRESS, type DrawnDayProposal, type DrawnPress } from "./presentation"
import { writtenOf, type Instant, type PlanningClock } from "./time"
import { askSpec, specRequestOfTitle, WITHDRAWING } from "./spec"
import { standingUnblockOf, unblockTaken } from "./unblock"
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
/** Slice 8 (Q6): a thing for tonight's list — a block, a row of Later or a Backlog item — with the brief its worker gets when its name is none. Filed only once it passes Night's `if`; taking it puts it on the list. With `anyway` (the refusal audit), the assistant's one-line why it runs over what Backlog says holds it back — on the list already or not — which Brian's Take makes his word. */
export type TonightProposal = Filed & { kind: "tonight"; title: string; ref: TonightRef; note: string; anyway?: string }
/** Ruling 11: a ticket for Backlog to file and open a spec conversation about, with the assistant's notes and the repository the spec reads ("" for Backlog's own). Taking it opens Backlog's `file-and-spec` request. */
export type SpecProposal = Filed & { kind: "spec"; title: string; notes: string; repository: string }
/** The refusal audit: a repository Workers manages, for a block or a row of Later (`target`) that resolves none — so its worker, tonight's included, has one to start in. Taking it attaches it, as Brian's Attach does. */
export type RepositoryProposal = Filed & { kind: "repository"; title: string; target: string; repository: string }
/** The refusal audit: what makes `blockedBy` block the ticket `key`, for Backlog to take away; `title` is the ticket's. Taking it opens Backlog's `unblock` request, and undo its `reblock`. */
export type UnblockProposal = Filed & { kind: "unblock"; title: string; key: string; blockedBy: string }
/** DAY-05: another station's own action, with its exact input, that Brian did not let the assistant call itself. Taking it presses that action on the page as Brian — never in Day's code — its `confirm` field ("" when none) asked of him first. */
export type ActionProposal = Filed & { kind: "action"; title: string; station: string; stationTitle: string; action: string; input: Record<string, unknown>; confirm: string }
export type DayProposal = BlockProposal | LaterProposal | GoalLineProposal | LandProposal | TonightProposal | SpecProposal | RepositoryProposal | UnblockProposal | ActionProposal

export const PROPOSALS_AT_MOST = 40
export const CUT_AT_MOST = 24
const REASON_AT_MOST = 300
const ID_AT_MOST = 200
const STORE = "day.json"

const refuse = (reason: string): never => { throw new Error(reason) }

export type ProposalInput = { title: string; start: number; end: number; later?: string; item?: ItemRef; goalId?: string; reason: string }
export type FilingPorts = { clock: PlanningClock; now: Instant; items: Items; newId: () => string; repositories: DayRepositories }

const readReason = (reason: string): string => {
  const line = oneLine(reason)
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

const withProposal = (state: State, proposal: DayProposal, words: string): { state: State; id: string } =>
  ({ state: withProposals(state, [...state.assistantProposals, proposal], proposal.at, words), id: proposal.id })

export const proposeBlock = (state: State, input: ProposalInput, ports: FilingPorts): { state: State; id: string } => {
  const proposal = blockOf(state, input, ports, "")
  return withProposal(state, proposal, `Day proposed · ${proposal.title}`)
}

export const proposeLater = (state: State, input: { title: string; item?: ItemRef; goalId?: string; reason: string }, ports: FilingPorts): { state: State; id: string } => {
  const title = readName(input.title)
  const item = standingItem(ports.items, input.item)
  const proposal: LaterProposal = { id: ports.newId(), kind: "later", title, ...(item === undefined ? {} : { item }), goalId: standingGoal(state, input.goalId), reason: readReason(input.reason), at: ports.now, cut: "" }
  return withProposal(state, proposal, `Day proposed for Later · ${title}`)
}

export const proposeGoalLine = (state: State, input: { line: string; goalId?: string; repository?: string; reason: string }, ports: FilingPorts): { state: State; id: string } => {
  if (!boundedLine(input.line, ID_AT_MOST)) return refuse("A proposed Goal is one line of at most 200 characters.")
  const repository = input.repository ?? ""
  if (repository !== "" && !boundedLine(repository, ID_AT_MOST)) return refuse("A Goal repository is one line of at most 200 characters.")
  const proposal: GoalLineProposal = { id: ports.newId(), kind: "goal", line: input.line, goalId: standingGoal(state, input.goalId), repository, reason: readReason(input.reason), at: ports.now, cut: "" }
  return withProposal(state, proposal, `Day proposed a Goal · ${input.line}`)
}

const LAND_TITLE_AT_MOST = 200

/** A Land block, checked: the pull request standing in PRs' list, titled `Land #n · <its title>`, its span inside today. */
export const proposeLand = (state: State, input: { pr: number; start: number; end: number; reason: string }, ports: FilingPorts, prs: PrFeed): { state: State; id: string } => {
  if (prs.status === "missing") return refuse("PRs has published no pull requests yet; read the day again once it has.")
  const item = prs.items.find((each) => each.number === input.pr) ?? refuse(`#${input.pr} is not among PRs' pull requests; read the day again.`)
  if (!isNotClosed(item)) refuse(`#${input.pr} was closed without merging; there is nothing to land.`)
  const title = clip(oneLine(`Land #${item.number} · ${item.title}`), LAND_TITLE_AT_MOST)
  checkSpan(title, input, ports)
  const proposal: LandProposal = { id: ports.newId(), kind: "land", title, start: input.start, end: input.end, pr: { repository: item.repository, number: item.number }, reason: readReason(input.reason), at: ports.now, cut: "" }
  return withProposal(state, proposal, `Day proposed · ${title}`)
}

/** What the assistant is told when Night's `if` refuses its candidate: the way round, where there is one it may propose. */
const HINTS: Readonly<Record<Hold, string>> = {
  runs: "",
  refused: "",
  repository: " Propose one with proposeRepository first.",
  blocked: " To run it anyway, propose it again with anyway, your one-line why; Brian takes it or drops it.",
  backlog: " Propose it once Backlog answered.",
}

const readAnyway = (anyway: string | undefined): string => {
  const line = oneLine(anyway ?? "")
  if (line !== "" && !boundedLine(line, REASON_AT_MOST)) return refuse(`Why it runs anyway is one line of at most ${REASON_AT_MOST} characters.`)
  return line
}

/** The refusal audit: running a thing already on the list anyway — only one Backlog says is held back, and not yet run anyway. */
const checkRunAnyway = (state: State, ref: TonightRef, anyway: string, ports: FilingPorts): void => {
  const listed = state.night.list.find((item) => keyOf(item.ref) === keyOf(ref))!
  if (anyway === "" || isAnywayStanding(state, ref, ports.items)) refuse("It is already on tonight's list.")
  const held = heldOf(state, ref, listed.note, ports, "brian", false)
  if (held.hold === "runs") refuse("Nothing holds it back: it runs tonight as it is.")
  if (held.hold !== "blocked") refuse(`Not for tonight: ${held.reason}${HINTS[held.hold]}`)
}

/** Q6: a Tonight candidate, filed only when it passes Night's `if` — the stricter one for the assistant — and not already waiting as a proposal. With `anyway` it may set aside what Backlog says holds it back, never a gate or a missing repository; on a thing Brian already listed, it proposes running that anyway. */
export const proposeTonight = (state: State, input: { ref: TonightRef; note?: string; reason: string; anyway?: string }, ports: FilingPorts): { state: State; id: string } => {
  if (!isTonightRef(input.ref)) return refuse("Name what runs tonight by its kind — block, later, ticket or project — and its id, as read gives them.")
  const ref: TonightRef = { kind: input.ref.kind, id: input.ref.id }
  const note = oneLine(input.note ?? "")
  const anyway = readAnyway(input.anyway)
  if (state.assistantProposals.some((proposal) => proposal.kind === "tonight" && keyOf(proposal.ref) === keyOf(ref))) return refuse("You already proposed it for tonight.")
  if (isOnTonight(state.night, ref)) checkRunAnyway(state, ref, anyway, ports)
  const held = isOnTonight(state.night, ref) ? { hold: "runs" as const, reason: "" } : heldOf(state, ref, note, ports, "assistant", anyway !== "")
  if (held.hold !== "runs") return refuse(`Not for tonight: ${held.reason}${HINTS[held.hold]}`)
  const title = clip(titleOfRef(state, ref, ports.items), ID_AT_MOST)
  const proposal: TonightProposal = { id: ports.newId(), kind: "tonight", title, ref, note, ...(anyway === "" ? {} : { anyway }), reason: readReason(input.reason), at: ports.now, cut: "" }
  return withProposal(state, proposal, `Day proposed for tonight${anyway === "" ? "" : " anyway"} · ${title}`)
}

const targetNameOf = (state: State, id: string): { name: BlockName; purpose?: "afk" } =>
  state.blocks.find((block) => block.id === id) ?? state.later.find((row) => row.id === id) ?? refuse(`There is no block or row ${id}.`)

/** The refusal audit: a repository for a block or a row of Later, one Workers manages. */
export const proposeRepository = (state: State, input: { id: string; repository: string; reason: string }, ports: FilingPorts): { state: State; id: string } => {
  const repository = checkedRepository(input.repository, ports.repositories.catalog)
  const target = targetNameOf(state, input.id)
  if (target.purpose === "afk") return refuse("An AFK event has no Worker repository.")
  const title = clip(titleOf(target.name), ID_AT_MOST)
  const proposal: RepositoryProposal = { id: ports.newId(), kind: "repository", title, target: input.id, repository, reason: readReason(input.reason), at: ports.now, cut: "" }
  return withProposal(state, proposal, `Day proposed a repository · ${title} · ${repository}`)
}

const isBlockedBy = (key: string, blockedBy: string) => (item: Items["items"][number]): boolean =>
  item.kind === "ticket" && item.key === key && (item.blockedBy ?? []).includes(blockedBy)

/** The refusal audit: removing a blocker, filed only for a ticket Backlog publishes blocked by it, and not one already proposed. */
export const proposeUnblock = (state: State, input: { key: string; blockedBy: string; reason: string }, ports: FilingPorts): { state: State; id: string } => {
  const ticket = ports.items.items.find(isBlockedBy(input.key, input.blockedBy)) ?? refuse(`Backlog does not publish ${input.key} blocked by ${input.blockedBy}; read the day again.`)
  const pair = `${input.blockedBy} blocking ${input.key}`
  if (state.assistantProposals.some((proposal) => proposal.kind === "unblock" && proposal.key === input.key && proposal.blockedBy === input.blockedBy)) return refuse(`You already proposed removing ${pair}.`)
  const proposal: UnblockProposal = { id: ports.newId(), kind: "unblock", title: clip(ticket.title, ID_AT_MOST), key: input.key, blockedBy: input.blockedBy, reason: readReason(input.reason), at: ports.now, cut: "" }
  return withProposal(state, proposal, `Day proposed removing ${pair}`)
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
  return withProposal(state, proposal, `Day proposed a spec · ${title}`)
}

const ACTION_INPUT_AT_MOST = 8 * 1024

const bytesOf = (value: unknown): number => new TextEncoder().encode(JSON.stringify(value)).length

/** DAY-05: one of a station's own actions, filed only when a running station lists it as agent-callable, its input a JSON object that fits, and not already waiting with the same input. A confirmation it declares is Brian's to give on Take: an input that sets it already is refused. */
export const proposeAction = (state: State, input: { station: string; action: string; input?: Record<string, unknown>; reason: string }, ports: FilingPorts, listings: readonly StationActionListing[]): { state: State; id: string } => {
  const listing = listings.find((each) => each.station === input.station && each.action === input.action) ?? refuse(`${input.station} lists no action ${input.action} an agent can be granted; read actions again.`)
  const acted = input.input ?? {}
  if (!isRecord(acted) || bytesOf(acted) > ACTION_INPUT_AT_MOST) return refuse(`An action's input is one JSON object of at most ${ACTION_INPUT_AT_MOST / 1024} KiB.`)
  const confirm = listing.confirm ?? ""
  if (confirm !== "" && acted[confirm] !== undefined) return refuse(`Leave ${confirm} out: confirming is Brian's, on Take.`)
  const isSame = (proposal: DayProposal): boolean => proposal.kind === "action" && proposal.station === input.station && proposal.action === input.action && JSON.stringify(proposal.input) === JSON.stringify(acted)
  if (state.assistantProposals.some(isSame)) return refuse("You already proposed that.")
  const title = clip(oneLine(listing.title ?? `${listing.stationTitle} · ${listing.action}`), ID_AT_MOST)
  const proposal: ActionProposal = { id: ports.newId(), kind: "action", title, station: listing.station, stationTitle: clip(oneLine(listing.stationTitle), ID_AT_MOST), action: listing.action, input: { ...acted }, confirm, reason: readReason(input.reason), at: ports.now, cut: "" }
  return withProposal(state, proposal, `Day proposed · ${proposal.stationTitle} · ${title}`)
}

/** Brian's Take of an action proposal ran on the page: off the list, logged. The act was the station's own; Day's undo does not reach it. */
export const actionTaken = (state: State, id: string, at: Instant): State => {
  const proposal = proposalIn(state, id)
  if (proposal.kind !== "action") return refuse("That proposal is Day's to take.")
  return { ...state, assistantProposals: state.assistantProposals.filter((each) => each.id !== id), log: [...state.log, lineOf(at, `Took · ${proposal.stationTitle} · ${proposal.title}`)] }
}

/** The morning cut (B8): a whole plan for today. A new cut replaces the rows of an earlier one Brian has not taken. */
export const proposeCut = (state: State, blocks: readonly ProposalInput[], ports: FilingPorts): { state: State; ids: string[] } => {
  if (blocks.length === 0 || blocks.length > CUT_AT_MOST) return refuse(`A cut holds 1 to ${CUT_AT_MOST} blocks.`)
  const cut = `cut-${ports.newId()}`
  const proposed = blocks.map((block) => blockOf(state, block, ports, cut))
  const kept = state.assistantProposals.filter((proposal) => proposal.cut === "")
  return { state: withProposals(state, [...kept, ...proposed], ports.now, `Day proposed a cut · ${countWord(proposed.length, "block")}`), ids: proposed.map((proposal) => proposal.id) }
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

/** Undo takes it off tonight's list again — or, run anyway over a thing already on it, puts it back waiting — refused once its worker started tonight. */
const takeTonight = (state: State, proposal: TonightProposal, ports: TakingPorts): Taken => {
  const eligibility: Eligibility = { items: ports.items, repositories: ports.repositories }
  const isKey = (item: { ref: TonightRef }): boolean => keyOf(item.ref) === keyOf(proposal.ref)
  const listed = state.night.list.filter(isKey)
  const next = listed.length === 0
    ? addTonight(state, proposal.ref, proposal.note, eligibility, ports.at, proposal.anyway ?? null)
    : runTonightAnyway(state, keyOf(proposal.ref), eligibility, ports.at, proposal.anyway ?? "")
  const item = next.night.list.find(isKey)!
  return { state: acted(state, next, { what: `took ${proposal.title} for tonight`, before: [], after: [], tonight: { before: listed, after: [item] } }, ports.at), cut: [], asks: [] }
}

const takeRepository = (state: State, proposal: RepositoryProposal, ports: TakingPorts): Taken =>
  ({ state: attachRepository(state, proposal.target, proposal.repository, ports.repositories.catalog, ports.at), cut: [], asks: [] })

/** Ruling 11 and the needs-you rulings: the request to Backlog opens now, and undo asks Backlog to withdraw what it filed — no redo files it again. */
const takeSpec = (state: State, proposal: SpecProposal, ports: TakingPorts): Taken => {
  const id = specRequestOfTitle(proposal.title)
  const asked = askSpec(state, { id, title: proposal.title, later: "", ...(proposal.notes === "" ? {} : { notes: proposal.notes }), ...(proposal.repository === "" ? {} : { repository: proposal.repository }) }, ports.at)
  const spec = asked.state.specs.find((each) => each.id === id)!
  return { state: acted(state, asked.state, { what: `took the spec ${proposal.title}`, before: [], after: [], specs: { before: [], after: [spec] } }, ports.at), cut: [], asks: [asked.request] }
}

/** The refusal audit: Backlog asked to take the blocker away, as Brian's own Remove the blocker asks it; undo asks it to put it back. */
const takeUnblock = (state: State, proposal: UnblockProposal, ports: TakingPorts): Taken =>
  unblockTaken(state, { key: proposal.key, blockedBy: proposal.blockedBy }, ports.at)

/** Another station's action is pressed on the page as Brian, never by Day's code. */
const takeElsewhere = (_state: State, proposal: ActionProposal): Taken =>
  refuse(`It runs ${proposal.stationTitle}'s own ${proposal.action} as Brian: take it on the Day page.`)

const TAKES: { readonly [K in DayProposal["kind"]]: (state: State, proposal: Extract<DayProposal, { kind: K }>, ports: TakingPorts) => Taken } = {
  action: takeElsewhere,
  block: takeBlock,
  later: takeLater,
  goal: takeGoal,
  land: takeLand,
  tonight: takeTonight,
  spec: takeSpec,
  repository: takeRepository,
  unblock: takeUnblock,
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
const isDayAct = (proposal: DayProposal): boolean => proposal.kind !== "action"

export const takeAllProposals = (state: State, ports: TakingPorts): Taken => {
  const acts = state.assistantProposals.filter(isDayAct)
  if (acts.length === 0) return refuse("Day has no proposals waiting.")
  const done = acts.reduce((sofar: Taken, proposal) => {
    const taken = takeOne(sofar.state, proposal, ports)
    return { state: taken.state, cut: [...sofar.cut, ...taken.cut], asks: [...sofar.asks, ...taken.asks] }
  }, { state, cut: [], asks: [] })
  const what = `took ${countWord(acts.length, "proposal")} from Day`
  return { state: squashedLast(done.state, acts.length, what), cut: done.cut, asks: done.asks }
}

export const dropProposal = (state: State, id: string, at: Instant): State => {
  const proposal = proposalIn(state, id)
  return { ...state, assistantProposals: state.assistantProposals.filter((each) => each.id !== id), log: [...state.log, lineOf(at, `Day's proposal dropped · ${titleOfProposal(proposal)}`)] }
}

export const titleOfProposal = (proposal: DayProposal): string => (proposal.kind === "goal" ? proposal.line : proposal.title)

export const isPlacedProposal = (proposal: DayProposal): proposal is BlockProposal | LandProposal => proposal.kind === "block" || proposal.kind === "land"

/** A proposal as the assistant reads it back, one line. */
export const proposalLineOf = (proposal: DayProposal, clock: PlanningClock): string => {
  const span = isPlacedProposal(proposal) ? ` · ${clock.timeOf(proposal.start)}–${clock.timeOf(proposal.end)}` : ""
  return `${proposal.id} · ${proposal.kind} · ${titleOfProposal(proposal)}${span}`
}

/** A Tonight proposal stale once Brian listed it — unless it runs a listed thing anyway that Run tonight anyway does not cover now: never run anyway, or stopped again by a blocker Backlog published since. */
const isListedAlready = (state: State, proposal: TonightProposal, items: Items): boolean =>
  isOnTonight(state.night, proposal.ref) && (proposal.anyway === undefined || isAnywayStanding(state, proposal.ref, items))

const isTargetStanding = (state: State, id: string): boolean => state.blocks.some((block) => block.id === id) || state.later.some((row) => row.id === id)

const UNBLOCK_STALE: { readonly [K in "asked" | "reblocking"]: (proposal: UnblockProposal) => string } = {
  asked: () => "Backlog was already asked to remove it.",
  reblocking: (proposal) => `Backlog is putting ${proposal.blockedBy} back; propose it again once it has.`,
}

const unblockStaleOf = (state: State, proposal: UnblockProposal): string => {
  const standing = standingUnblockOf(state.unblocks, proposal)
  return standing === undefined ? "" : UNBLOCK_STALE[standing.state as "asked" | "reblocking"](proposal)
}

/** Whether a Later row or a Goal a proposal names has gone since, and so why Take would refuse. */
export const staleReasonOf = (state: State, proposal: DayProposal, items: Items = NO_ITEMS): string => {
  if (proposal.kind === "block" && proposal.later !== "" && !state.later.some((row) => row.id === proposal.later)) return "Its Later row is gone."
  if ((proposal.kind === "block" || proposal.kind === "later") && proposal.goalId !== "" && goalOf(state.goals, proposal.goalId) === null) return "Its Goal is gone."
  if (proposal.kind === "goal" && proposal.goalId !== "" && goalOf(state.goals, proposal.goalId) === null) return "That Goal is gone."
  if (proposal.kind === "tonight" && isListedAlready(state, proposal, items)) return "It is already on tonight's list."
  if (proposal.kind === "repository" && !isTargetStanding(state, proposal.target)) return "Its block or row is gone."
  if (proposal.kind === "spec" && state.specs.some((spec) => spec.id === specRequestOfTitle(proposal.title) && spec.state === "withdrawing")) return WITHDRAWING
  if (proposal.kind === "spec" && state.specs.some((spec) => spec.id === specRequestOfTitle(proposal.title) && spec.state !== "refused")) return "Backlog was already asked to spec it."
  if (proposal.kind === "unblock") return unblockStaleOf(state, proposal)
  return ""
}

const WORDS: { readonly [K in DayProposal["kind"]]: string } = { block: "block", later: "Later", goal: "Goal", land: "Land", tonight: "Tonight", spec: "Spec", repository: "Repository", unblock: "Unblock", action: "Action" }

const factOf = (state: State, proposal: DayProposal): string => {
  if (proposal.kind === "block") return proposal.later === "" ? "" : "from Later"
  if (proposal.kind === "tonight") return proposal.anyway === undefined ? "" : `runs anyway: ${proposal.anyway}`
  if (proposal.kind === "repository") return proposal.repository
  if (proposal.kind === "unblock") return `removes ${proposal.blockedBy} blocking ${proposal.key}`
  if (proposal.kind === "action") return `${proposal.stationTitle} · ${proposal.action}`
  if (proposal.kind === "later" || proposal.kind === "land" || proposal.kind === "spec") return ""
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
export const drawnProposalOf = (state: State, clock: PlanningClock, placing: Placing = NOT_PLACING, items: Items = NO_ITEMS) => (proposal: DayProposal): DrawnDayProposal => {
  const passed = passedWordsOf(state, proposal, clock, placing)
  const stale = staleReasonOf(state, proposal, items) || passed.stale
  return {
    id: proposal.id,
    title: titleOfProposal(proposal),
    word: WORDS[proposal.kind],
    headline: [passed.fact, factOf(state, proposal), proposal.reason].filter(isWritten).join(" · "),
    span: isPlacedProposal(proposal) ? { start: proposal.start, end: proposal.end } : null,
    spanLabel: isPlacedProposal(proposal) ? `${clock.timeOf(proposal.start)} – ${clock.timeOf(proposal.end)}` : "",
    press: pressOf(proposal, stale),
    menu: [DROP_PROPOSAL],
    at: proposal.at,
    ...(proposal.kind === "action" ? { input: { ...proposal.input } } : {}),
  }
}

/** Take: Day's own press, or — for another station's action — that action pressed as Brian, asking its confirmation first, then `tookAction` here. */
const pressOf = (proposal: DayProposal, stale: string): DrawnPress => {
  const press: DrawnPress = proposal.kind === "action"
    ? { ...TAKE_PRESS, action: proposal.action, elsewhere: { station: proposal.station, after: "tookAction", ...(proposal.confirm === "" ? {} : { confirm: { field: proposal.confirm, question: `${proposal.stationTitle}: ${proposal.title}?` } }) } }
    : TAKE_PRESS
  return stale === "" ? press : { ...press, reason: stale }
}

export const encodeProposal = (proposal: DayProposal) => ({
  ...proposal,
  at: writtenOf(proposal.at),
  ...(isPlacedProposal(proposal) ? { start: writtenOf(proposal.start), end: writtenOf(proposal.end) } : {}),
  ...(proposal.kind === "land" ? { pr: encodePr(proposal.pr) } : {}),
  ...(proposal.kind === "tonight" ? { ref: { kind: proposal.ref.kind, id: proposal.ref.id } } : {}),
  ...(proposal.kind === "action" ? { input: JSON.parse(JSON.stringify(proposal.input)) as Record<string, unknown> } : {}),
  ...("item" in proposal && proposal.item !== undefined ? { item: { ...proposal.item } } : {}),
})

const isLineOrNone = (value: unknown): boolean => value === "" || boundedLine(value, ID_AT_MOST)
const isItemRef = (value: unknown): value is ItemRef => isRecord(value) && (value.kind === "ticket" || value.kind === "project") && boundedLine(value.id, ID_AT_MOST)
const isFiled = (value: Record<string, unknown>): boolean =>
  boundedLine(value.id, ID_AT_MOST) && isString(value.reason) && isTimestamp(value.at) && isLineOrNone(value.cut)

const filedOf = (value: Record<string, unknown>) => ({ reason: value.reason as string, at: Date.parse(value.at as string), cut: value.cut as string })

const DECODERS: { readonly [K in DayProposal["kind"]]: (value: Record<string, unknown>) => Extract<DayProposal, { kind: K }> | null } = {
  block: (value) => (boundedLine(value.title, ID_AT_MOST) && isTimestamp(value.start) && isTimestamp(value.end) && isLineOrNone(value.later) && isLineOrNone(value.goalId) && (value.item === undefined || isItemRef(value.item))
    ? { id: value.id as string, kind: "block", title: value.title, start: Date.parse(value.start), end: Date.parse(value.end), later: value.later as string, ...(value.item === undefined ? {} : { item: { ...(value.item as ItemRef) } }), goalId: value.goalId as string, ...filedOf(value) }
    : null),
  later: (value) => (boundedLine(value.title, ID_AT_MOST) && isLineOrNone(value.goalId) && (value.item === undefined || isItemRef(value.item))
    ? { id: value.id as string, kind: "later", title: value.title, ...(value.item === undefined ? {} : { item: { ...(value.item as ItemRef) } }), goalId: value.goalId as string, ...filedOf(value) }
    : null),
  goal: (value) => (boundedLine(value.line, ID_AT_MOST) && isLineOrNone(value.goalId) && isLineOrNone(value.repository)
    ? { id: value.id as string, kind: "goal", line: value.line, goalId: value.goalId as string, repository: value.repository as string, ...filedOf(value) }
    : null),
  land: (value) => (boundedLine(value.title, ID_AT_MOST) && isTimestamp(value.start) && isTimestamp(value.end) && isPrRef(value.pr)
    ? { id: value.id as string, kind: "land", title: value.title, start: Date.parse(value.start), end: Date.parse(value.end), pr: encodePr(value.pr), ...filedOf(value) }
    : null),
  tonight: (value) => (boundedLine(value.title, ID_AT_MOST) && isTonightRef(value.ref) && isString(value.note) && (value.anyway === undefined || boundedLine(value.anyway, REASON_AT_MOST))
    ? { id: value.id as string, kind: "tonight", title: value.title, ref: { kind: value.ref.kind, id: value.ref.id }, note: value.note, ...(value.anyway === undefined ? {} : { anyway: value.anyway as string }), ...filedOf(value) }
    : null),
  repository: (value) => (boundedLine(value.title, ID_AT_MOST) && boundedLine(value.target, ID_AT_MOST) && boundedLine(value.repository, ID_AT_MOST)
    ? { id: value.id as string, kind: "repository", title: value.title, target: value.target, repository: value.repository, ...filedOf(value) }
    : null),
  unblock: (value) => (boundedLine(value.title, ID_AT_MOST) && boundedLine(value.key, ID_AT_MOST) && boundedLine(value.blockedBy, ID_AT_MOST)
    ? { id: value.id as string, kind: "unblock", title: value.title, key: value.key, blockedBy: value.blockedBy, ...filedOf(value) }
    : null),
  action: (value) => (boundedLine(value.title, ID_AT_MOST) && boundedLine(value.station, ID_AT_MOST) && boundedLine(value.stationTitle, ID_AT_MOST) && boundedLine(value.action, ID_AT_MOST) && isRecord(value.input) && isString(value.confirm)
    ? { id: value.id as string, kind: "action", title: value.title, station: value.station, stationTitle: value.stationTitle, action: value.action, input: { ...value.input }, confirm: value.confirm, ...filedOf(value) }
    : null),
  spec: (value) => (boundedLine(value.title, ID_AT_MOST) && isString(value.notes) && value.notes.length <= NOTES_AT_MOST && isLineOrNone(value.repository)
    ? { id: value.id as string, kind: "spec", title: value.title, notes: value.notes, repository: value.repository as string, ...filedOf(value) }
    : null),
}

const isKind = (value: unknown): value is DayProposal["kind"] => typeof value === "string" && Object.hasOwn(DECODERS, value)

export const decodeProposal = (value: unknown): DayProposal => {
  const decoded = isRecord(value) && isKind(value.kind) && isFiled(value) ? DECODERS[value.kind](value) : null
  if (decoded === null) throw new Error(`A proposal of Day's assistant in ${STORE} is not one: a block, a Later row, a Goal, a Land block, a Tonight item, a spec, a repository or a blocker to remove, with its id, reason and instant.`)
  return decoded
}
