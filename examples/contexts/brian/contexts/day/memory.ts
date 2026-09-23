// memory.ts — what Day keeps: the blocks Brian cut, the day's log, and the planning day each once-a-day rule last ran for. Every time in it is an instant; a planning day is a key, never a time. Imports lib/decode and time. No Tend import; nothing here reaches node.

import { boundedLine, isRecord, isString, isTimestamp } from "./lib/decode"
import type { Instant, PlanningDay } from "./time"

export type Block = { id: string; title: string; start: Instant; end: Instant }
export type LogLine = { at: Instant; what: string }
export type State = { blocks: Block[]; log: LogLine[]; ran: Record<string, PlanningDay> }

export const EMPTY_STATE: State = { blocks: [], log: [], ran: {} }
export const STATE = { name: "day.json" }

type Written<T> = { [K in keyof T]: T[K] extends Instant ? string : T[K] }

const PLANNING_DAY = /^\d{4}-\d{2}-\d{2}$/
const TITLE_AT_MOST = 200

export const hasRunOn = (state: State, rule: string, day: PlanningDay): boolean => state.ran[rule] === day

export const ranOn = (state: State, rule: string, day: PlanningDay): State => ({ ...state, ran: { ...state.ran, [rule]: day } })

const written = (at: Instant): string => new Date(at).toISOString()

export const encodeState = (state: State): { blocks: Written<Block>[]; log: Written<LogLine>[]; ran: Record<string, PlanningDay> } => ({
  blocks: state.blocks.map((block) => ({ ...block, start: written(block.start), end: written(block.end) })),
  log: state.log.map((line) => ({ ...line, at: written(line.at) })),
  ran: { ...state.ran },
})

const isBlock = (value: unknown): value is Written<Block> =>
  isRecord(value) && boundedLine(value.id, TITLE_AT_MOST) && boundedLine(value.title, TITLE_AT_MOST) && isTimestamp(value.start) && isTimestamp(value.end) && Date.parse(value.end) > Date.parse(value.start)

const isLogLine = (value: unknown): value is Written<LogLine> => isRecord(value) && isTimestamp(value.at) && isString(value.what)

const isPlanningDay = (value: unknown): value is PlanningDay => isString(value) && PLANNING_DAY.test(value)

const blockOf = (value: unknown): Block => {
  if (!isBlock(value)) throw new Error(`A block in ${STATE.name} is not one: its edges must be UTC instants and its end after its start.`)
  return { id: value.id, title: value.title, start: Date.parse(value.start), end: Date.parse(value.end) }
}

const logLineOf = (value: unknown): LogLine => {
  if (!isLogLine(value)) throw new Error(`A log line in ${STATE.name} is not one: it must carry a UTC instant and what happened.`)
  return { at: Date.parse(value.at), what: value.what }
}

const ranOf = (value: unknown): Record<string, PlanningDay> => {
  if (!isRecord(value) || !Object.values(value).every(isPlanningDay)) throw new Error(`The once-a-day marks in ${STATE.name} must each name a planning day, YYYY-MM-DD.`)
  return { ...value } as Record<string, PlanningDay>
}

export const decodeState = (value: unknown): State => {
  if (!isRecord(value) || !Array.isArray(value.blocks) || !Array.isArray(value.log)) throw new Error(`${STATE.name} is not Day's store.`)
  return { blocks: value.blocks.map(blockOf), log: value.log.map(logLineOf), ran: ranOf(value.ran) }
}
