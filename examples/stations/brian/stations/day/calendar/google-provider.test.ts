import { describe, expect, test } from "bun:test"

import { calendarEventKindOf, eligibleCalendarEvents, eligibleMeetings, occurrenceKeyOf } from "./occurrence"
import {
  createGoogleEventsPage, EMPTY_GOOGLE_CHECKPOINT, GoogleSyncExpired,
  pullGoogleMeetings, pullGoogleMeetingsWindow, type GoogleListRequest,
} from "./google-provider"

const at = (time: string): number => Date.parse(`2026-09-23T${time}Z`)
const event = (changes: Record<string, unknown> = {}) => ({
  id: "event-a", iCalUID: "shared-uid", summary: "Product sync", status: "confirmed", updated: "2026-09-23T11:00:00Z",
  start: { dateTime: "2026-09-23T12:00:00Z" }, end: { dateTime: "2026-09-23T13:00:00Z" },
  attendees: [{ self: true, responseStatus: "accepted" }], organizer: { self: false }, ...changes,
})

describe("Google Calendar meeting pull", () => {
  test("normalizes only classification facts while keeping unknown and personal occupancy", async () => {
    const pulled = await pullGoogleMeetings({
      calendarIds: ["work"], checkpoint: EMPTY_GOOGLE_CHECKPOINT, now: () => at("11:59:00"),
      listPage: async () => ({ items: [
        event({ id: "legacy", iCalUID: "legacy", attendees: undefined, organizer: { self: true } }),
        event({ id: "self", iCalUID: "self", eventType: "default" }),
        event({ id: "attendee", iCalUID: "attendee", attendees: [{ self: true, responseStatus: "accepted" }, { email: "colleague@fixture.invalid", displayName: "Private attendee" }] }),
        event({ id: "conference", iCalUID: "conference", conferenceData: { entryPoints: [{ uri: "https://conference.fixture.invalid/private" }] } }),
        event({ id: "focus", iCalUID: "focus", eventType: "focusTime", hangoutLink: "https://conference.fixture.invalid/focus", attendees: [{ self: true, responseStatus: "accepted" }, { email: "colleague@fixture.invalid" }] }),
        event({ id: "future", iCalUID: "future", eventType: "futureProviderType" }),
      ], nextSyncToken: "classification" }),
    })
    const byId = new Map(pulled.occurrences.map((event) => [event.eventId, event]))
    expect(byId.get("legacy")).not.toHaveProperty("evidence")
    expect(byId.get("self")?.evidence).toEqual({ eventType: "default", otherAttendees: false })
    expect(byId.get("attendee")?.evidence).toEqual({ otherAttendees: true })
    expect(byId.get("conference")?.evidence).toEqual({ otherAttendees: false, conferencePresent: true })
    expect(byId.get("focus")?.evidence).toEqual({ eventType: "focusTime", otherAttendees: true, conferencePresent: true })
    expect(byId.get("future")?.evidence).toEqual({ eventType: "unknown", otherAttendees: false })
    expect(calendarEventKindOf(byId.get("focus")!)).toBe("personal")
    expect(eligibleCalendarEvents(pulled.occurrences, ["work"], [])).toHaveLength(6)
    expect(eligibleMeetings(pulled.occurrences, ["work"], []).map((event) => event.eventId)).toEqual(["attendee", "conference"])
    const persisted = JSON.stringify(pulled.checkpoint)
    expect(persisted).not.toContain("colleague@fixture.invalid")
    expect(persisted).not.toContain("Private attendee")
    expect(persisted).not.toContain("https://conference.fixture.invalid")
  })

  test.each([
    { attendees: [{ self: true, email: "self@fixture.invalid", responseStatus: "accepted" }] },
    { attendees: [{ self: true, responseStatus: "accepted" }, { email: "room@fixture.invalid", resource: true }] },
    { attendees: [{ self: true, responseStatus: "accepted" }, { email: "declined@fixture.invalid", responseStatus: "declined" }] },
    { attendees: [{ self: true, responseStatus: "accepted" }, { displayName: "No identity" }, { email: "not-an-email" }] },
  ])("self, resource, declined and unidentified attendees do not establish a meeting: %j", async ({ attendees }) => {
    const pulled = await pullGoogleMeetings({ calendarIds: ["work"], checkpoint: EMPTY_GOOGLE_CHECKPOINT, now: () => at("11:59:00"), listPage: async () => ({ items: [event({ attendees })], nextSyncToken: "safe" }) })
    expect(pulled.occurrences[0]?.evidence).toEqual({ otherAttendees: false })
    expect(eligibleCalendarEvents(pulled.occurrences, ["work"], [])).toHaveLength(1)
    expect(eligibleMeetings(pulled.occurrences, ["work"], [])).toEqual([])
  })

  test("a conference creation request without usable endpoints remains unknown", async () => {
    const pulled = await pullGoogleMeetings({ calendarIds: ["work"], checkpoint: EMPTY_GOOGLE_CHECKPOINT, now: () => at("11:59:00"), listPage: async () => ({ items: [event({ conferenceData: { createRequest: { requestId: "pending" }, entryPoints: [{ uri: "" }, { uri: "javascript:alert(1)" }] } })], nextSyncToken: "pending" }) })
    expect(pulled.occurrences[0]?.evidence).toEqual({ otherAttendees: false, conferencePresent: false })
    expect(eligibleMeetings(pulled.occurrences, ["work"], [])).toEqual([])
    expect(eligibleCalendarEvents(pulled.occurrences, ["work"], [])).toHaveLength(1)
  })

  test("malformed hangoutLink cannot establish conference evidence", async () => {
    const pulled = await pullGoogleMeetings({ calendarIds: ["work"], checkpoint: EMPTY_GOOGLE_CHECKPOINT, now: () => at("11:59:00"), listPage: async () => ({ items: [event({ hangoutLink: "not-a-conference-endpoint" })], nextSyncToken: "invalid" }) })
    expect(pulled.occurrences[0]?.evidence).toEqual({ otherAttendees: false, conferencePresent: false })
    expect(eligibleMeetings(pulled.occurrences, ["work"], [])).toEqual([])
  })

  test("paginates a full sync, converts instants and returns the cursor only with the complete snapshot", async () => {
    const calls: GoogleListRequest[] = []
    const pulled = await pullGoogleMeetings({
      calendarIds: ["work", "work"], checkpoint: EMPTY_GOOGLE_CHECKPOINT, now: () => at("11:59:00"),
      listPage: async (request) => {
        calls.push(request)
        return request.pageToken === undefined
          ? { items: [event()], nextPageToken: "page-two" }
          : { items: [event({ id: "event-b", iCalUID: "another", summary: "Review", start: { dateTime: "2026-09-23T14:00:00Z" }, end: { dateTime: "2026-09-23T15:00:00Z" } })], nextSyncToken: "sync-one" }
      },
    })
    expect(calls).toEqual([{ calendarId: "work" }, { calendarId: "work", pageToken: "page-two" }])
    expect(pulled.occurrences.map((each) => [each.uid, each.start, each.end])).toEqual([
      ["another", at("14:00:00"), at("15:00:00")], ["shared-uid", at("12:00:00"), at("13:00:00")],
    ])
    expect(pulled.syncedAt).toBe(at("11:59:00"))
    expect(pulled.checkpoint.byCalendar.work?.syncToken).toBe("sync-one")
    expect(EMPTY_GOOGLE_CHECKPOINT.byCalendar).toEqual({})
  })

  test("incremental deltas preserve recurrence identity and use prior facts for partial cancellation tombstones", async () => {
    const first = await pullGoogleMeetings({ calendarIds: ["work"], checkpoint: EMPTY_GOOGLE_CHECKPOINT, now: () => at("11:59:00"), listPage: async () => ({ items: [event(), event({ id: "event-b", iCalUID: "second-uid" })], nextSyncToken: "sync-one" }) })
    const calls: GoogleListRequest[] = []
    const second = await pullGoogleMeetings({
      calendarIds: ["work"], checkpoint: first.checkpoint, now: () => at("12:02:00"),
      listPage: async (request) => {
        calls.push(request)
        return { items: [
          event({ updated: "2026-09-23T12:01:00Z", start: { dateTime: "2026-09-23T14:00:00Z" }, end: { dateTime: "2026-09-23T15:00:00Z" } }),
          { id: "event-b", status: "cancelled" },
        ], nextSyncToken: "sync-two" }
      },
    })
    expect(calls).toEqual([{ calendarId: "work", syncToken: "sync-one" }])
    expect(second.occurrences).toHaveLength(2)
    expect(occurrenceKeyOf(second.occurrences.find((each) => each.eventId === "event-a")!)).toBe(occurrenceKeyOf(first.occurrences.find((each) => each.eventId === "event-a")!))
    expect(second.occurrences.find((each) => each.eventId === "event-b")).toMatchObject({ uid: "second-uid", cancelled: true })
    expect(eligibleCalendarEvents(second.occurrences, ["work"], []).map((each) => each.eventId)).toEqual(["event-a"])
    expect(first.checkpoint.byCalendar.work?.syncToken).toBe("sync-one")
  })

  test("a recurring instance uses Google's originalStartTime even after it moved", async () => {
    const pulled = await pullGoogleMeetings({ calendarIds: ["work"], checkpoint: EMPTY_GOOGLE_CHECKPOINT, now: () => at("12:00:00"), listPage: async () => ({
      items: [event({ id: "recurrence-one", iCalUID: "series", start: { dateTime: "2026-09-23T15:00:00Z" }, end: { dateTime: "2026-09-23T16:00:00Z" }, originalStartTime: { dateTime: "2026-09-23T12:00:00Z" } })],
      nextSyncToken: "recurrence-sync",
    }) })
    expect(pulled.occurrences[0]).toMatchObject({ uid: "series", originalStart: at("12:00:00"), start: at("15:00:00") })
  })

  test("an expired sync token retries one full sync; a failed calendar cannot return a partial next checkpoint", async () => {
    const first = await pullGoogleMeetings({ calendarIds: ["work"], checkpoint: EMPTY_GOOGLE_CHECKPOINT, now: () => at("11:59:00"), listPage: async () => ({ items: [event()], nextSyncToken: "old-token" }) })
    const requests: GoogleListRequest[] = []
    const recovered = await pullGoogleMeetings({
      calendarIds: ["work"], checkpoint: first.checkpoint, now: () => at("12:01:00"),
      listPage: async (request) => {
        requests.push(request)
        if (request.syncToken !== undefined) throw new GoogleSyncExpired()
        return { items: [event({ id: "event-c", iCalUID: "replacement" })], nextSyncToken: "new-token" }
      },
    })
    expect(requests).toEqual([{ calendarId: "work", syncToken: "old-token" }, { calendarId: "work" }])
    expect(recovered.occurrences.map((each) => each.eventId)).toEqual(["event-c"])
    expect(recovered.checkpoint.byCalendar.work?.syncToken).toBe("new-token")

    await expect(pullGoogleMeetings({ calendarIds: ["work", "personal"], checkpoint: first.checkpoint, now: () => at("12:02:00"), listPage: async ({ calendarId }) => {
      if (calendarId === "personal") throw new Error("provider failed")
      return { items: [], nextSyncToken: "would-be-new" }
    } })).rejects.toThrow("provider failed")
    expect(first.checkpoint.byCalendar.work?.syncToken).toBe("old-token")
  })

  test("refuses incomplete pagination and unsupported event times without returning a cursor", async () => {
    await expect(pullGoogleMeetings({ calendarIds: ["work"], checkpoint: EMPTY_GOOGLE_CHECKPOINT, now: () => at("12:00:00"), listPage: async () => ({ items: [], nextPageToken: "again" }) })).rejects.toThrow("repeated page token")
    await expect(pullGoogleMeetings({ calendarIds: ["work"], checkpoint: EMPTY_GOOGLE_CHECKPOINT, now: () => at("12:00:00"), listPage: async () => ({ items: [event({ start: { dateTime: "2026-09-23T12:00:00" } })], nextSyncToken: "x" }) })).rejects.toThrow("time needs an offset")
  })
})

