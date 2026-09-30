// memory.ts — what Day keeps: the blocks Brian cut, each with its name, where each block's worker stands with Workers, what is on his radar but not today (Later), the day's log, the planning day each once-a-day rule last ran for, the calendar snapshot and consumed meeting starts, the norths one per scope and every approval of one, which running blocks left today's focus and the closure list of those past a day, the edit history ⌘Z walks with its position, every AFK window, the norths workers proposed that Brian has not yet agreed or dismissed, Day's assistant: its session, its grants, and what it proposed that Brian has not taken or dropped; and what Day asked other stations on Brian's or the assistant's behalf: the specs asked of Backlog, the blockers asked of it to remove, and the lands asked of PRs; and Night: tonight's list, the night's window and what it started; and what Brian saw, dismissed and snoozed of Needs you. Every time in it is an instant; a planning day is a key, never a time. No Tend import; nothing here reaches node.

import { decodeWindow, encodeWindow, type AfkWindow } from "./afk"
import { decodeAssistant, encodeAssistant, NO_ASSISTANT, type AssistantRecord } from "./assistant"
import { decodeProposal as decodeDayProposal, encodeProposal as encodeDayProposal, type DayProposal } from "./assistant-proposal"
import { decodeName, encodeName, type Block } from "./block"
import { decodeCalendar, encodeCalendar, EMPTY_CALENDAR, type CalendarMemory } from "./calendar/state"
import { decodeCalendarOutbox, encodeCalendarOutbox, EMPTY_CALENDAR_OUTBOX, type CalendarOutbox } from "./calendar/outbox"
import { decodeClosing, decodeFocus, encodeClosing, encodeFocus, type Closing, type FocusStamp } from "./focus"
import { decodeGoal, encodeGoal, type Goal } from "./goal"
import { decodeGoalProposal, encodeGoalProposal, type GoalProposal } from "./goal-proposal"
import { decodeLand, encodeLand, encodePr, isPrRef, type LandAsk } from "./land"
import { decodeLaterRow, encodeLaterRow, type LaterRow } from "./later"
import { decodeLogLine, encodeLogLine, type LogLine } from "./log"
import { boundedLine, isRecord, isString, isStringArray, isTimestamp } from "./lib/decode"
import { decodeApproval, decodeNorth, encodeApproval, encodeNorth, type North, type NorthApproval } from "./north"
import { decodeNeedMemory, encodeNeedMemory, NO_NEED_MEMORY, type NeedMemory } from "./need-memory"
import { decodeNight, decodeTonightItem, encodeNight, encodeTonightItem, NO_NIGHT, type Night } from "./night"
import { decodeProposal, encodeProposal, type NorthProposal } from "./proposal"
import { decodeSpec, encodeSpec, type SpecAsk } from "./spec"
import { decodeStart, encodeStart, type WorkerStart } from "./start"
import { decodeUnblock, encodeUnblock, type UnblockAsk } from "./unblock"
import { isPlanningDay, writtenOf, type Instant, type PlanningDay } from "./time"
import { EMPTY_UNDO, FOCUS_UNTOUCHED, LATER_UNTOUCHED, type Entry, type Last, type Sides, type UndoStack } from "./undo"

export type { Block } from "./block"
export type { LogLine } from "./log"
export type State = { blocks: Block[]; later: LaterRow[]; log: LogLine[]; ran: Record<string, PlanningDay>; calendar: CalendarMemory; calendarOutbox: CalendarOutbox; goals: Goal[]; goalProposals: GoalProposal[]; norths: North[]; approvals: NorthApproval[]; undo: UndoStack; starts: WorkerStart[]; focus: FocusStamp[]; closure: Closing[]; afk: AfkWindow[]; proposals: NorthProposal[]; assistant: AssistantRecord; assistantProposals: DayProposal[]; specs: SpecAsk[]; unblocks: UnblockAsk[]; lands: LandAsk[]; night: Night; needs: NeedMemory }

