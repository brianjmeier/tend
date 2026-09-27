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
