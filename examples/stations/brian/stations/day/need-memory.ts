
import { boundedLine, isRecord, isString, isTimestamp } from "./lib/decode"
import { lineOf } from "./log"
import type { State } from "./memory"
import { SNOOZES, type SnoozeFor } from "./presentation"
import { writtenOf, type Instant, type PlanningClock } from "./time"

export type NeedMark = { id: string; at: Instant }
export type NeedSnooze = { id: string; title: string; until: Instant; at: Instant }
export type NeedMemory = { seen: NeedMark[]; dismissed: NeedMark[]; snoozed: NeedSnooze[] }

export const NO_NEED_MEMORY: NeedMemory = { seen: [], dismissed: [], snoozed: [] }

export const MARKS_AT_MOST = 500
export const SNOOZES_AT_MOST = 200
const ID_AT_MOST = 400
const TITLE_AT_MOST = 300
const STORE = "day.json"

const MORNING = "08:00"
const HOUR = 60 * 60 * 1000

const UNTIL: Readonly<Record<SnoozeFor, (clock: PlanningClock, at: Instant) => Instant>> = {
  hour: (_clock, at) => at + HOUR,
  morning: (clock, at) => clock.timerAt(clock.dayOf(at + 24 * HOUR), MORNING),
}

export const isSnoozeFor = (value: unknown): value is SnoozeFor => SNOOZES.includes(value as SnoozeFor)

export const snoozedUntil = (clock: PlanningClock, at: Instant, until: SnoozeFor): Instant => UNTIL[until](clock, at)

const newest = <T extends { at: Instant }>(marks: readonly T[], most: number): T[] => [...marks].sort((left, right) => left.at - right.at).slice(-most)

export const isSeen = (memory: NeedMemory, id: string): boolean => memory.seen.some((mark) => mark.id === id)
export const isDismissed = (memory: NeedMemory, id: string): boolean => memory.dismissed.some((mark) => mark.id === id)
export const isSnoozed = (memory: NeedMemory, id: string, now: Instant): boolean => memory.snoozed.some((snooze) => snooze.id === id && snooze.until > now)

export const seeNeeds = (state: State, ids: readonly string[], at: Instant): State => {
  const fresh = [...new Set(ids)].filter((id) => boundedLine(id, ID_AT_MOST) && !isSeen(state.needs, id))
  if (fresh.length === 0) return state
  return { ...state, needs: { ...state.needs, seen: newest([...state.needs.seen, ...fresh.map((id) => ({ id, at }))], MARKS_AT_MOST) } }
}

export const dismissNeed = (state: State, need: { id: string; title: string }, at: Instant): State => ({
  ...state,
  needs: { ...state.needs, dismissed: newest([...state.needs.dismissed.filter((mark) => mark.id !== need.id), { id: need.id, at }], MARKS_AT_MOST), snoozed: state.needs.snoozed.filter((snooze) => snooze.id !== need.id) },
  log: [...state.log, lineOf(at, `Dismissed · ${need.title}`)],
})

export const snoozeNeed = (state: State, need: { id: string; title: string }, until: Instant, clock: PlanningClock, at: Instant): State => ({
  ...state,
  needs: { ...state.needs, snoozed: newest([...state.needs.snoozed.filter((snooze) => snooze.id !== need.id), { id: need.id, title: need.title.slice(0, TITLE_AT_MOST), until, at }], SNOOZES_AT_MOST) },
  log: [...state.log, lineOf(at, `Snoozed · ${need.title} · until ${clock.dayOf(until) === clock.dayOf(at) ? clock.timeOf(until) : `${clock.dateOf(until)} ${clock.timeOf(until)}`}`)],
})

export const wakeSnoozes = (state: State, at: Instant): State => {
  const woken = state.needs.snoozed.filter((snooze) => snooze.until <= at)
  if (woken.length === 0) return state
  return {
    ...state,
    needs: { ...state.needs, snoozed: state.needs.snoozed.filter((snooze) => snooze.until > at) },
    log: [...state.log, ...woken.map((snooze) => lineOf(at, `Back from snooze · ${snooze.title}`))],
  }
}

export const encodeNeedMemory = (memory: NeedMemory) => ({
  seen: memory.seen.map((mark) => ({ id: mark.id, at: writtenOf(mark.at) })),
  dismissed: memory.dismissed.map((mark) => ({ id: mark.id, at: writtenOf(mark.at) })),
  snoozed: memory.snoozed.map((snooze) => ({ ...snooze, until: writtenOf(snooze.until), at: writtenOf(snooze.at) })),
})

const refuse = (): never => { throw new Error(`What ${STORE} keeps of Needs you is not: the rows seen, dismissed and snoozed, each by its id and instant.`) }

const markOf = (value: unknown): NeedMark => (isRecord(value) && boundedLine(value.id, ID_AT_MOST) && isTimestamp(value.at) ? { id: value.id, at: Date.parse(value.at) } : refuse())

const snoozeOf = (value: unknown): NeedSnooze =>
  isRecord(value) && boundedLine(value.id, ID_AT_MOST) && isString(value.title) && isTimestamp(value.until) && isTimestamp(value.at)
    ? { id: value.id, title: value.title, until: Date.parse(value.until), at: Date.parse(value.at) }
    : refuse()

const listOf = (value: unknown): unknown[] => (Array.isArray(value) ? value : [])

export const decodeNeedMemory = (value: unknown): NeedMemory => {
  if (value === undefined) return NO_NEED_MEMORY
  if (!isRecord(value)) return refuse()
  return { seen: listOf(value.seen).map(markOf), dismissed: listOf(value.dismissed).map(markOf), snoozed: listOf(value.snoozed).map(snoozeOf) }
}
