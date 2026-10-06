
import type { Instant } from "../time"
import { isCalendarDate, latestAllDayEvents, latestCalendarOccurrences, type CalendarAllDayEvent, type CalendarEventEvidence, type CalendarEventType, type CalendarOccurrence, type CalendarResponse } from "./occurrence"

export type GoogleCalendarCheckpoint = { byCalendar: Record<string, { syncToken: string; occurrences: CalendarOccurrence[] }> }
export const EMPTY_GOOGLE_CHECKPOINT: GoogleCalendarCheckpoint = { byCalendar: {} }
export type GoogleListRequest = { calendarId: string; syncToken?: string; pageToken?: string; timeMin?: string; timeMax?: string }
export type GoogleListPage = (request: GoogleListRequest) => Promise<unknown>
export type GoogleMeetingPull = { occurrences: CalendarOccurrence[]; syncedAt: Instant; checkpoint: GoogleCalendarCheckpoint }
export type GoogleWindowPull = { occurrences: CalendarOccurrence[]; allDay: CalendarAllDayEvent[]; syncedAt: Instant }

const MAX_PAGES = 1_000
const MAX_WINDOW_MS = 48 * 60 * 60 * 1_000
const MAX_ID = 1_024
const MAX_TITLE = 1_000
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value)
const isId = (value: unknown): value is string => typeof value === "string" && value.length > 0 && value.length <= MAX_ID && value === value.trim() && !/[\u0000-\u001f\u007f]/.test(value)
const isToken = (value: unknown): value is string => typeof value === "string" && value.length > 0
const isInstant = (at: number): boolean => Number.isSafeInteger(at)
const refuse = (reason: string): never => { throw new Error(reason) }

export class GoogleSyncExpired extends Error {
  constructor() { super("Google Calendar's sync token expired; a full sync is required.") }
}

export const assertGoogleListRequest = (request: GoogleListRequest): void => {
  if (request.syncToken !== undefined && (request.timeMin !== undefined || request.timeMax !== undefined)) refuse("Google Calendar cannot use a sync token with a Day window.")
  if ((request.timeMin === undefined) !== (request.timeMax === undefined)) refuse("A Google Calendar Day window needs both time edges.")
  if (request.timeMin !== undefined && request.timeMax !== undefined && !(timeOf(request.timeMax) > timeOf(request.timeMin))) refuse("A Google Calendar Day window must end after it starts.")
}

type GoogleFetch = (input: URL, init?: RequestInit & { connection?: string | number }) => Promise<Response>
type GoogleEventsPageOptions = { fetch: GoogleFetch } & (
  | { accessToken: () => Promise<string>; connection?: never }
  | { connection: string | number; accessToken?: never }
)

export const createGoogleEventsPage = (options: GoogleEventsPageOptions): GoogleListPage => async (request) => {
  if (!isId(request.calendarId)) return refuse("A Google calendar needs an id.")
  assertGoogleListRequest(request)
  const token = options.accessToken === undefined ? undefined : await options.accessToken()
  if (token !== undefined && !isToken(token)) return refuse("Google Calendar has no access token.")
  const url = new URL(`https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(request.calendarId)}/events`)
  url.searchParams.set("maxResults", "2500")
  url.searchParams.set("singleEvents", "true")
  url.searchParams.set("showDeleted", "true")
  if (request.syncToken !== undefined) url.searchParams.set("syncToken", request.syncToken)
  if (request.timeMin !== undefined) url.searchParams.set("timeMin", request.timeMin)
  if (request.timeMax !== undefined) url.searchParams.set("timeMax", request.timeMax)
  if (request.pageToken !== undefined) url.searchParams.set("pageToken", request.pageToken)
  let response: Response
  const headers = new Headers({ Accept: "application/json" })
  if (token !== undefined) headers.set("Authorization", `Bearer ${token}`)
  try { response = await options.fetch(url, { headers, ...(options.connection === undefined ? {} : { connection: options.connection }) }) }
  catch { return refuse("Google Calendar events.list could not connect.") }
  if (response.status === 410) throw new GoogleSyncExpired()
  if (!response.ok) return refuse(`Google Calendar events.list failed (HTTP ${response.status}).`)
  try { return await response.json() as unknown } catch { return refuse("Google Calendar events.list returned invalid JSON.") }
}

