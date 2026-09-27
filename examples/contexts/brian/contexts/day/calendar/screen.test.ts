import { expect, test } from "bun:test"

import { occurrenceKeyOf, type CalendarOccurrence } from "./occurrence"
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

test("today's selected meetings stay on the rail after Skip, with the prompt separate", () => {
  const key = occurrenceKeyOf(meeting())
  const other = meeting({ eventId: "other", uid: "other" })
  const otherKey = occurrenceKeyOf(other)
  const calendar = {
    ...EMPTY_CALENDAR, selectedCalendarIds: ["work"], occurrences: [meeting(), other], syncedAt: at("14:55"),
    prompt: { consumed: [key, otherKey], refused: [key], pending: { key: otherKey, title: "Product sync", meetingStart: at("15:00"), openedAt: at("15:00"), mode: "manual" as const } },
  }
  const screen = calendarScreenOf(calendar, clock, at("15:05"))
  expect(screen.selectedCalendarIds).toEqual(["work"])
  expect(screen.meetings[0]).toMatchObject({ key, title: "Product sync", spanLabel: "12:00 – 13:00", when: "happening", skipped: true } satisfies Partial<MeetingBand>)
  expect(screen.prompt).toMatchObject({ key: otherKey, mode: "manual", remainingSeconds: null, calendarStale: false })
  expect(screen.freshness.ageMinutes).toBe(10)
  expect(calendarSourceOf(calendar, screen)).toEqual(["Calendar"])
})

test("an older snapshot is marked stale while its accepted meeting remains visible", () => {
  const screen = calendarScreenOf({ ...EMPTY_CALENDAR, selectedCalendarIds: ["work"], occurrences: [meeting()], syncedAt: at("14:00") }, clock, at("15:05"))
  expect(screen.meetings[0]?.when).toBe("happening")
  expect(screen.meetings[0]).toMatchObject({ calendarStale: true, calendarAgeMinutes: 65 })
  expect(screen.freshness).toMatchObject({ stale: true, ageMinutes: 65 })
  expect(calendarSourceOf({ ...EMPTY_CALENDAR, selectedCalendarIds: ["work"] }, screen)).toEqual(["Calendar 65m old"])
  expect(calendarSourceOf(EMPTY_CALENDAR, screen)).toEqual([])
})
