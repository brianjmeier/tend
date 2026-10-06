import { expect, test } from "bun:test"

import { occurrenceKeyOf, type CalendarAllDayEvent, type CalendarOccurrence } from "./occurrence"
import { calendarScreenOf, calendarSourceOf, type MeetingBand } from "./screen"
import { EMPTY_CALENDAR } from "./state"
import { planningClockOf } from "../time"

const at = (time: string): number => Date.parse(`2026-09-21T${time}:00Z`)
const clock = planningClockOf({ zone: "America/Argentina/Buenos_Aires" })
const meeting = (changes: Partial<CalendarOccurrence> = {}): CalendarOccurrence => ({
  calendarId: "work", eventId: "provider-one", uid: "meeting-one", originalStart: at("15:00"),
  start: at("15:00"), end: at("16:00"), title: "Product sync", updatedAt: at("14:00"),
  response: "accepted", organizer: false, allDay: false, cancelled: false, ...changes,
})
const allDay: CalendarAllDayEvent = { calendarId: "work", eventId: "away", uid: "away-uid", originalStartDate: "2026-09-21", startDate: "2026-09-21", endDate: "2026-09-23", title: "Conference", response: "accepted", organizer: false, cancelled: false, updatedAt: at("14:00") }

test("all-day events are counted above the clock and never enter its meeting lane", () => {
  const screen = calendarScreenOf({ ...EMPTY_CALENDAR, selectedCalendarIds: ["work", "personal"], allDay: [allDay, { ...allDay, calendarId: "personal", eventId: "copy" }] }, clock, at("15:05"))
  expect(screen.allDay).toEqual([{ key: '["away-uid","2026-09-21"]', title: "Conference" }])
  expect(screen.meetings).toEqual([])
  expect(screen.prompt).toBeNull()
  const nextDay = calendarScreenOf({ ...EMPTY_CALENDAR, selectedCalendarIds: ["work"], allDay: [allDay] }, clock, Date.parse("2026-09-22T15:05:00Z"))
  const afterEnd = calendarScreenOf({ ...EMPTY_CALENDAR, selectedCalendarIds: ["work"], allDay: [allDay] }, clock, Date.parse("2026-09-23T15:05:00Z"))
  expect(nextDay.allDay).toHaveLength(1)
  expect(afterEnd.allDay).toEqual([])
})

test("a crowded all-day calendar keeps every title for the collapsed page row", () => {
  const events = Array.from({ length: 12 }, (_, index) => ({ ...allDay, eventId: `event-${index}`, uid: `event-${index}`, title: `Event ${index}` }))
  const screen = calendarScreenOf({ ...EMPTY_CALENDAR, selectedCalendarIds: ["work"], allDay: events }, clock, at("15:05"))
  expect(screen.allDay).toHaveLength(12)
  expect(screen.allDay.map((event) => event.title)).toContain("Event 11")
})

test("today's selected meetings stay on the rail after Skip, with the prompt separate", () => {
  const key = occurrenceKeyOf(meeting())
  const first = meeting({ evidence: { otherAttendees: true } })
  const other = meeting({ eventId: "other", uid: "other", evidence: { conferencePresent: true } })
  const otherKey = occurrenceKeyOf(other)
  const calendar = {
    ...EMPTY_CALENDAR, selectedCalendarIds: ["work"], occurrences: [first, other], syncedAt: at("14:55"),
    prompt: { consumed: [key, otherKey], refused: [key], pending: { key: otherKey, title: "Product sync", meetingStart: at("15:00"), openedAt: at("15:00"), mode: "manual" as const } },
  }
  const screen = calendarScreenOf(calendar, clock, at("15:05"))
  expect(screen.selectedCalendarIds).toEqual(["work"])
  expect(screen.meetings[0]).toMatchObject({ key, title: "Product sync", spanLabel: "12:00 – 13:00", when: "happening", skipped: true, kind: "meeting" } satisfies Partial<MeetingBand>)
  expect(screen.prompt).toEqual({ key: otherKey, title: "Product sync", mode: "manual", calendarStale: false })
  expect(screen.freshness.ageMinutes).toBe(10)
  expect(calendarSourceOf(calendar, screen)).toEqual(["Calendar"])
})

test("an older snapshot is marked stale while its accepted meeting remains visible", () => {
  const screen = calendarScreenOf({ ...EMPTY_CALENDAR, selectedCalendarIds: ["work"], occurrences: [meeting()], syncedAt: at("14:00") }, clock, at("15:05"))
  expect(screen.meetings[0]?.when).toBe("happening")
  expect(screen.meetings[0]).toMatchObject({ calendarStale: true, calendarAgeMinutes: 65, kind: "unknown" })
  expect(screen.freshness).toMatchObject({ stale: true, ageMinutes: 65 })
  expect(calendarSourceOf({ ...EMPTY_CALENDAR, selectedCalendarIds: ["work"] }, screen)).toEqual(["Calendar 65m old"])
  expect(calendarSourceOf(EMPTY_CALENDAR, screen)).toEqual([])
})

test("a counting-down prompt draws its whole wait and what is left of it, never a number of seconds", () => {
  const key = occurrenceKeyOf(meeting())
  const calendar = {
    ...EMPTY_CALENDAR, selectedCalendarIds: ["work"], occurrences: [meeting({ evidence: { otherAttendees: true } })], syncedAt: at("14:55"),
    prompt: { consumed: [], refused: [], pending: { key, title: "Product sync", meetingStart: at("15:00"), openedAt: at("15:00"), mode: "countdown" as const, expiresAt: at("15:00") + 18_000 } },
  }
  expect(calendarScreenOf(calendar, clock, at("15:00") + 5_000).prompt).toEqual({ key, title: "Product sync", mode: "countdown", ms: 18_000, leftMs: 13_000, calendarStale: false })
  expect(calendarScreenOf(calendar, clock, at("15:00") + 30_000).prompt).toMatchObject({ mode: "countdown", ms: 18_000, leftMs: 0 })
})

test("the rail retains unknown, personal and meeting occupancy with explicit kinds", () => {
  const events = [
    meeting({ uid: "legacy", title: "Old calendar event" }),
    meeting({ uid: "focus", title: "Focus", evidence: { eventType: "focusTime", otherAttendees: true, conferencePresent: true } }),
    meeting({ uid: "sync", evidence: { otherAttendees: true } }),
  ]
  const screen = calendarScreenOf({ ...EMPTY_CALENDAR, selectedCalendarIds: ["work"], occurrences: events, syncedAt: at("14:55") }, clock, at("15:05"))
  expect(screen.meetings.map((event) => [event.title, event.kind])).toEqual([["Focus", "personal"], ["Old calendar event", "unknown"], ["Product sync", "meeting"]])
  expect(screen.meetings.every((event) => event.when === "happening" && event.span.start === at("15:00") && event.span.end === at("16:00"))).toBe(true)
  expect(screen.prompt).toBeNull()
})
