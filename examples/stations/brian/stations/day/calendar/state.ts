
import { boundedLine, exactKeys, isRecord, isTimestamp } from "../lib/decode"
import { writtenOf, type Instant } from "../time"
import { isCalendarDate, isOccurrenceKey, latestAllDayEvents, latestCalendarOccurrences, type CalendarAllDayEvent, type CalendarEventEvidence, type CalendarEventType, type CalendarOccurrence, type CalendarResponse } from "./occurrence"
import { EMPTY_PROMPT_STATE, stepMeetingPrompt, type MeetingPromptInput, type MeetingPromptState, type MeetingPromptStep, type PendingMeetingPrompt } from "./prompt"

export type CalendarMemory = {
  selectedCalendarIds: string[]
  occurrences: CalendarOccurrence[]
  allDay: CalendarAllDayEvent[]
  syncedAt: Instant | null
  prompt: MeetingPromptState
}

export const EMPTY_CALENDAR: CalendarMemory = { selectedCalendarIds: [], occurrences: [], allDay: [], syncedAt: null, prompt: EMPTY_PROMPT_STATE }

const STORE = "day.json"
const MAX_ID = 1_024
const MAX_TITLE = 1_000
const RESPONSES: readonly CalendarResponse[] = ["accepted", "declined", "tentative", "needsAction"]
const EVENT_TYPES: readonly CalendarEventType[] = ["default", "outOfOffice", "focusTime", "workingLocation", "birthday", "fromGmail", "unknown"]
const isId = (value: unknown): value is string => boundedLine(value, MAX_ID)
const isTitle = (value: unknown): value is string => typeof value === "string" && value.length <= MAX_TITLE
const isInstant = (at: Instant): boolean => Number.isSafeInteger(at)
const unique = (values: readonly string[]): boolean => new Set(values).size === values.length
const invalidOccurrence = (): never => { throw new Error(`A calendar occurrence in ${STORE} is not one: UID, original start, source, timed span and update must be UTC instants.`) }
const invalidPrompt = (): never => { throw new Error(`Day's calendar prompt in ${STORE} is not one: occurrence marks and countdown edges must be unique and UTC instants.`) }

const decodeEvidence = (value: unknown): CalendarEventEvidence => {
  if (!isRecord(value) || !exactKeys(value, [], ["eventType", "otherAttendees", "conferencePresent"]) || Object.keys(value).length === 0 ||
      (value.eventType !== undefined && !EVENT_TYPES.includes(value.eventType as CalendarEventType)) ||
      (value.otherAttendees !== undefined && typeof value.otherAttendees !== "boolean") ||
      (value.conferencePresent !== undefined && typeof value.conferencePresent !== "boolean")) return invalidOccurrence()
  return {
    ...(value.eventType === undefined ? {} : { eventType: value.eventType as CalendarEventType }),
    ...(value.otherAttendees === undefined ? {} : { otherAttendees: value.otherAttendees }),
    ...(value.conferencePresent === undefined ? {} : { conferencePresent: value.conferencePresent }),
  }
}

/** The calendar selection is user data; changing it does not consume starts. */
export const selectCalendars = (calendar: CalendarMemory, selectedCalendarIds: readonly string[]): CalendarMemory => {
  if (!selectedCalendarIds.every(isId)) throw new Error("Selected calendar ids must each be one line.")
  return { ...calendar, selectedCalendarIds: [...new Set(selectedCalendarIds)] }
}

export const receiveCalendarSnapshot = (calendar: CalendarMemory, occurrences: readonly CalendarOccurrence[], syncedAt: Instant, allDay: readonly CalendarAllDayEvent[] = []): CalendarMemory => {
  if (!isInstant(syncedAt)) throw new Error("A calendar sync needs a UTC instant.")
  if (calendar.syncedAt !== null && syncedAt < calendar.syncedAt) return calendar
  return { ...calendar, occurrences: latestCalendarOccurrences(occurrences), allDay: latestAllDayEvents(allDay), syncedAt }
}

