// afk.ts — the AFK rail, which is the state: `off · on`. On opens a named or unnamed actual window from now; a scheduled AFK block may link to it but never supplies its actual end. Back closes the window. Both are undoable. Routing is not connected here. Imports lib/decode, log, time and undo; types from memory. No Tend import; nothing here reaches node.

import { boundedLine, isRecord, isTimestamp } from "./lib/decode"
import { oneLine } from "./lib/text"
import { isOccurrenceKey } from "./calendar/occurrence"
import { lineOf } from "./log"
import type { State } from "./memory"
import { writtenOf, type Instant, type PlanningClock } from "./time"
import { acted } from "./undo"

const STARTED_BY = ["press", "meeting, unrefused"] as const
export type StartedBy = (typeof STARTED_BY)[number]
/** `id` survives edits; `epoch` is fresh each time this window opens, even
 * after Undo. The clock time is presentation, never grant identity. */
export type AfkWindow = { id: string; epoch: string; from: Instant; to?: Instant; startedBy: StartedBy; name?: string; blockId?: string; occurrence?: string; calendarStale?: boolean }

const STORE = "day.json"
const OCCURRENCE_AT_MOST = 200
const NOT_OPEN: AfkWindow = { id: "", epoch: "", from: 0, to: 0, startedBy: "press" }

const isOpen = (window: AfkWindow): boolean => window.to === undefined

const openWindowOf = (windows: readonly AfkWindow[]): AfkWindow => windows.find(isOpen) ?? NOT_OPEN

export const isAfkOn = (windows: readonly AfkWindow[]): boolean => openWindowOf(windows) !== NOT_OPEN

/** The instant the open window started. */
export const doubledFrom = (windows: readonly AfkWindow[]): Instant => openWindowOf(windows).from

export const afkNameOf = (windows: readonly AfkWindow[]): string => openWindowOf(windows).name ?? ""
export const afkBlockOf = (windows: readonly AfkWindow[]): string => openWindowOf(windows).blockId ?? ""

/** The authority generation changes whenever an Undo/Redo reopens a window. */
export const doubledEpoch = (windows: readonly AfkWindow[]): string => openWindowOf(windows).epoch

const newWindow = (from: Instant, startedBy: StartedBy, newId: () => string): AfkWindow => {
  const id = newId()
  return { id, epoch: id, from, startedBy }
}

export const turnAfkOn = (state: State, clock: PlanningClock, at: Instant, newId: () => string, name = "", blockId = ""): State => {
  if (isAfkOn(state.afk)) throw new Error(`AFK is already on since ${clock.timeOf(doubledFrom(state.afk))}. Only Back ends it.`)
  if (blockId !== "" && !state.blocks.some((block) => block.id === blockId && block.purpose === "afk")) throw new Error(`There is no planned AFK block ${blockId} in the day.`)
  const titled = name.trim()
  if (titled !== "" && !boundedLine(titled, OCCURRENCE_AT_MOST)) throw new Error("An AFK name is one line of at most 200 characters.")
  const opened: AfkWindow = { ...newWindow(at, "press", newId), ...(titled === "" ? {} : { name: titled }), ...(blockId === "" ? {} : { blockId }) }
  const next = { ...state, afk: [...state.afk, opened], log: [...state.log, lineOf(at, "AFK on")] }
  return acted(state, next, { what: "turned AFK on", before: [], after: [], afk: { before: [], after: [opened] } }, at)
}

/** A meeting starts an actual AFK window; its calendar end never closes it. */
export const turnAfkOnFromMeeting = (state: State, clock: PlanningClock, at: Instant, occurrence: string, title: string, calendarStale: boolean, newId: () => string): State => {
  if (isAfkOn(state.afk)) throw new Error(`AFK is already on since ${clock.timeOf(doubledFrom(state.afk))}. Only Back ends it.`)
  if (!isOccurrenceKey(occurrence)) throw new Error("A meeting AFK window needs its occurrence key.")
  const name = oneLine(title).slice(0, OCCURRENCE_AT_MOST)
  const opened: AfkWindow = { ...newWindow(at, "meeting, unrefused", newId), occurrence, calendarStale, ...(name === "" ? {} : { name }) }
  const next = { ...state, afk: [...state.afk, opened], log: [...state.log, lineOf(at, `AFK on · ${name || "meeting"}`)] }
  return acted(state, next, { what: "turned AFK on for a meeting", before: [], after: [], afk: { before: [], after: [opened] } }, at)
}

