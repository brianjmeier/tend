// Calendar facts are normalized on ingress. All starts and ends, including a
// recurrence's original start, are instants; display time belongs to the view.

import type { Instant } from "../time"

export type OccurrenceIdentity = { uid: string; originalStart: Instant }
export type CalendarResponse = "accepted" | "declined" | "tentative" | "needsAction"
export type CalendarOccurrence = OccurrenceIdentity & {
  calendarId: string
  eventId: string
  title: string
  start: Instant
  end: Instant
  response: CalendarResponse
  organizer: boolean
  allDay: boolean
  cancelled: boolean
  /** The provider's update instant, used to arbitrate copies in one calendar. */
  updatedAt: Instant
}

/** Calendar-local dates stay dates: an all-day event has no clock instant to
 * place on Day's timed rail. `endDate` is exclusive. */
export type CalendarAllDayEvent = {
  calendarId: string
  eventId: string
  uid: string
  originalStartDate: string
  startDate: string
  endDate: string
  title: string
  response: CalendarResponse
  organizer: boolean
  cancelled: boolean
  updatedAt: Instant
}

export const isCalendarDate = (value: unknown): value is string => {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const at = Date.parse(`${value}T00:00:00Z`)
  return Number.isSafeInteger(at) && new Date(at).toISOString().slice(0, 10) === value
}

/** A collision-free durable key, independent of the provider event id and moved start. */
export const occurrenceKeyOf = ({ uid, originalStart }: OccurrenceIdentity): string => JSON.stringify([uid, originalStart])

/** Reject malformed persisted marks; a provider event id is never the key. */
export const isOccurrenceKey = (value: unknown): value is string => {
  if (typeof value !== "string") return false
  try {
    const parts: unknown = JSON.parse(value)
    return Array.isArray(parts) && parts.length === 2 && typeof parts[0] === "string" && parts[0] !== "" && typeof parts[1] === "number" && Number.isSafeInteger(parts[1]) && occurrenceKeyOf({ uid: parts[0], originalStart: parts[1] }) === value
  } catch {
    return false
  }
}

const isTimed = (occurrence: CalendarOccurrence): boolean =>
  occurrence.uid !== "" && Number.isFinite(occurrence.originalStart) && Number.isFinite(occurrence.start) && Number.isFinite(occurrence.end) && Number.isFinite(occurrence.updatedAt) && occurrence.end > occurrence.start && !occurrence.allDay

const lex = (left: string, right: string): number => left < right ? -1 : left > right ? 1 : 0

const allDayKey = (event: CalendarAllDayEvent): string => JSON.stringify([event.uid, event.originalStartDate])

/** A provider's complete window keeps the latest copy of each all-day event. */
export const latestAllDayEvents = (events: readonly CalendarAllDayEvent[]): CalendarAllDayEvent[] => {
  const current = new Map<string, CalendarAllDayEvent>()
  for (const event of events) {
    if (!isCalendarDate(event.startDate) || !isCalendarDate(event.endDate) ||
        !isCalendarDate(event.originalStartDate) || event.endDate <= event.startDate) continue
    const key = JSON.stringify([event.calendarId, allDayKey(event)])
    const prior = current.get(key)
    if (prior === undefined || event.updatedAt > prior.updatedAt ||
        (event.updatedAt === prior.updatedAt && event.eventId > prior.eventId)) current.set(key, event)
  }
  return [...current.values()].sort((a, b) => lex(a.calendarId, b.calendarId) || lex(allDayKey(a), allDayKey(b)))
}

/** One visible copy per invitation; an all-day date never becomes an AFK cue. */
export const allDayEventsOn = (events: readonly CalendarAllDayEvent[], selectedIds: readonly string[], day: string): CalendarAllDayEvent[] => {
  const selected = new Set(selectedIds)
  const visible = new Map<string, CalendarAllDayEvent>()
  for (const event of latestAllDayEvents(events)) {
    if (!selected.has(event.calendarId) || event.cancelled || event.response === "declined" ||
        (event.response !== "accepted" && !event.organizer) || event.startDate > day || event.endDate <= day) continue
    const key = allDayKey(event)
    const prior = visible.get(key)
    if (prior === undefined || event.updatedAt > prior.updatedAt ||
        (event.updatedAt === prior.updatedAt && event.calendarId < prior.calendarId)) visible.set(key, event)
  }
  return [...visible.values()].sort((a, b) => lex(a.title, b.title) || lex(allDayKey(a), allDayKey(b)))
}

/** Provider copies with equal update instants still settle in stable order. */
const copyOrder = (left: CalendarOccurrence, right: CalendarOccurrence): number => {
  if (left.updatedAt !== right.updatedAt) return left.updatedAt - right.updatedAt
  const rank = (each: CalendarOccurrence): string => JSON.stringify([each.cancelled, each.eventId, each.start, each.end, each.title, each.response, each.organizer])
  return lex(rank(left), rank(right))
}

/** A complete sync keeps one current version per calendar and occurrence. */
export const latestCalendarOccurrences = (occurrences: readonly CalendarOccurrence[]): CalendarOccurrence[] => {
  const current = new Map<string, CalendarOccurrence>()
  for (const occurrence of occurrences) {
    if (!isTimed(occurrence)) continue
    const key = JSON.stringify([occurrence.calendarId, occurrenceKeyOf(occurrence)])
    const previous = current.get(key)
    if (previous === undefined || copyOrder(previous, occurrence) < 0) current.set(key, occurrence)
  }
  return [...current.values()].sort((left, right) => lex(left.calendarId, right.calendarId) || lex(occurrenceKeyOf(left), occurrenceKeyOf(right)))
}

/**
 * Resolve newer versions within each selected calendar first, so a tombstone
 * suppresses its old copy without suppressing an accepted copy on another
 * calendar. Then choose one eligible copy for each UID/original-start pair.
 */
export const eligibleMeetings = (
  occurrences: readonly CalendarOccurrence[],
  selectedCalendarIds: readonly string[],
  skippedKeys: readonly string[],
): CalendarOccurrence[] => {
  const selected = new Set(selectedCalendarIds)
  const skipped = new Set(skippedKeys)
  const onePerOccurrence = new Map<string, CalendarOccurrence>()
  for (const occurrence of latestCalendarOccurrences(occurrences)) {
    if (!selected.has(occurrence.calendarId)) continue
    const key = occurrenceKeyOf(occurrence)
    if (skipped.has(key) || occurrence.cancelled || occurrence.response === "declined" || (occurrence.response !== "accepted" && !occurrence.organizer)) continue
    const previous = onePerOccurrence.get(key)
    const order = previous === undefined ? 1 : copyOrder(previous, occurrence)
    if (previous === undefined || order < 0 || (order === 0 && occurrence.calendarId < previous.calendarId)) onePerOccurrence.set(key, occurrence)
  }
  return [...onePerOccurrence.values()].sort((left, right) =>
    left.start - right.start || lex(occurrenceKeyOf(left), occurrenceKeyOf(right)) || lex(left.calendarId, right.calendarId))
}

export type CalendarFreshness = { syncedAt: Instant | null; ageMinutes: number | null; stale: boolean }

/** Stale only past thirty minutes; an unknown sync is stale but remains visible. */
export const calendarFreshness = (syncedAt: Instant | null, now: Instant): CalendarFreshness => {
  if (syncedAt === null || !Number.isFinite(syncedAt)) return { syncedAt: null, ageMinutes: null, stale: true }
  const age = Math.max(0, now - syncedAt)
  return { syncedAt, ageMinutes: Math.floor(age / 60_000), stale: age > 30 * 60_000 }
}