describe("bounded Day-window pull", () => {
  const window = { from: at("00:00:00"), to: Date.parse("2026-09-24T00:00:00Z") }

  test("all-day provider evidence stays normalized without becoming timed meeting consent", async () => {
    const pulled = await pullGoogleMeetingsWindow({ calendarIds: ["work"], window, now: () => at("11:59:00"), listPage: async () => ({ items: [event({ id: "away", iCalUID: "away", eventType: "outOfOffice", start: { date: "2026-09-23" }, end: { date: "2026-09-24" }, conferenceData: { entryPoints: [{ uri: "https://conference.fixture.invalid/private" }] } })] }) })
    expect(pulled.occurrences).toEqual([])
    expect(pulled.allDay[0]?.evidence).toEqual({ eventType: "outOfOffice", otherAttendees: false, conferencePresent: true })
    expect(calendarEventKindOf(pulled.allDay[0]!)).toBe("personal")
  })

  test("all-day dates stay outside timed meetings and travel as a separate compact source", async () => {
    const pulled = await pullGoogleMeetingsWindow({
      calendarIds: ["work"], window, now: () => at("11:59:00"),
      listPage: async () => ({ items: [
        event(),
        event({ id: "away", iCalUID: "away-uid", summary: "Conference", start: { date: "2026-09-23" }, end: { date: "2026-09-25" } }),
      ] }),
    })
    expect(pulled.occurrences).toHaveLength(1)
    expect(pulled.allDay).toMatchObject([{ title: "Conference", startDate: "2026-09-23", endDate: "2026-09-25" }])
  })

  test("expands recurring instances on selected calendars and paginates every page without a sync cursor", async () => {
    const calls: GoogleListRequest[] = []
    const pulled = await pullGoogleMeetingsWindow({
      calendarIds: ["work", "personal", "work"], window, now: () => at("11:59:00"),
      listPage: async (request) => {
        calls.push(request)
        if (request.calendarId === "personal") return { items: [event({ id: "copy-a", iCalUID: "series", originalStartTime: { dateTime: "2026-09-23T12:00:00Z" } })] }
        if (request.pageToken === undefined) return { items: [event({ id: "series-a", iCalUID: "series", originalStartTime: { dateTime: "2026-09-23T12:00:00Z" } })], nextPageToken: "page-two" }
        return { items: [event({ id: "series-b", iCalUID: "series", start: { dateTime: "2026-09-23T15:00:00Z" }, end: { dateTime: "2026-09-23T16:00:00Z" }, originalStartTime: { dateTime: "2026-09-23T15:00:00Z" } })] }
      },
    })
    expect(calls).toEqual([
      { calendarId: "work", timeMin: "2026-09-23T00:00:00.000Z", timeMax: "2026-09-24T00:00:00.000Z" },
      { calendarId: "work", timeMin: "2026-09-23T00:00:00.000Z", timeMax: "2026-09-24T00:00:00.000Z", pageToken: "page-two" },
      { calendarId: "personal", timeMin: "2026-09-23T00:00:00.000Z", timeMax: "2026-09-24T00:00:00.000Z" },
    ])
    expect(pulled.occurrences).toHaveLength(3)
    expect(eligibleCalendarEvents(pulled.occurrences, ["work", "personal"], []).map(occurrenceKeyOf)).toEqual([
      occurrenceKeyOf({ uid: "series", originalStart: at("12:00:00") }),
      occurrenceKeyOf({ uid: "series", originalStart: at("15:00:00") }),
    ])
    expect(pulled).not.toHaveProperty("checkpoint")
  })

  test("a cancelled occurrence uses the prior snapshot but an absent prior event cannot reappear", async () => {
    const prior = (await pullGoogleMeetingsWindow({ calendarIds: ["work"], window, now: () => at("11:59:00"), listPage: async () => ({ items: [event()] }) })).occurrences
    const pulled = await pullGoogleMeetingsWindow({
      calendarIds: ["work"], window, priorOccurrences: prior, now: () => at("12:01:00"),
      listPage: async () => ({ items: [{ id: "event-a", status: "cancelled" }, { id: "unknown", status: "cancelled" }] }),
    })
    expect(pulled.occurrences).toEqual([{ ...prior[0]!, cancelled: true, updatedAt: at("12:01:00") }])
  })

  test("rejects unbounded windows and incomplete pages instead of publishing partial meetings", async () => {
    const listPage = async () => ({ items: [event()], nextPageToken: "repeat" })
    await expect(pullGoogleMeetingsWindow({ calendarIds: ["work"], window: { from: 0, to: 49 * 60 * 60 * 1000 }, now: () => at("12:00:00"), listPage })).rejects.toThrow("at most 48 hours")
    await expect(pullGoogleMeetingsWindow({ calendarIds: ["work"], window, now: () => at("12:00:00"), listPage })).rejects.toThrow("repeated page token")
    await expect(pullGoogleMeetingsWindow({ calendarIds: ["work"], window, now: () => at("12:00:00"), listPage: async () => ({ nextPageToken: "broken" }) })).rejects.toThrow("invalid page")
    let pages = 0
    await expect(pullGoogleMeetingsWindow({ calendarIds: ["work"], window, now: () => at("12:00:00"), listPage: async () => ({ items: [], nextPageToken: `page-${++pages}` }) })).rejects.toThrow("passed 1000 pages")
    expect(pages).toBe(1_000)
  })
})

