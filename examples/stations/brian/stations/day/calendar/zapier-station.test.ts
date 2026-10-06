import { describe, expect, test } from "bun:test"

import { createZapierDayCalendar, type ZapierCalendarClient } from "./zapier-station"

const now = Date.parse("2026-10-05T12:00:00Z")
const event = {
  id: "event-1", iCalUID: "uid-1", summary: "Planning", status: "confirmed", updated: "2026-10-05T11:00:00Z",
  start: { dateTime: "2026-10-05T13:00:00Z" }, end: { dateTime: "2026-10-05T14:00:00Z" },
  attendees: [{ self: true, responseStatus: "accepted" }], organizer: { self: false },
}

let nextId = 0
const newId = () => `attempt-${++nextId}`
const manage = <T>(run: (signal: AbortSignal) => Promise<T>): Promise<T> => run(new AbortController().signal)

describe("Zapier Google Calendar adapter", () => {
  test("opens hosted consent, polls by a private attempt, and uses each exact selected connection", async () => {
    const calls: Array<{ url: string; connection: string | number | undefined }> = []
    const starts: Array<{ app: string }> = []
    const waits: Array<{ app: string; startedAt: number; timeoutMs?: number; pollIntervalMs?: number }> = []
    const handleUsed: string[] = []
    let activeHandle = "begin-action"
    let checks = 0
    const client: ZapierCalendarClient = {
      getConnectionStartUrl: async (input) => { starts.push(input); return { data: { url: "https://zapier.com/connections/start/one-use", startedAt: 1_800_000_000, expiresAt: 1_800_000_300 } } },
      waitForNewConnection: async (input) => {
        waits.push(input)
        checks += 1
        return checks === 1 ? { data: null } : { data: { id: "connection-2", app: "google-calendar", title: "work account" } }
      },
      listConnections: async (input) => input.cursor === undefined
        ? { data: [{ id: "connection-1", title: "personal", app_key: "GoogleCalendarAPI" }], nextCursor: "next" }
        : { data: [{ id: "connection-2", title: "work account", app_key: "GoogleCalendarAPI" }] },
      fetch: async (url, init) => {
        const parsed = new URL(url)
        calls.push({ url: parsed.toString(), connection: init?.connection })
        if (parsed.pathname.endsWith("/calendarList")) return Response.json({ items: [{ id: "primary", summary: "Primary" }] })
        return Response.json({ items: [event] })
      },
    }
    const calendar = createZapierDayCalendar({ newId, client, now: () => now, manage: (run) => {
      handleUsed.push(activeHandle)
      return run(new AbortController().signal)
    } })
    const started = await calendar.authorization!.begin()
    expect(starts).toEqual([{ app: "google-calendar" }])
    expect(started.url).toBe("https://zapier.com/connections/start/one-use")
    expect(started.attempt).toBeString()
    expect(JSON.stringify(started)).not.toContain("1800000000")
    activeHandle = "complete-action"
    expect(await calendar.authorization!.complete(started.attempt!)).toEqual({ connected: false })
    expect(await calendar.authorization!.complete(started.attempt!)).toEqual({ connected: true })
    expect(waits.map(({ app, startedAt }) => ({ app, startedAt }))).toEqual([
      { app: "google-calendar", startedAt: 1_800_000_000 },
      { app: "google-calendar", startedAt: 1_800_000_000 },
    ])
    expect(waits.every(({ timeoutMs, pollIntervalMs }) => timeoutMs === 900 && pollIntervalMs === 250)).toBe(true)
    expect(handleUsed.slice(0, 3)).toEqual(["begin-action", "complete-action", "complete-action"])

    const choices = await calendar.listCalendars!()
    expect(choices.map((row) => row.label)).toEqual(["personal · Primary", "work account · Primary"])
    const snapshot = await calendar.meetings!({
      calendarIds: [choices[1]!.id], priorOccurrences: [], window: { from: now, to: now + 4_000_000 },
    })
    expect(snapshot.occurrences).toMatchObject([{ calendarId: choices[1]!.id, eventId: "event-1", uid: "uid-1" }])
    expect(calls.filter((call) => call.url.includes("/events")).map((call) => call.connection)).toEqual(["connection-2"])
    expect(calls.filter((call) => call.url.includes("/events")).map((call) => new URL(call.url).searchParams.get("singleEvents"))).toEqual(["true"])
  })

  test("refuses unsafe consent URLs, unavailable attempts, and overlong stored selection ids", async () => {
    const client: ZapierCalendarClient = {
      getConnectionStartUrl: async () => ({ data: { url: "https://attacker.example/steal", startedAt: 10, expiresAt: 20 } }),
      waitForNewConnection: async () => ({ data: null }),
      listConnections: async () => ({ data: [{ id: "x".repeat(600) }] }),
      fetch: async () => Response.json({ items: [{ id: "y".repeat(600), summary: "Too long" }] }),
    }
    const calendar = createZapierDayCalendar({ newId, client, now: () => 1_000, manage })
    await expect(calendar.authorization!.begin()).rejects.toThrow("invalid Google Calendar connection link")
    await expect(calendar.authorization!.complete("unknown")).rejects.toThrow("attempt is unavailable")
    await expect(calendar.listCalendars!()).rejects.toThrow("calendar id is too long")
  })

  test("keeps a failed calendar read closed instead of returning a partial snapshot", async () => {
    let eventPages = 0
    const client: ZapierCalendarClient = {
      getConnectionStartUrl: async () => ({ data: { url: "https://zapier.com/connect", startedAt: 1, expiresAt: 999_999 } }),
      waitForNewConnection: async () => ({ data: null }),
      listConnections: async () => ({ data: [{ id: "connection", title: "work" }] }),
      fetch: async (url) => {
        if (new URL(url).pathname.endsWith("/calendarList")) return Response.json({ items: [{ id: "primary", summary: "Primary" }] })
        eventPages += 1
        return eventPages === 1 ? Response.json({ items: [event], nextPageToken: "more" }) : new Response("private-token", { status: 503 })
      },
    }
    const calendar = createZapierDayCalendar({ newId, client, now: () => now, manage })
    const [choice] = await calendar.listCalendars!()
    await expect(calendar.meetings!({ calendarIds: [choice!.id], priorOccurrences: [], window: { from: now, to: now + 3_600_000 } })).rejects.toThrow("HTTP 503")
    expect(eventPages).toBe(2)
  })
})