export const back = (state: State, at: Instant): State => {
  if (!isAfkOn(state.afk)) throw new Error("AFK is off: there is nothing to come back from.")
  const opened = openWindowOf(state.afk)
  const closed: AfkWindow = { ...opened, to: at }
  const next = { ...state, afk: state.afk.map((window) => window === opened ? closed : window), log: [...state.log, lineOf(at, "back")] }
  return acted(state, next, { what: "came back", before: [], after: [], afk: { before: [opened], after: [closed] } }, at)
}

export const encodeWindow = (window: AfkWindow) => ({
  id: window.id,
  epoch: window.epoch,
  from: writtenOf(window.from),
  ...(window.to === undefined ? {} : { to: writtenOf(window.to) }),
  startedBy: window.startedBy,
  ...(window.name === undefined ? {} : { name: window.name }),
  ...(window.blockId === undefined ? {} : { blockId: window.blockId }),
  ...(window.occurrence === undefined ? {} : { occurrence: window.occurrence }),
  ...(window.calendarStale === undefined ? {} : { calendarStale: window.calendarStale }),
})

const isEndAbsentOrAfter = (value: Record<string, unknown>): boolean => value.to === undefined || (isTimestamp(value.to) && Date.parse(value.to) >= Date.parse(value.from as string))

const isWindow = (value: unknown): value is { id?: string; epoch?: string; from: string; to?: string; startedBy: StartedBy; name?: string; blockId?: string; occurrence?: string; calendarStale?: boolean } =>
  isRecord(value) &&
  (value.id === undefined) === (value.epoch === undefined) &&
  (value.id === undefined || typeof value.id === "string" && value.id.length > 0 && value.id.length <= 128) &&
  (value.epoch === undefined || typeof value.epoch === "string" && value.epoch.length > 0 && value.epoch.length <= 128) &&
  isTimestamp(value.from) &&
  isEndAbsentOrAfter(value) &&
  STARTED_BY.includes(value.startedBy as StartedBy) &&
  (value.name === undefined || boundedLine(value.name, OCCURRENCE_AT_MOST)) &&
  (value.blockId === undefined || boundedLine(value.blockId, OCCURRENCE_AT_MOST)) &&
  (value.occurrence === undefined || isOccurrenceKey(value.occurrence)) &&
  (value.calendarStale === undefined || typeof value.calendarStale === "boolean")

/** Older Day files had no window id. Their stable content fingerprint keeps
 * undo's before/after copies matched during the migration. */
const legacyWindowId = (window: { from: string; startedBy: StartedBy; name?: string; blockId?: string; occurrence?: string }): string => {
  const identity = JSON.stringify([window.from, window.startedBy, window.name ?? "", window.blockId ?? "", window.occurrence ?? ""])
  let hash = 2166136261
  for (const character of identity) hash = Math.imul(hash ^ character.charCodeAt(0), 16777619)
  return `legacy-${Date.parse(window.from).toString(36)}-${(hash >>> 0).toString(36)}`
}

export const decodeWindow = (value: unknown): AfkWindow => {
  if (!isWindow(value)) throw new Error(`An AFK window in ${STORE} is not one: it starts at a UTC instant, ends no earlier if it ended, and names what started it.`)
  const id = value.id ?? legacyWindowId(value)
  return {
    id,
    epoch: value.epoch ?? id,
    from: Date.parse(value.from),
    ...(value.to === undefined ? {} : { to: Date.parse(value.to) }),
    startedBy: value.startedBy,
    ...(value.name === undefined ? {} : { name: value.name }),
    ...(value.blockId === undefined ? {} : { blockId: value.blockId }),
    ...(value.occurrence === undefined ? {} : { occurrence: value.occurrence }),
    ...(value.calendarStale === undefined ? {} : { calendarStale: value.calendarStale }),
  }
}