const timeOf = (value: unknown): Instant => {
  if (typeof value !== "string" || !/(?:Z|[+-]\d{2}:\d{2})$/.test(value)) return refuse("A Google Calendar event time needs an offset.")
  const at = Date.parse(value)
  if (!isInstant(at)) return refuse("A Google Calendar event time is invalid.")
  return at
}

const dateTimeOf = (value: unknown): Instant => {
  if (!isRecord(value)) return refuse("A Google Calendar event needs a timed start and end.")
  return timeOf(value.dateTime)
}

const responseOf = (value: unknown): CalendarResponse => {
  if (!Array.isArray(value)) return "needsAction"
  const self = value.find((entry) => isRecord(entry) && entry.self === true)
  if (!isRecord(self)) return "needsAction"
  const response = self.responseStatus
  return response === "accepted" || response === "declined" || response === "tentative" || response === "needsAction" ? response : "needsAction"
}

const EVENT_TYPES: readonly CalendarEventType[] = ["default", "outOfOffice", "focusTime", "workingLocation", "birthday", "fromGmail"]

const isOtherAttendee = (value: unknown): boolean => {
  if (!isRecord(value) || value.self === true || value.resource === true || value.responseStatus === "declined") return false
  const email = value.email
  return typeof email === "string" && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())
}

const isUsableConferenceUri = (value: unknown): boolean => {
  if (typeof value !== "string" || value.trim() === "") return false
  try {
    const protocol = new URL(value.trim()).protocol
    return protocol === "http:" || protocol === "https:" || protocol === "tel:" || protocol === "sip:"
  } catch {
    return false
  }
}

const hasConferenceEndpoint = (raw: Record<string, unknown>): boolean => {
  if (isUsableConferenceUri(raw.hangoutLink)) return true
  return isRecord(raw.conferenceData) && Array.isArray(raw.conferenceData.entryPoints) &&
    raw.conferenceData.entryPoints.some((entry) => isRecord(entry) && isUsableConferenceUri(entry.uri))
}

/** Keep only normalized facts that support a conservative classification. */
const evidenceOf = (raw: Record<string, unknown>): CalendarEventEvidence | undefined => {
  const evidence: CalendarEventEvidence = {
    ...(typeof raw.eventType !== "string" ? {} : { eventType: EVENT_TYPES.includes(raw.eventType as CalendarEventType) ? raw.eventType as CalendarEventType : "unknown" }),
    ...(!Array.isArray(raw.attendees) ? {} : { otherAttendees: raw.attendees.some(isOtherAttendee) }),
    ...(raw.conferenceData === undefined && raw.hangoutLink === undefined ? {} : { conferencePresent: hasConferenceEndpoint(raw) }),
  }
  return Object.keys(evidence).length === 0 ? undefined : evidence
}

/** Google dates have no time zone or hour. Keep them separate from meetings. */
const allDayOf = (calendarId: string, raw: unknown): CalendarAllDayEvent | null => {
  if (!isRecord(raw) || raw.status === "cancelled" || !isRecord(raw.start) || !isRecord(raw.end) ||
      (raw.start.date === undefined && raw.end.date === undefined)) return null
  if (raw.status !== undefined && raw.status !== "confirmed" && raw.status !== "tentative") {
    return refuse("A Google Calendar all-day event has an unknown status.")
  }
  if (!isId(raw.id) || !isId(raw.iCalUID) || !isCalendarDate(raw.start.date) || !isCalendarDate(raw.end.date) || raw.end.date <= raw.start.date) {
    return refuse("A Google Calendar all-day event has invalid dates or identity.")
  }
  const original = raw.originalStartTime === undefined ? raw.start.date : isRecord(raw.originalStartTime) ? raw.originalStartTime.date : undefined
  if (!isCalendarDate(original)) return refuse("A Google Calendar all-day recurrence has no original date.")
  const evidence = evidenceOf(raw)
  return {
    calendarId, eventId: raw.id, uid: raw.iCalUID, originalStartDate: original,
    startDate: raw.start.date, endDate: raw.end.date,
    title: typeof raw.summary === "string" ? raw.summary.slice(0, MAX_TITLE) : "",
    response: responseOf(raw.attendees), organizer: isRecord(raw.organizer) && raw.organizer.self === true,
    cancelled: false, updatedAt: timeOf(raw.updated),
    ...(evidence === undefined ? {} : { evidence }),
  }
}

