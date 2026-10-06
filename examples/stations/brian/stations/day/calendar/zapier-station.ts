import type { GoogleListPage } from "./google-provider"
import { createGoogleEventsPage, pullGoogleMeetingsWindow } from "./google-provider"
import type { CalendarChoice, DayCalendar } from "./port"

const APP = "google-calendar"
const PAGE_LIMIT = 1_000
const ID_LIMIT = 1_024
const LABEL_LIMIT = 200
const validText = (value: unknown, limit: number): value is string =>
  typeof value === "string" && value.length > 0 && value.length <= limit && value === value.trim() && !/[\u0000-\u001f\u007f]/.test(value)

type Connection = { id: string; title?: string | null }
type ZapierPage<T> = { data: T[]; nextCursor?: string }

/** The SDK's small structural surface keeps provider behavior testable without running Zapier calls. */
export type ZapierCalendarClient = {
  getConnectionStartUrl: (input: { app: string }) => Promise<{ data: { url: string; startedAt: number; expiresAt: number } }>
  waitForNewConnection: (input: { app: string; startedAt: number; timeoutMs?: number; pollIntervalMs?: number }) => Promise<{ data: { id: string; app: string; title?: string | null } | null }>
  listConnections: (input: { app: string; owner: "me"; status: "active"; pageSize: number; maxItems: number; cursor?: string }) => Promise<ZapierPage<Connection>>
  fetch: (input: string | URL, init?: RequestInit & { connection?: string | number }) => Promise<Response>
  close?: () => void | Promise<void>
}

type CalendarId = { connectionId: string; calendarId: string }
const calendarChoiceId = ({ connectionId, calendarId }: CalendarId): string => {
  const id = `zapier-calendar:${encodeURIComponent(connectionId)}:${encodeURIComponent(calendarId)}`
  if (id.length > ID_LIMIT) throw new Error("The selected Zapier calendar id is too long for Day to store.")
  return id
}
const parseCalendarChoiceId = (value: string): CalendarId => {
  const match = /^zapier-calendar:([^:]+):([^:]+)$/.exec(value)
  if (match === null) throw new Error("This calendar selection belongs to another provider. Remove the unavailable calendar row and choose it again.")
  let connectionId: string
  let calendarId: string
  try { connectionId = decodeURIComponent(match[1]!); calendarId = decodeURIComponent(match[2]!) }
  catch { throw new Error("This calendar selection belongs to another provider. Remove the unavailable calendar row and choose it again.") }
  if (!validText(connectionId, ID_LIMIT) || !validText(calendarId, ID_LIMIT)) throw new Error("This calendar selection belongs to another provider. Remove the unavailable calendar row and choose it again.")
  return { connectionId, calendarId }
}

const connectionsOf = async (client: ZapierCalendarClient, signal: AbortSignal): Promise<Connection[]> => {
  const connections: Connection[] = []
  const seen = new Set<string>()
  let cursor: string | undefined
  for (let page = 0; page < PAGE_LIMIT; page += 1) {
    if (signal.aborted) throw new Error("Zapier calendar request was cancelled.")
    const response = await client.listConnections({ app: APP, owner: "me", status: "active", pageSize: 100, maxItems: PAGE_LIMIT, ...(cursor === undefined ? {} : { cursor }) })
    if (!Array.isArray(response.data) || (response.nextCursor !== undefined && !validText(response.nextCursor, ID_LIMIT))) throw new Error("Zapier returned an invalid Google Calendar connection list.")
    for (const row of response.data) {
      if (!validText(row.id, ID_LIMIT)) throw new Error("Zapier returned an invalid Google Calendar connection.")
      // Zapier's server-side app filter is canonical. `app_key` may be an
      // implementation key (not the human-readable slug), so do not compare it.
      connections.push(row)
    }
    cursor = response.nextCursor
    if (cursor === undefined) return connections
    if (seen.has(cursor)) throw new Error("Zapier repeated a Google Calendar connection page.")
    seen.add(cursor)
  }
  throw new Error(`Zapier returned more than ${PAGE_LIMIT} Google Calendar connection pages.`)
}