export const EMPTY_STATE: State = { blocks: [], later: [], log: [], ran: {}, calendar: EMPTY_CALENDAR, calendarOutbox: EMPTY_CALENDAR_OUTBOX, goals: [], goalProposals: [], norths: [], approvals: [], undo: EMPTY_UNDO, starts: [], focus: [], closure: [], afk: [], proposals: [], assistant: NO_ASSISTANT, assistantProposals: [], specs: [], unblocks: [], lands: [], night: NO_NIGHT, needs: NO_NEED_MEMORY }
export const STATE = { name: "day.json" }

type Written<T> = { [K in keyof T]: T[K] extends Instant ? string : T[K] }

const ID_AT_MOST = 200

export const hasRunOn = (state: State, rule: string, day: PlanningDay): boolean => state.ran[rule] === day

export const ranOn = (state: State, rule: string, day: PlanningDay): State => ({ ...state, ran: { ...state.ran, [rule]: day } })

const encodeBlock = (block: Block): Written<Block> => ({ ...block, name: encodeName(block.name), start: writtenOf(block.start), end: writtenOf(block.end) })

const encodeEntry = (entry: Entry) => ({
  what: entry.what,
  before: entry.before.map(encodeBlock),
  after: entry.after.map(encodeBlock),
  later: { before: entry.later.before.map(encodeLaterRow), after: entry.later.after.map(encodeLaterRow) },
  focus: { before: entry.focus.before.map(encodeFocus), after: entry.focus.after.map(encodeFocus) },
  ...(entry.rules === undefined ? {} : { rules: { before: entry.rules.before, after: entry.rules.after } }),
  ...(entry.afk === undefined ? {} : { afk: { before: entry.afk.before.map(encodeWindow), after: entry.afk.after.map(encodeWindow) } }),
  ...(entry.proposals === undefined ? {} : { proposals: { before: entry.proposals.before.map(encodeDayProposal), after: entry.proposals.after.map(encodeDayProposal) } }),
  ...(entry.goals === undefined ? {} : { goals: { before: entry.goals.before.map(encodeGoal), after: entry.goals.after.map(encodeGoal) } }),
  ...(entry.tonight === undefined ? {} : { tonight: { before: entry.tonight.before.map(encodeTonightItem), after: entry.tonight.after.map(encodeTonightItem) } }),
  ...(entry.specs === undefined ? {} : { specs: { before: entry.specs.before.map(encodeSpec), after: entry.specs.after.map(encodeSpec) } }),
  ...(entry.unblocks === undefined ? {} : { unblocks: { before: entry.unblocks.before.map(encodeUnblock), after: entry.unblocks.after.map(encodeUnblock) } }),
})

const encodeUndo = (undo: UndoStack) => ({ entries: undo.entries.map(encodeEntry), position: undo.position, last: { ...undo.last, ids: [...undo.last.ids], at: writtenOf(undo.last.at) } })

export const encodeState = (state: State) => ({
  blocks: state.blocks.map(encodeBlock),
  later: state.later.map(encodeLaterRow),
  log: state.log.map(encodeLogLine),
  ran: { ...state.ran },
  calendar: encodeCalendar(state.calendar),
  calendarOutbox: encodeCalendarOutbox(state.calendarOutbox),
  goals: state.goals.map(encodeGoal),
  goalProposals: state.goalProposals.map(encodeGoalProposal),
  norths: state.norths.map(encodeNorth),
  approvals: state.approvals.map(encodeApproval),
  undo: encodeUndo(state.undo),
  starts: state.starts.map(encodeStart),
  focus: state.focus.map(encodeFocus),
  closure: state.closure.map(encodeClosing),
  afk: state.afk.map(encodeWindow),
  proposals: state.proposals.map(encodeProposal),
  assistant: encodeAssistant(state.assistant),
  assistantProposals: state.assistantProposals.map(encodeDayProposal),
  specs: state.specs.map(encodeSpec),
  unblocks: state.unblocks.map(encodeUnblock),
  lands: state.lands.map(encodeLand),
  night: encodeNight(state.night),
  needs: encodeNeedMemory(state.needs),
})

const REPOSITORY_AT_MOST = 200

/** None, a repository attached by hand, or — written before blocks had one — absent. */
const isRepositoryOrAbsent = (value: unknown): boolean => value === undefined || value === "" || boundedLine(value, REPOSITORY_AT_MOST)