export const stepCalendar = (
  calendar: CalendarMemory,
  input: Omit<MeetingPromptInput, "occurrences" | "selectedCalendarIds" | "syncedAt">,
): { calendar: CalendarMemory; prompt: MeetingPromptStep["prompt"]; requestAfkOn?: MeetingPromptStep["requestAfkOn"] } => {
  const stepped = stepMeetingPrompt(calendar.prompt, {
    ...input, occurrences: calendar.occurrences, selectedCalendarIds: calendar.selectedCalendarIds, syncedAt: calendar.syncedAt,
  })
  return { calendar: { ...calendar, prompt: stepped.state }, prompt: stepped.prompt, ...(stepped.requestAfkOn === undefined ? {} : { requestAfkOn: stepped.requestAfkOn }) }
}

const encodeOccurrence = (occurrence: CalendarOccurrence) => ({
  ...occurrence,
  originalStart: writtenOf(occurrence.originalStart), start: writtenOf(occurrence.start), end: writtenOf(occurrence.end), updatedAt: writtenOf(occurrence.updatedAt),
})

const decodeOccurrence = (value: unknown): CalendarOccurrence => {
  if (!isRecord(value) || !exactKeys(value, ["calendarId", "eventId", "uid", "originalStart", "start", "end", "title", "response", "organizer", "allDay", "cancelled", "updatedAt"], ["evidence"]) ||
    !isId(value.calendarId) || !isId(value.eventId) || !isId(value.uid) || !isTitle(value.title) ||
    !isTimestamp(value.originalStart) || !isTimestamp(value.start) || !isTimestamp(value.end) || !isTimestamp(value.updatedAt) ||
    Date.parse(value.end) <= Date.parse(value.start) || !RESPONSES.includes(value.response as CalendarResponse) ||
    typeof value.organizer !== "boolean" || typeof value.allDay !== "boolean" || typeof value.cancelled !== "boolean") return invalidOccurrence()
  return {
    calendarId: value.calendarId, eventId: value.eventId, uid: value.uid, originalStart: Date.parse(value.originalStart),
    start: Date.parse(value.start), end: Date.parse(value.end), title: value.title, response: value.response as CalendarResponse,
    organizer: value.organizer, allDay: value.allDay, cancelled: value.cancelled, updatedAt: Date.parse(value.updatedAt),
    ...(value.evidence === undefined ? {} : { evidence: decodeEvidence(value.evidence) }),
  }
}

const encodeAllDay = (event: CalendarAllDayEvent) => ({ ...event, updatedAt: writtenOf(event.updatedAt) })

const decodeAllDay = (value: unknown): CalendarAllDayEvent => {
  if (!isRecord(value) || !exactKeys(value, ["calendarId", "eventId", "uid", "originalStartDate", "startDate", "endDate", "title", "response", "organizer", "cancelled", "updatedAt"], ["evidence"]) ||
      !isId(value.calendarId) || !isId(value.eventId) || !isId(value.uid) || !isTitle(value.title) ||
      !isCalendarDate(value.originalStartDate) || !isCalendarDate(value.startDate) || !isCalendarDate(value.endDate) ||
      value.endDate <= value.startDate || !isTimestamp(value.updatedAt) || !RESPONSES.includes(value.response as CalendarResponse) ||
      typeof value.organizer !== "boolean" || typeof value.cancelled !== "boolean") throw new Error(`An all-day calendar event in ${STORE} is malformed.`)
  return {
    calendarId: value.calendarId, eventId: value.eventId, uid: value.uid, originalStartDate: value.originalStartDate,
    startDate: value.startDate, endDate: value.endDate, title: value.title, response: value.response as CalendarResponse,
    organizer: value.organizer, cancelled: value.cancelled, updatedAt: Date.parse(value.updatedAt),
    ...(value.evidence === undefined ? {} : { evidence: decodeEvidence(value.evidence) }),
  }
}

const encodePending = (pending: PendingMeetingPrompt) => ({
  key: pending.key, title: pending.title, meetingStart: writtenOf(pending.meetingStart), openedAt: writtenOf(pending.openedAt), mode: pending.mode,
  ...(pending.mode === "countdown" ? { expiresAt: writtenOf(pending.expiresAt) } : {}),
})