const listGoogleCalendars = async (client: ZapierCalendarClient, signal: AbortSignal): Promise<CalendarChoice[]> => {
  const connections = await connectionsOf(client, signal)
  if (connections.length === 0) throw new Error("Connect a Google Calendar account with Zapier first.")
  const choices: CalendarChoice[] = []
  for (const connection of connections) {
    const seenPages = new Set<string>()
    let pageToken: string | undefined
    for (let page = 0; page < PAGE_LIMIT; page += 1) {
      if (signal.aborted) throw new Error("Zapier calendar request was cancelled.")
      const url = new URL("https://www.googleapis.com/calendar/v3/users/me/calendarList")
      url.searchParams.set("maxResults", "250")
      url.searchParams.set("minAccessRole", "reader")
      if (pageToken !== undefined) url.searchParams.set("pageToken", pageToken)
      let response: Response
      try { response = await client.fetch(url, { headers: { Accept: "application/json" }, connection: connection.id, signal }) }
      catch { throw new Error("Zapier could not list Google Calendars.") }
      if (!response.ok) throw new Error(`Zapier could not list Google Calendars (HTTP ${response.status}).`)
      let raw: unknown
      try { raw = await response.json() } catch { throw new Error("Google Calendar returned invalid JSON.") }
      if (typeof raw !== "object" || raw === null || Array.isArray(raw) || !Array.isArray((raw as { items?: unknown }).items)) throw new Error("Google Calendar returned an invalid calendar list.")
      const result = raw as { items: unknown[]; nextPageToken?: unknown }
      for (const item of result.items) {
        if (typeof item !== "object" || item === null || Array.isArray(item)) throw new Error("Google Calendar returned an invalid calendar.")
        const row = item as { id?: unknown; summary?: unknown; summaryOverride?: unknown }
        if (!validText(row.id, ID_LIMIT)) throw new Error("Google Calendar returned a calendar without an id.")
        const name = validText(row.summaryOverride, LABEL_LIMIT) ? row.summaryOverride : validText(row.summary, LABEL_LIMIT) ? row.summary : row.id
        const account = validText(connection.title, LABEL_LIMIT) ? `${connection.title} · ` : ""
        choices.push({ id: calendarChoiceId({ connectionId: connection.id, calendarId: row.id }), label: `${account}${name}` })
      }
      if (result.nextPageToken === undefined) break
      if (!validText(result.nextPageToken, ID_LIMIT)) throw new Error("Google Calendar returned an invalid calendar page token.")
      if (seenPages.has(result.nextPageToken)) throw new Error("Google Calendar repeated a page.")
      seenPages.add(result.nextPageToken)
      pageToken = result.nextPageToken
      if (page === PAGE_LIMIT - 1) throw new Error(`Google Calendar returned more than ${PAGE_LIMIT} pages.`)
    }
  }
  return choices
}

const createConnectionEventsPage = (client: ZapierCalendarClient, connectionId: string, signal: AbortSignal): GoogleListPage => {
  const page = createGoogleEventsPage({
    connection: connectionId,
    fetch: (url, init) => client.fetch(url, { ...init, connection: connectionId, signal }),
  })
  return page
}

/**
 * Read-only Google Calendar connector. Consent is a Zapier-hosted flow; only
 * its short-lived URL is returned to the view. Attempt timestamps stay in
 * this activation's memory and are never drawn or persisted.
 */