const isBlock = (value: unknown): value is Written<Block> =>
  isRecord(value) && (value.pr === undefined || isPrRef(value.pr)) && boundedLine(value.id, ID_AT_MOST) && isString(value.reason) && isRepositoryOrAbsent(value.repository) && (value.purpose === undefined || value.purpose === "afk") && (value.goalId === undefined || boundedLine(value.goalId, ID_AT_MOST)) && isTimestamp(value.start) && isTimestamp(value.end) && Date.parse(value.end) > Date.parse(value.start)

const blockOf = (value: unknown): Block => {
  if (!isBlock(value)) throw new Error(`A block in ${STATE.name} is not one: its edges must be UTC instants and its end after its start.`)
  return { id: value.id, name: decodeName(value.name), start: Date.parse(value.start), end: Date.parse(value.end), reason: value.reason, repository: value.repository ?? "", ...(value.purpose === undefined ? {} : { purpose: value.purpose }), ...(value.goalId === undefined ? {} : { goalId: value.goalId }), ...(value.pr === undefined ? {} : { pr: encodePr(value.pr) }) }
}

const ranOf = (value: unknown): Record<string, PlanningDay> => {
  if (!isRecord(value) || !Object.values(value).every(isPlanningDay)) throw new Error(`The once-a-day marks in ${STATE.name} must each name a planning day, YYYY-MM-DD.`)
  return { ...value } as Record<string, PlanningDay>
}

const listOf = (value: unknown): unknown[] => (Array.isArray(value) ? value : [])

const oneNorthPerScope = (norths: North[]): North[] => {
  const keys = norths.map((north) => `${north.scope.kind} ${north.scope.id}`)
  const repeated = keys.find((key, index) => keys.indexOf(key) !== index)
  if (repeated !== undefined) throw new Error(`${STATE.name} holds two norths for ${repeated}; a scope has one.`)
  return norths
}

const LAST_KINDS: readonly Last["kind"][] = ["act", "undo", "redo"]

/** What an entry touched in one collection, each side decoded; an entry written before the collection existed touched none. */
const sidesOf = <T>(value: unknown, untouched: Sides<T>, decode: (each: unknown) => T, held: string): Sides<T> => {
  if (value === undefined) return untouched
  if (!isRecord(value) || !Array.isArray(value.before) || !Array.isArray(value.after)) throw new Error(`An entry in ${STATE.name}'s edit history holds ${held} that are not: before and after.`)
  return { before: value.before.map(decode), after: value.after.map(decode) }
}

const entryOf = (value: unknown): Entry => {
  if (!isRecord(value) || !isString(value.what) || !Array.isArray(value.before) || !Array.isArray(value.after)) throw new Error(`An entry in ${STATE.name}'s edit history is not one: it names the act and holds the blocks it touched, before and after.`)
  const ruleOf = (each: unknown) => {
    if (!isRecord(each) || !isString(each.rule) || !isPlanningDay(each.day)) throw new Error(`An entry in ${STATE.name}'s edit history holds a once-a-day mark that is not one.`)
    return { rule: each.rule, day: each.day }
  }
  return { what: value.what, before: value.before.map(blockOf), after: value.after.map(blockOf), later: sidesOf(value.later, LATER_UNTOUCHED, decodeLaterRow, "rows of Later"), focus: sidesOf(value.focus, FOCUS_UNTOUCHED, decodeFocus, "back-burner stamps"), ...(value.rules === undefined ? {} : { rules: sidesOf(value.rules, { before: [], after: [] }, ruleOf, "once-a-day marks") }), ...(value.afk === undefined ? {} : { afk: sidesOf(value.afk, { before: [], after: [] }, decodeWindow, "AFK windows") }), ...(value.proposals === undefined ? {} : { proposals: sidesOf(value.proposals, { before: [], after: [] }, decodeDayProposal, "proposals of Day's assistant") }),
    ...(value.goals === undefined ? {} : { goals: sidesOf(value.goals, { before: [], after: [] }, decodeGoal, "Goals") }),
    ...(value.tonight === undefined ? {} : { tonight: sidesOf(value.tonight, { before: [], after: [] }, decodeTonightItem, "things on tonight's list") }),
    ...(value.specs === undefined ? {} : { specs: sidesOf(value.specs, { before: [], after: [] }, decodeSpec, "specs asked of Backlog") }),
    ...(value.unblocks === undefined ? {} : { unblocks: sidesOf(value.unblocks, { before: [], after: [] }, decodeUnblock, "blockers Backlog was asked to remove") }) }
}