const decodePending = (value: unknown): PendingMeetingPrompt => {
  if (!isRecord(value) || !isOccurrenceKey(value.key) || !isTitle(value.title) || !isTimestamp(value.meetingStart) || !isTimestamp(value.openedAt) || Date.parse(value.openedAt) < Date.parse(value.meetingStart)) return invalidPrompt()
  const base = { key: value.key, title: value.title, meetingStart: Date.parse(value.meetingStart), openedAt: Date.parse(value.openedAt) }
  if (value.mode === "manual" && exactKeys(value, ["key", "title", "meetingStart", "openedAt", "mode"])) return { ...base, mode: "manual" }
  if (value.mode === "countdown" && exactKeys(value, ["key", "title", "meetingStart", "openedAt", "mode", "expiresAt"]) && isTimestamp(value.expiresAt) && Date.parse(value.expiresAt) > base.openedAt) return { ...base, mode: "countdown", expiresAt: Date.parse(value.expiresAt) }
  return invalidPrompt()
}

const encodePrompt = (prompt: MeetingPromptState) => ({
  consumed: [...prompt.consumed], refused: [...prompt.refused], ...(prompt.pending === undefined ? {} : { pending: encodePending(prompt.pending) }),
})

const decodePrompt = (value: unknown): MeetingPromptState => {
  if (!isRecord(value) || !exactKeys(value, ["consumed", "refused"], ["pending"]) ||
    !Array.isArray(value.consumed) || !value.consumed.every(isOccurrenceKey) || !unique(value.consumed) ||
    !Array.isArray(value.refused) || !value.refused.every(isOccurrenceKey) || !unique(value.refused)) return invalidPrompt()
  const pending = value.pending === undefined ? undefined : decodePending(value.pending)
  if (pending !== undefined && (!value.consumed.includes(pending.key) || value.refused.includes(pending.key))) return invalidPrompt()
  return { consumed: [...value.consumed], refused: [...value.refused], ...(pending === undefined ? {} : { pending }) }
}

export const encodeCalendar = (calendar: CalendarMemory) => ({
  selectedCalendarIds: [...calendar.selectedCalendarIds], occurrences: calendar.occurrences.map(encodeOccurrence), allDay: calendar.allDay.map(encodeAllDay),
  syncedAt: calendar.syncedAt === null ? null : writtenOf(calendar.syncedAt), prompt: encodePrompt(calendar.prompt),
})

export const decodeCalendar = (value: unknown): CalendarMemory => {
  if (value === undefined) return EMPTY_CALENDAR
  if (!isRecord(value) || !exactKeys(value, ["selectedCalendarIds", "occurrences", "syncedAt", "prompt"], ["allDay"]) ||
    !Array.isArray(value.selectedCalendarIds) || !value.selectedCalendarIds.every(isId) || !unique(value.selectedCalendarIds) ||
    !Array.isArray(value.occurrences) || (value.allDay !== undefined && !Array.isArray(value.allDay)) ||
    (value.syncedAt !== null && !isTimestamp(value.syncedAt))) throw new Error(`Day's calendar in ${STORE} is not one: selected ids, a complete snapshot, a UTC sync instant and prompt marks are required.`)
  const occurrences = value.occurrences.map(decodeOccurrence)
  const canonical = latestCalendarOccurrences(occurrences)
  if (canonical.length !== occurrences.length) throw new Error(`Day's calendar in ${STORE} holds two versions of one occurrence on one calendar.`)
  const allDay = (value.allDay ?? []).map(decodeAllDay)
  const canonicalAllDay = latestAllDayEvents(allDay)
  if (canonicalAllDay.length !== allDay.length) throw new Error(`Day's calendar in ${STORE} holds two versions of one all-day event on one calendar.`)
  return {
    selectedCalendarIds: [...value.selectedCalendarIds], occurrences: canonical, allDay: canonicalAllDay,
    syncedAt: value.syncedAt === null ? null : Date.parse(value.syncedAt), prompt: decodePrompt(value.prompt),
  }
}
