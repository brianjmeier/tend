// log.ts — the record: every line Day's own store writes, each an instant, what happened, and what it refers to (a block — the same id travels between the day and Later — or a north, or nothing), the line an act on a block appends, and the log as the page reads it one planning day at a time: that day's lines oldest first, today's count, and the nearest days either side that hold lines. Imports lib/decode and time. No Tend import; nothing here reaches node.

import { isRecord, isString, isTimestamp } from "./lib/decode"
import { writtenOf, type Instant, type PlanningClock, type PlanningDay } from "./time"

const REFERS_KINDS = ["none", "block", "north"] as const
export type Refers = { kind: (typeof REFERS_KINDS)[number]; id: string }
export type LogLine = { at: Instant; what: string; refers: Refers }

export const NO_REFERENCE: Refers = { kind: "none", id: "" }

export const refersTo = (id: string): Refers => ({ kind: "block", id })

export const northKeyOf = (scope: { kind: string; id: string }): string => `${scope.kind}:${scope.id}`

export const refersToNorth = (scope: { kind: string; id: string }): Refers => ({ kind: "north", id: northKeyOf(scope) })

export const lineOf = (at: Instant, what: string, refers: Refers = NO_REFERENCE): LogLine => ({ at, what, refers })

export const logged = (state: { readonly log: readonly LogLine[] }, at: Instant, what: string, id: string): LogLine[] => [...state.log, lineOf(at, what, refersTo(id))]

const STORE = "day.json"

export const encodeLogLine = (line: LogLine) => ({ at: writtenOf(line.at), what: line.what, refers: { ...line.refers } })

const isRefers = (value: unknown): value is Refers => isRecord(value) && REFERS_KINDS.includes(value.kind as Refers["kind"]) && isString(value.id)

const refersOf = (value: unknown): Refers => {
  if (value === undefined) return NO_REFERENCE
  if (!isRefers(value)) throw new Error(`A log line in ${STORE} refers to something that is not a block or a north.`)
  return { kind: value.kind, id: value.id }
}

export const decodeLogLine = (value: unknown): LogLine => {
  if (!isRecord(value) || !isTimestamp(value.at) || !isString(value.what)) throw new Error(`A log line in ${STORE} is not one: it must carry a UTC instant and what happened.`)
  return { at: Date.parse(value.at), what: value.what, refers: refersOf(value.refers) }
}

/** One planning day of the log: its lines oldest first, how many today holds, and the nearest day either side holding lines — none past today, and today itself once the day shown is behind it. */
export type LogPage = { day: PlanningDay; lines: LogLine[]; today: number; earlier: PlanningDay | ""; later: PlanningDay | "" }

const byTime = (a: LogLine, b: LogLine): number => a.at - b.at

export const logPageOf = (log: readonly LogLine[], clock: PlanningClock, asked: PlanningDay | "", now: Instant): LogPage => {
  const today = clock.dayOf(now)
  const day = asked === "" || asked > today ? today : asked
  const dayed = log.map((line) => ({ line, day: clock.dayOf(line.at) }))
  const days = [...new Set(dayed.map((each) => each.day))].sort()
  const ahead = [...days, today].filter((each) => each > day).sort()
  return {
    day,
    lines: dayed.filter((each) => each.day === day).map((each) => each.line).sort(byTime),
    today: dayed.filter((each) => each.day === today).length,
    earlier: days.filter((each) => each < day).at(-1) ?? "",
    later: ahead[0] ?? "",
  }
}
