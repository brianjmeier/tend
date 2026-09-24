// memory.ts — what Day keeps: the blocks Brian cut, each with its name, where each block's worker stands with Workers, what is on his radar but not today (Later), the day's log, the planning day each once-a-day rule last ran for, the norths one per scope and every approval of one, which running blocks left today's focus and the closure list of those past a day, and the edit history ⌘Z walks with its position. Every time in it is an instant; a planning day is a key, never a time. Imports block, focus, later, lib/decode, north, start, time and undo. No Tend import; nothing here reaches node.

import { decodeName, encodeName, type Block } from "./block"
import { decodeClosing, decodeFocus, encodeClosing, encodeFocus, type Closing, type FocusStamp } from "./focus"
import { decodeLaterRow, encodeLaterRow, type LaterRow } from "./later"
import { boundedLine, isRecord, isString, isStringArray, isTimestamp } from "./lib/decode"
import { decodeApproval, decodeNorth, encodeApproval, encodeNorth, type North, type NorthApproval } from "./north"
import { decodeStart, encodeStart, type WorkerStart } from "./start"
import { isPlanningDay, writtenOf, type Instant, type PlanningDay } from "./time"
import { EMPTY_UNDO, FOCUS_UNTOUCHED, LATER_UNTOUCHED, type Entry, type Last, type Sides, type UndoStack } from "./undo"

export type { Block } from "./block"
export type LogLine = { at: Instant; what: string }
export type State = { blocks: Block[]; later: LaterRow[]; log: LogLine[]; ran: Record<string, PlanningDay>; norths: North[]; approvals: NorthApproval[]; undo: UndoStack; starts: WorkerStart[]; focus: FocusStamp[]; closure: Closing[] }

export const EMPTY_STATE: State = { blocks: [], later: [], log: [], ran: {}, norths: [], approvals: [], undo: EMPTY_UNDO, starts: [], focus: [], closure: [] }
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
})

const encodeUndo = (undo: UndoStack) => ({ entries: undo.entries.map(encodeEntry), position: undo.position, last: { ...undo.last, ids: [...undo.last.ids], at: writtenOf(undo.last.at) } })

export const encodeState = (state: State) => ({
  blocks: state.blocks.map(encodeBlock),
  later: state.later.map(encodeLaterRow),
  log: state.log.map((line): Written<LogLine> => ({ ...line, at: writtenOf(line.at) })),
  ran: { ...state.ran },
  norths: state.norths.map(encodeNorth),
  approvals: state.approvals.map(encodeApproval),
  undo: encodeUndo(state.undo),
  starts: state.starts.map(encodeStart),
  focus: state.focus.map(encodeFocus),
  closure: state.closure.map(encodeClosing),
})

const REPOSITORY_AT_MOST = 200

/** None, a repository attached by hand, or — written before blocks had one — absent. */
const isRepositoryOrAbsent = (value: unknown): boolean => value === undefined || value === "" || boundedLine(value, REPOSITORY_AT_MOST)

const isBlock = (value: unknown): value is Written<Block> =>
  isRecord(value) && boundedLine(value.id, ID_AT_MOST) && isString(value.reason) && isRepositoryOrAbsent(value.repository) && isTimestamp(value.start) && isTimestamp(value.end) && Date.parse(value.end) > Date.parse(value.start)

const isLogLine = (value: unknown): value is Written<LogLine> => isRecord(value) && isTimestamp(value.at) && isString(value.what)

const blockOf = (value: unknown): Block => {
  if (!isBlock(value)) throw new Error(`A block in ${STATE.name} is not one: its edges must be UTC instants and its end after its start.`)
  return { id: value.id, name: decodeName(value.name), start: Date.parse(value.start), end: Date.parse(value.end), reason: value.reason, repository: value.repository ?? "" }
}

const logLineOf = (value: unknown): LogLine => {
  if (!isLogLine(value)) throw new Error(`A log line in ${STATE.name} is not one: it must carry a UTC instant and what happened.`)
  return { at: Date.parse(value.at), what: value.what }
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

/** The rows of Later an entry touched; an entry written before Later touched none. */
const laterSidesOf = (value: unknown): Sides<LaterRow> => {
  if (value === undefined) return LATER_UNTOUCHED
  if (!isRecord(value) || !Array.isArray(value.before) || !Array.isArray(value.after)) throw new Error(`An entry in ${STATE.name}'s edit history holds rows of Later that are not: before and after.`)
  return { before: value.before.map(decodeLaterRow), after: value.after.map(decodeLaterRow) }
}

/** The back-burner stamps an entry touched; an entry written before back-burner touched none. */
const focusSidesOf = (value: unknown): Sides<FocusStamp> => {
  if (value === undefined) return FOCUS_UNTOUCHED
  if (!isRecord(value) || !Array.isArray(value.before) || !Array.isArray(value.after)) throw new Error(`An entry in ${STATE.name}'s edit history holds back-burner stamps that are not: before and after.`)
  return { before: value.before.map(decodeFocus), after: value.after.map(decodeFocus) }
}

const entryOf = (value: unknown): Entry => {
  if (!isRecord(value) || !isString(value.what) || !Array.isArray(value.before) || !Array.isArray(value.after)) throw new Error(`An entry in ${STATE.name}'s edit history is not one: it names the act and holds the blocks it touched, before and after.`)
  return { what: value.what, before: value.before.map(blockOf), after: value.after.map(blockOf), later: laterSidesOf(value.later), focus: focusSidesOf(value.focus) }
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
  return {
    blocks: value.blocks.map(blockOf),
    later: listOf(value.later).map(decodeLaterRow),
    log: value.log.map(logLineOf),
    ran: ranOf(value.ran),
    norths: oneNorthPerScope(listOf(value.norths).map(decodeNorth)),
    approvals: listOf(value.approvals).map(decodeApproval),
    undo: undoOf(value.undo),
    starts: listOf(value.starts).map(decodeStart),
    focus: listOf(value.focus).map(decodeFocus),
    closure: listOf(value.closure).map(decodeClosing),
  }
}
