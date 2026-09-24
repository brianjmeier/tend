// afk.ts — the AFK rail, which is the state: `off · on`. On is an open window; flipping the rail on opens one started by the press and logs `doubled`; Back is the one way off, ending the window and logging `back`. Neither is an entry in the edit history. A window's shape is the whole of C6's; slice 1 only ever writes `press`. Routes nothing and tells no one. Imports lib/decode, log, time; types from memory. No Tend import; nothing here reaches node.

import { boundedLine, isRecord, isTimestamp } from "./lib/decode"
import { lineOf } from "./log"
import type { State } from "./memory"
import { writtenOf, type Instant, type PlanningClock } from "./time"

const STARTED_BY = ["press", "meeting, unrefused"] as const
export type StartedBy = (typeof STARTED_BY)[number]
/** One stretch of AFK: from the instant it turned on, to the instant Back ended it, what started it, and — once a meeting can — the occurrence and whether the calendar was stale. */
export type AfkWindow = { from: Instant; to?: Instant; startedBy: StartedBy; occurrence?: string; calendarStale?: boolean }

const STORE = "day.json"
const OCCURRENCE_AT_MOST = 200
const NOT_OPEN: AfkWindow = { from: 0, to: 0, startedBy: "press" }

const isOpen = (window: AfkWindow): boolean => window.to === undefined

const openWindowOf = (windows: readonly AfkWindow[]): AfkWindow => windows.find(isOpen) ?? NOT_OPEN

export const isAfkOn = (windows: readonly AfkWindow[]): boolean => openWindowOf(windows) !== NOT_OPEN

/** The instant the open window started. */
export const doubledFrom = (windows: readonly AfkWindow[]): Instant => openWindowOf(windows).from

export const turnAfkOn = (state: State, clock: PlanningClock, at: Instant): State => {
  if (isAfkOn(state.afk)) throw new Error(`AFK is already on: doubled from ${clock.timeOf(doubledFrom(state.afk))}. Only Back ends it.`)
  return { ...state, afk: [...state.afk, { from: at, startedBy: "press" }], log: [...state.log, lineOf(at, "doubled")] }
}

export const back = (state: State, at: Instant): State => {
  if (!isAfkOn(state.afk)) throw new Error("AFK is off: there is nothing to come back from.")
  return { ...state, afk: state.afk.map((window) => (isOpen(window) ? { ...window, to: at } : window)), log: [...state.log, lineOf(at, "back")] }
}

export const encodeWindow = (window: AfkWindow) => ({
  from: writtenOf(window.from),
  ...(window.to === undefined ? {} : { to: writtenOf(window.to) }),
  startedBy: window.startedBy,
  ...(window.occurrence === undefined ? {} : { occurrence: window.occurrence }),
  ...(window.calendarStale === undefined ? {} : { calendarStale: window.calendarStale }),
})

const isEndAbsentOrAfter = (value: Record<string, unknown>): boolean => value.to === undefined || (isTimestamp(value.to) && Date.parse(value.to) >= Date.parse(value.from as string))

const isWindow = (value: unknown): value is { from: string; to?: string; startedBy: StartedBy; occurrence?: string; calendarStale?: boolean } =>
  isRecord(value) &&
  isTimestamp(value.from) &&
  isEndAbsentOrAfter(value) &&
  STARTED_BY.includes(value.startedBy as StartedBy) &&
  (value.occurrence === undefined || boundedLine(value.occurrence, OCCURRENCE_AT_MOST)) &&
  (value.calendarStale === undefined || typeof value.calendarStale === "boolean")

export const decodeWindow = (value: unknown): AfkWindow => {
  if (!isWindow(value)) throw new Error(`An AFK window in ${STORE} is not one: it starts at a UTC instant, ends no earlier if it ended, and names what started it.`)
  return {
    from: Date.parse(value.from),
    ...(value.to === undefined ? {} : { to: Date.parse(value.to) }),
    startedBy: value.startedBy,
    ...(value.occurrence === undefined ? {} : { occurrence: value.occurrence }),
    ...(value.calendarStale === undefined ? {} : { calendarStale: value.calendarStale }),
  }
}
