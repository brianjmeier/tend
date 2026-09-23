// memory.ts — what Day keeps: the blocks Brian cut, each with its name, the day's log, the planning day each once-a-day rule last ran for, the norths one per scope and every approval of one. Every time in it is an instant; a planning day is a key, never a time. Imports block, lib/decode, north and time. No Tend import; nothing here reaches node.

import { decodeName, encodeName, type Block } from "./block"
import { boundedLine, isRecord, isString, isTimestamp } from "./lib/decode"
import { decodeApproval, decodeNorth, encodeApproval, encodeNorth, type North, type NorthApproval } from "./north"
import { isPlanningDay, writtenOf, type Instant, type PlanningDay } from "./time"

export type { Block } from "./block"
export type LogLine = { at: Instant; what: string }
export type State = { blocks: Block[]; log: LogLine[]; ran: Record<string, PlanningDay>; norths: North[]; approvals: NorthApproval[] }

export const EMPTY_STATE: State = { blocks: [], log: [], ran: {}, norths: [], approvals: [] }
export const STATE = { name: "day.json" }

type Written<T> = { [K in keyof T]: T[K] extends Instant ? string : T[K] }

const ID_AT_MOST = 200

export const hasRunOn = (state: State, rule: string, day: PlanningDay): boolean => state.ran[rule] === day

export const ranOn = (state: State, rule: string, day: PlanningDay): State => ({ ...state, ran: { ...state.ran, [rule]: day } })

export const encodeState = (state: State) => ({
  blocks: state.blocks.map((block): Written<Block> => ({ ...block, name: encodeName(block.name), start: writtenOf(block.start), end: writtenOf(block.end) })),
  log: state.log.map((line): Written<LogLine> => ({ ...line, at: writtenOf(line.at) })),
  ran: { ...state.ran },
  norths: state.norths.map(encodeNorth),
  approvals: state.approvals.map(encodeApproval),
})

const isBlock = (value: unknown): value is Written<Block> =>
  isRecord(value) && boundedLine(value.id, ID_AT_MOST) && isString(value.reason) && isTimestamp(value.start) && isTimestamp(value.end) && Date.parse(value.end) > Date.parse(value.start)

const isLogLine = (value: unknown): value is Written<LogLine> => isRecord(value) && isTimestamp(value.at) && isString(value.what)

const blockOf = (value: unknown): Block => {
  if (!isBlock(value)) throw new Error(`A block in ${STATE.name} is not one: its edges must be UTC instants and its end after its start.`)
  return { id: value.id, name: decodeName(value.name), start: Date.parse(value.start), end: Date.parse(value.end), reason: value.reason }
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

export const decodeState = (value: unknown): State => {
  if (!isRecord(value) || !Array.isArray(value.blocks) || !Array.isArray(value.log)) throw new Error(`${STATE.name} is not Day's store.`)
  return {
    blocks: value.blocks.map(blockOf),
    log: value.log.map(logLineOf),
    ran: ranOf(value.ran),
    norths: oneNorthPerScope(listOf(value.norths).map(decodeNorth)),
    approvals: listOf(value.approvals).map(decodeApproval),
  }
}