const eventOf = (calendarId: string, raw: unknown, prior: CalendarOccurrence | undefined, now: Instant): { id: string; occurrence: CalendarOccurrence | null } => {
  if (!isRecord(raw) || !isId(raw.id)) return refuse("A Google Calendar event has no usable id.")
  const id = raw.id
  if (raw.status === "cancelled") {
    if (prior === undefined) return { id, occurrence: null }
    const updatedAt = typeof raw.updated === "string" ? timeOf(raw.updated) : now
    return { id, occurrence: { ...prior, cancelled: true, updatedAt } }
  }
  if (raw.status !== undefined && raw.status !== "confirmed" && raw.status !== "tentative") return refuse("A Google Calendar event has an unknown status.")
  if (isRecord(raw.start) && isRecord(raw.end) && typeof raw.start.date === "string" && typeof raw.end.date === "string") return { id, occurrence: null }
  if (!isId(raw.iCalUID)) return refuse("A Google Calendar event has no iCal UID.")
  const start = dateTimeOf(raw.start)
  const end = dateTimeOf(raw.end)
  if (end <= start) return refuse("A Google Calendar event ends before it starts.")
  const originalStart = raw.originalStartTime === undefined ? prior?.originalStart ?? start : dateTimeOf(raw.originalStartTime)
  const updatedAt = timeOf(raw.updated)
  const title = typeof raw.summary === "string" ? raw.summary.slice(0, MAX_TITLE) : ""
  const evidence = evidenceOf(raw)
  return {
    id,
    occurrence: {
      calendarId, eventId: id, uid: raw.iCalUID, originalStart, start, end, title,
      response: responseOf(raw.attendees), organizer: isRecord(raw.organizer) && raw.organizer.self === true,
      allDay: false, cancelled: false, updatedAt,
      ...(evidence === undefined ? {} : { evidence }),
    },
  }
}

type EventPage = { items: unknown[]; nextPageToken?: string; nextSyncToken?: string }
const pageOf = (value: unknown): EventPage => {
  if (!isRecord(value) || !Array.isArray(value.items) || (value.nextPageToken !== undefined && !isToken(value.nextPageToken)) || (value.nextSyncToken !== undefined && !isToken(value.nextSyncToken))) return refuse("Google Calendar events.list returned an invalid page.")
  return { items: value.items, ...(value.nextPageToken === undefined ? {} : { nextPageToken: value.nextPageToken as string }), ...(value.nextSyncToken === undefined ? {} : { nextSyncToken: value.nextSyncToken as string }) }
}

const oneCalendar = async (
  calendarId: string,
  prior: GoogleCalendarCheckpoint["byCalendar"][string] | undefined,
  listPage: GoogleListPage,
  now: Instant,
): Promise<GoogleCalendarCheckpoint["byCalendar"][string]> => {
  const run = async (syncToken: string | undefined): Promise<GoogleCalendarCheckpoint["byCalendar"][string]> => {
    const events = new Map<string, CalendarOccurrence>((syncToken === undefined ? [] : prior?.occurrences ?? []).map((each) => [each.eventId, each]))
    const seenPages = new Set<string>()
    let pageToken: string | undefined
    for (let pageNumber = 0; pageNumber < MAX_PAGES; pageNumber += 1) {
      let raw: unknown
      try { raw = await listPage({ calendarId, ...(syncToken === undefined ? {} : { syncToken }), ...(pageToken === undefined ? {} : { pageToken }) }) }
      catch (error) {
        if (error instanceof GoogleSyncExpired && syncToken !== undefined) return run(undefined)
        throw error
      }
      const page = pageOf(raw)
      for (const item of page.items) {
        const id = isRecord(item) && isId(item.id) ? item.id : undefined
        const normalized = eventOf(calendarId, item, id === undefined ? undefined : events.get(id), now)
        if (normalized.occurrence === null) events.delete(normalized.id)
        else events.set(normalized.id, normalized.occurrence)
      }
      if (page.nextPageToken === undefined) {
        if (page.nextSyncToken === undefined) return refuse("Google Calendar events.list ended without a sync token.")
        return { syncToken: page.nextSyncToken, occurrences: latestCalendarOccurrences([...events.values()]) }
      }
      if (seenPages.has(page.nextPageToken)) return refuse("Google Calendar events.list repeated page token.")
      seenPages.add(page.nextPageToken)
      pageToken = page.nextPageToken
    }
    return refuse(`Google Calendar events.list passed ${MAX_PAGES} pages.`)
  }
  return run(prior?.syncToken)
}