test("each owned SDK closes after failure without hiding the primary refusal", async () => {
  let closed = 0
  let created = 0
  const calendar = createZapierDayCalendar({ newId, now: () => now, manage,
    createClient: () => {
      created += 1
      return {
        getConnectionStartUrl: async () => { throw new Error("unreachable") },
        waitForNewConnection: async () => ({ data: null }),
        listConnections: async () => { throw new Error("connection listing refused") },
        fetch: async () => Response.json({}),
        close: async () => { closed += 1; throw new Error("cleanup refused") },
      }
    },
  })
  await expect(calendar.listCalendars!()).rejects.toThrow("connection listing refused")
  await expect(calendar.listCalendars!()).rejects.toThrow("connection listing refused")
  expect({ created, closed }).toEqual({ created: 2, closed: 2 })
})

test("consent attempts expire and connection pagination never returns a partial list", async () => {
  let at = 1_000
  let pages = 0
  const client: ZapierCalendarClient = {
    getConnectionStartUrl: async () => ({ data: { url: "https://zapier.com/connect", startedAt: 1, expiresAt: 2 } }),
    waitForNewConnection: async () => { throw new Error("expired attempt must not poll") },
    listConnections: async () => { pages += 1; return { data: [{ id: "one" }], nextCursor: "repeat" } },
    fetch: async () => { throw new Error("partial connections must not read calendars") },
  }
  const calendar = createZapierDayCalendar({ newId, client, now: () => at, manage })
  const flow = await calendar.authorization!.begin()
  at = 2_000
  await expect(calendar.authorization!.complete(flow.attempt!)).rejects.toThrow("expired")
  await expect(calendar.listCalendars!()).rejects.toThrow("repeated")
  expect(pages).toBe(2)
})