const isLast = (value: unknown): value is Written<Last> =>
  isRecord(value) && LAST_KINDS.includes(value.kind as Last["kind"]) && typeof value.isRefused === "boolean" && isString(value.what) && isString(value.reason) && isStringArray(value.ids) && isTimestamp(value.at)

const undoOf = (value: unknown): UndoStack => {
  if (value === undefined) return EMPTY_UNDO
  if (!isRecord(value) || !Array.isArray(value.entries)) throw new Error(`${STATE.name}'s edit history is not one.`)
  const entries = value.entries.map(entryOf)
  const position = value.position
  if (typeof position !== "number" || !Number.isInteger(position) || position < 0 || position > entries.length) throw new Error(`${STATE.name}'s edit history stands at a position it does not hold.`)
  if (!isLast(value.last)) throw new Error(`${STATE.name}'s edit history does not say what it last did.`)
  return { entries, position, last: { ...value.last, ids: [...value.last.ids], at: Date.parse(value.last.at) } }
}

export const decodeState = (value: unknown): State => {
  if (!isRecord(value) || !Array.isArray(value.blocks) || !Array.isArray(value.log)) throw new Error(`${STATE.name} is not Day's store.`)
  const goals = listOf(value.goals).map(decodeGoal)
  const repeated = goals.find((goal, index) => goals.findIndex((other) => other.id === goal.id) !== index)
  if (repeated !== undefined) throw new Error(`${STATE.name} holds two Goals with id ${repeated.id}.`)
  const blocks = value.blocks.map(blockOf)
  const later = listOf(value.later).map(decodeLaterRow)
  const goalProposals = listOf(value.goalProposals).map(decodeGoalProposal)
  const standing = new Set(goals.map((goal) => goal.id))
  for (const block of blocks) if (block.goalId !== undefined && !standing.has(block.goalId)) throw new Error(`Block ${block.id} names a Goal ${block.goalId} that is not in ${STATE.name}.`)
  for (const row of later) if (row.goalId !== undefined && !standing.has(row.goalId)) throw new Error(`Later row ${row.id} names a Goal ${row.goalId} that is not in ${STATE.name}.`)
  if (new Set(goalProposals.map((proposal) => proposal.id)).size !== goalProposals.length) throw new Error(`${STATE.name} holds two Goal suggestions with one id.`)
  for (const proposal of goalProposals) if (proposal.status === "approved" && !standing.has(proposal.approvedGoalId)) throw new Error(`Goal suggestion ${proposal.id} names a Goal that is not in ${STATE.name}.`)
  return {
    blocks,
    later,
    log: value.log.map(decodeLogLine),
    ran: ranOf(value.ran),
    calendar: decodeCalendar(value.calendar),
    calendarOutbox: decodeCalendarOutbox(value.calendarOutbox),
    goals,
    goalProposals,
    norths: oneNorthPerScope(listOf(value.norths).map(decodeNorth)),
    approvals: listOf(value.approvals).map(decodeApproval),
    undo: undoOf(value.undo),
    starts: listOf(value.starts).map(decodeStart),
    focus: listOf(value.focus).map(decodeFocus),
    closure: listOf(value.closure).map(decodeClosing),
    afk: listOf(value.afk).map(decodeWindow),
    proposals: listOf(value.proposals).map(decodeProposal),
    assistant: decodeAssistant(value.assistant),
    assistantProposals: listOf(value.assistantProposals).map(decodeDayProposal),
    specs: listOf(value.specs).map(decodeSpec),
    unblocks: listOf(value.unblocks).map(decodeUnblock),
    lands: listOf(value.lands).map(decodeLand),
    night: decodeNight(value.night),
    needs: decodeNeedMemory(value.needs),
  }
}