describe("Google events.list HTTP reader", () => {
  test("uses the caller's access token in a header and fixed incremental-safe query flags", async () => {
    let seenUrl = ""
    let authorization = ""
    const listPage = createGoogleEventsPage({
      accessToken: async () => "access-secret",
      fetch: async (input, init) => {
        seenUrl = String(input)
        authorization = new Headers(init?.headers).get("Authorization") ?? ""
        return new Response(JSON.stringify({ items: [], nextSyncToken: "next" }), { status: 200 })
      },
    })
    expect(await listPage({ calendarId: "person@example.com", syncToken: "prior" })).toEqual({ items: [], nextSyncToken: "next" })
    const url = new URL(seenUrl)
    expect(url.pathname).toBe("/calendar/v3/calendars/person%40example.com/events")
    expect(url.searchParams.get("singleEvents")).toBe("true")
    expect(url.searchParams.get("showDeleted")).toBe("true")
    expect(url.searchParams.get("syncToken")).toBe("prior")
    expect(url.searchParams.has("timeMin")).toBe(false)
    expect(authorization).toBe("Bearer access-secret")
    expect(seenUrl).not.toContain("access-secret")
  })

  test("410 is an explicit reset signal and HTTP errors omit credential values", async () => {
    const gone = createGoogleEventsPage({ accessToken: async () => "access-secret", fetch: async () => new Response("gone", { status: 410 }) })
    await expect(gone({ calendarId: "work", syncToken: "prior" })).rejects.toBeInstanceOf(GoogleSyncExpired)
    const failed = createGoogleEventsPage({ accessToken: async () => "access-secret", fetch: async () => new Response("access-secret", { status: 503 }) })
    await expect(failed({ calendarId: "work" })).rejects.toThrow("HTTP 503")
    try { await failed({ calendarId: "work" }) } catch (error) { expect(String(error)).not.toContain("access-secret") }
    const unreachable = createGoogleEventsPage({ accessToken: async () => "access-secret", fetch: async () => { throw new Error("Bearer access-secret") } })
    await expect(unreachable({ calendarId: "work" })).rejects.toThrow("could not connect")
    try { await unreachable({ calendarId: "work" }) } catch (error) { expect(String(error)).not.toContain("access-secret") }
  })

  test("a bounded request sends timeMin/timeMax and rejects combining them with syncToken", async () => {
    let readUrl = ""
    const listPage = createGoogleEventsPage({ accessToken: async () => "access-secret", fetch: async (input) => {
      readUrl = String(input)
      return new Response(JSON.stringify({ items: [] }), { status: 200 })
    } })
    await listPage({ calendarId: "work", timeMin: "2026-09-23T00:00:00.000Z", timeMax: "2026-09-24T00:00:00.000Z" })
    const url = new URL(readUrl)
    expect(url.searchParams.get("timeMin")).toBe("2026-09-23T00:00:00.000Z")
    expect(url.searchParams.get("timeMax")).toBe("2026-09-24T00:00:00.000Z")
    expect(url.searchParams.has("syncToken")).toBe(false)
    await expect(listPage({ calendarId: "work", syncToken: "old", timeMin: "2026-09-23T00:00:00.000Z" })).rejects.toThrow("cannot use a sync token with a Day window")
  })
})