export const pullGoogleMeetings = async (input: {
  calendarIds: readonly string[]
  checkpoint: GoogleCalendarCheckpoint
  listPage: GoogleListPage
  now: () => Instant
}): Promise<GoogleMeetingPull> => {
  const byCalendar = { ...input.checkpoint.byCalendar }
  const selected = [...new Set(input.calendarIds)]
  for (const calendarId of selected) {
    if (!isId(calendarId)) return refuse("A Google calendar needs an id.")
    byCalendar[calendarId] = await oneCalendar(calendarId, byCalendar[calendarId], input.listPage, input.now())
  }
  const syncedAt = input.now()
  if (!isInstant(syncedAt)) return refuse("A Google Calendar pull needs a UTC instant.")
  const occurrences = latestCalendarOccurrences(selected.flatMap((calendarId) => byCalendar[calendarId]?.occurrences ?? []))
  return { occurrences, syncedAt, checkpoint: { byCalendar } }
}

export const pullGoogleMeetingsWindow = async (input: {
  calendarIds: readonly string[]
  window: { from: Instant; to: Instant }
  priorOccurrences?: readonly CalendarOccurrence[]
  listPage: GoogleListPage
  now: () => Instant
}): Promise<GoogleWindowPull> => {
  const { from, to } = input.window
  if (!isInstant(from) || !isInstant(to) || to <= from || to - from > MAX_WINDOW_MS) return refuse("A Google Calendar Day window must last more than zero and at most 48 hours.")
  const timeMin = new Date(from).toISOString()
  const timeMax = new Date(to).toISOString()
  const pullAt = input.now()
  if (!isInstant(pullAt)) return refuse("A Google Calendar pull needs a UTC instant.")
  const selected = [...new Set(input.calendarIds)]
  const complete: CalendarOccurrence[] = []
  const allDay: CalendarAllDayEvent[] = []
  for (const calendarId of selected) {
    if (!isId(calendarId)) return refuse("A Google calendar needs an id.")
    const prior = new Map((input.priorOccurrences ?? []).filter((each) => each.calendarId === calendarId).map((each) => [each.eventId, each]))
    const events = new Map<string, CalendarOccurrence>()
    const allDayEvents = new Map<string, CalendarAllDayEvent>()
    const seenPages = new Set<string>()
    let pageToken: string | undefined
    let finished = false
    for (let pageNumber = 0; pageNumber < MAX_PAGES; pageNumber += 1) {
      const request: GoogleListRequest = { calendarId, timeMin, timeMax, ...(pageToken === undefined ? {} : { pageToken }) }
      const page = pageOf(await input.listPage(request))
      for (const item of page.items) {
        const id = isRecord(item) && isId(item.id) ? item.id : undefined
        const dateEvent = allDayOf(calendarId, item)
        if (dateEvent !== null) {
          allDayEvents.set(dateEvent.eventId, dateEvent)
          continue
        }
        if (id !== undefined) allDayEvents.delete(id)
        const normalized = eventOf(calendarId, item, id === undefined ? undefined : prior.get(id), pullAt)
        if (normalized.occurrence === null) events.delete(normalized.id)
        else events.set(normalized.id, normalized.occurrence)
      }
      if (page.nextPageToken === undefined) { finished = true; break }
      if (seenPages.has(page.nextPageToken)) return refuse("Google Calendar events.list repeated page token.")
      seenPages.add(page.nextPageToken)
      pageToken = page.nextPageToken
    }
    if (!finished) return refuse(`Google Calendar events.list passed ${MAX_PAGES} pages.`)
    complete.push(...[...events.values()].filter((each) => each.end > from && each.start < to))
    allDay.push(...allDayEvents.values())
  }
  const syncedAt = input.now()
  if (!isInstant(syncedAt)) return refuse("A Google Calendar pull needs a UTC instant.")
  return { occurrences: latestCalendarOccurrences(complete), allDay: latestAllDayEvents(allDay), syncedAt }
}