export const createZapierDayCalendar = (input: {
  client?: ZapierCalendarClient
  createClient?: (signal: AbortSignal) => ZapierCalendarClient | Promise<ZapierCalendarClient>
  now: () => number
  newId: () => string
  manage: <T>(run: (signal: AbortSignal) => Promise<T>) => Promise<T>
}): DayCalendar => {
  const attempts = new Map<string, { startedAt: number; expiresAt: number }>()
  const withClient = <T>(run: (client: ZapierCalendarClient, signal: AbortSignal) => Promise<T>): Promise<T> => input.manage(async (signal) => {
    const client = input.client ?? await input.createClient?.(signal)
    if (client === undefined) throw new Error("The Zapier SDK is not configured for Day.")
    let failed = false
    try { return await run(client, signal) }
    catch (error) { failed = true; throw error }
    finally {
      try { await client.close?.() }
      catch (error) { if (!failed) throw error }
    }
  })
  const authorization: NonNullable<DayCalendar["authorization"]> = {
    label: "Google Calendar with Zapier",
    completion: "poll",
    begin: async () => withClient(async (client, signal) => {
      if (signal.aborted) throw new Error("Zapier connection was cancelled.")
      let result: Awaited<ReturnType<ZapierCalendarClient["getConnectionStartUrl"]>>
      try { result = await client.getConnectionStartUrl({ app: APP }) }
      catch (error) {
        if (error instanceof Error && error.message === "Day's Zapier credentials were refused. Update them in Day's Credentials settings.") throw error
        throw new Error("Could not start the Zapier Google Calendar connection. Check the connection before reopening consent.")
      }
      const { url, startedAt, expiresAt } = result.data
      let startUrl: URL
      try { startUrl = new URL(url) } catch { throw new Error("Zapier returned an invalid Google Calendar connection link.") }
      if (startUrl.protocol !== "https:" || !(startUrl.hostname === "zapier.com" || startUrl.hostname.endsWith(".zapier.com")) || !Number.isSafeInteger(startedAt) || !Number.isSafeInteger(expiresAt) || expiresAt <= startedAt) throw new Error("Zapier returned an invalid Google Calendar connection link.")
      for (const [key, pending] of attempts) if (pending.expiresAt <= Math.floor(input.now() / 1_000)) attempts.delete(key)
      if (attempts.size >= 16) throw new Error("Day already has several pending Zapier connection attempts. Finish one or wait for it to expire.")
      const attempt = input.newId()
      attempts.set(attempt, { startedAt, expiresAt })
      return { url, attempt }
    }),
    complete: async (attempt) => withClient(async (client, signal) => {
      const pending = attempts.get(attempt ?? "")
      if (pending === undefined) throw new Error("That Zapier connection attempt is unavailable. Begin again.")
      if (pending.expiresAt <= Math.floor(input.now() / 1_000)) { attempts.delete(attempt!); throw new Error("That Zapier connection attempt has expired. Begin again.") }
      if (signal.aborted) throw new Error("Zapier connection check was cancelled.")
      try {
        const connected = await client.waitForNewConnection({ app: APP, startedAt: pending.startedAt, timeoutMs: 900, pollIntervalMs: 250 })
        if (connected.data === null) return { connected: false as const }
        attempts.delete(attempt!)
        return { connected: true as const }
      } catch (error) {
        if (signal.aborted) throw new Error("Zapier connection check was cancelled.")
        if (input.now() / 1_000 >= pending.expiresAt) { attempts.delete(attempt!); throw new Error("That Zapier connection link expired. Begin again.") }
        if (error instanceof Error && error.message === "Day's Zapier credentials were refused. Update them in Day's Credentials settings.") throw error
        throw new Error("Could not check the Zapier connection. Check the connection before reopening consent.")
      }
    }),
  }
  return {
    authorization,
    listCalendars: () => withClient((client, signal) => listGoogleCalendars(client, signal)),
    meetings: async ({ calendarIds, priorOccurrences, window }) => withClient(async (client, signal) => {
      const grouped = new Map<string, { connectionId: string; calendarIds: string[] }>()
      for (const selected of calendarIds) {
        const { connectionId, calendarId } = parseCalendarChoiceId(selected)
        const value = grouped.get(connectionId) ?? { connectionId, calendarIds: [] }
        value.calendarIds.push(calendarId)
        grouped.set(connectionId, value)
      }
      const pulled = []
      for (const { connectionId, calendarIds: ids } of grouped.values()) {
        if (signal.aborted) throw new Error("Zapier calendar request was cancelled.")
        const mappedIds = ids.map((id) => calendarChoiceId({ connectionId, calendarId: id }))
        const result = await pullGoogleMeetingsWindow({
          calendarIds: mappedIds,
          priorOccurrences,
          window,
          listPage: async (request) => {
            const decoded = parseCalendarChoiceId(request.calendarId)
            return createConnectionEventsPage(client, decoded.connectionId, signal)({ ...request, calendarId: decoded.calendarId })
          },
          now: input.now,
        })
        pulled.push(result)
      }
      return {
        occurrences: pulled.flatMap((result) => result.occurrences),
        allDay: pulled.flatMap((result) => result.allDay),
        syncedAt: input.now(),
      }
    }),
  }
}
