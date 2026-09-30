// Day's durable Log lines and one planning-day page at a time. A line carries
// its instant, words and an optional reference to what it recorded.

import { isRecord, isString, isTimestamp } from "./lib/decode"
import { writtenOf, type Instant, type PlanningClock, type PlanningDay } from "./time"

const REFERS_KINDS = ["none", "block", "north", "goal", "report", "session"] as const
export type Refers = { kind: (typeof REFERS_KINDS)[number]; id: string }
export type LogLine = { at: Instant; what: string; refers: Refers }

export const NO_REFERENCE: Refers = { kind: "none", id: "" }

export const refersTo = (id: string): Refers => ({ kind: "block", id })
export const refersToGoal = (id: string): Refers => ({ kind: "goal", id })
export const refersToReport = (id: string): Refers => ({ kind: "report", id })
/** A conversation another station opened with Brian — Backlog's spec of a ticket — by its session. */
export const refersToSession = (id: string): Refers => ({ kind: "session", id })

export const northKeyOf = (scope: { kind: string; id: string }): string => `${scope.kind}:${scope.id}`

export const refersToNorth = (scope: { kind: string; id: string }): Refers => ({ kind: "north", id: northKeyOf(scope) })

export const lineOf = (at: Instant, what: string, refers: Refers = NO_REFERENCE): LogLine => ({ at, what, refers })

export const logged = (state: { readonly log: readonly LogLine[] }, at: Instant, what: string, id: string): LogLine[] => [...state.log, lineOf(at, what, refersTo(id))]

const STORE = "day.json"

export const encodeLogLine = (line: LogLine) => ({ at: writtenOf(line.at), what: line.what, refers: { ...line.refers } })

const isRefers = (value: unknown): value is Refers => isRecord(value) && REFERS_KINDS.includes(value.kind as Refers["kind"]) && isString(value.id)

const refersOf = (value: unknown): Refers => {
  if (value === undefined) return NO_REFERENCE
  if (!isRefers(value)) throw new Error(`A log line in ${STORE} has an unknown reference.`)
  return { kind: value.kind, id: value.id }
}

export const decodeLogLine = (value: unknown): LogLine => {
  if (!isRecord(value) || !isTimestamp(value.at) || !isString(value.what)) throw new Error(`A log line in ${STORE} is not one: it must carry a UTC instant and what happened.`)
  return { at: Date.parse(value.at), what: value.what, refers: refersOf(value.refers) }
}

/** One planning day of the log: its lines oldest first, how many today holds, and the nearest day either side holding lines — none past today, and today itself once the day shown is behind it. */
export type LogPage = { day: PlanningDay; lines: LogLine[]; today: number; earlier: PlanningDay | ""; later: PlanningDay | "" }

const byTime = (a: LogLine, b: LogLine): number => a.at - b.at

export const logPageOf = (log: readonly LogLine[], clock: PlanningClock, asked: PlanningDay | "", now: Instant, otherDays: readonly { day: PlanningDay; count: number }[] = []): LogPage => {
  const today = clock.dayOf(now)
  const day = asked === "" || asked > today ? today : asked
  const dayed = log.map((line) => ({ line, day: clock.dayOf(line.at) }))
  const days = [...new Set([...dayed.map((each) => each.day), ...otherDays.filter((each) => each.count > 0).map((each) => each.day)])].sort()
  const ahead = [...days, today].filter((each) => each > day).sort()
  return {
    day,
    lines: dayed.filter((each) => each.day === day).map((each) => each.line).sort(byTime),
    today: dayed.filter((each) => each.day === today).length + otherDays.filter((each) => each.day === today).reduce((total, each) => total + each.count, 0),
    earlier: days.filter((each) => each < day).at(-1) ?? "",
    later: ahead[0] ?? "",
  }
}
