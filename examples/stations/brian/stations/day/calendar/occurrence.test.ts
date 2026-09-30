import { describe, expect, test } from "bun:test"

import { calendarFreshness, eligibleMeetings, occurrenceKeyOf, type CalendarOccurrence } from "./occurrence"

const at = (time: string): number => Date.parse(`2026-09-21T${time}:00Z`)
const meeting = (changes: Partial<CalendarOccurrence> = {}): CalendarOccurrence => ({
  calendarId: "work", eventId: "event-a", uid: "shared-uid", originalStart: at("12:00"),
  start: at("12:00"), end: at("13:00"), title: "Product sync", response: "accepted",
  organizer: false, allDay: false, cancelled: false, updatedAt: at("09:00"), ...changes,
})

describe("calendar occurrence identity and eligibility", () => {
  test("recurrences use UID plus original start, and a moved occurrence keeps its identity", () => {
    const first = meeting()
    expect(occurrenceKeyOf(first)).toBe(occurrenceKeyOf(meeting({ start: at("14:00"), end: at("15:00") })))
    expect(occurrenceKeyOf(first)).not.toBe(occurrenceKeyOf(meeting({ originalStart: at("13:00") })))
    expect(occurrenceKeyOf(first)).not.toBe(occurrenceKeyOf(meeting({ uid: "another" })))
    expect(occurrenceKeyOf({ uid: "a:b", originalStart: 1 })).not.toBe(occurrenceKeyOf({ uid: "a", originalStart: 2 }))
  })

  test("selected, accepted or organized timed meetings appear once in stable order", () => {
    const duplicate = meeting({ calendarId: "personal", eventId: "event-copy", updatedAt: at("08:00") })
    const organizer = meeting({ uid: "organized", eventId: "event-b", start: at("10:00"), end: at("11:00"), originalStart: at("10:00"), response: "needsAction", organizer: true })
    const rows = [meeting(), duplicate, organizer]
    const expected = [organizer, meeting()]
    expect(eligibleMeetings(rows, ["work", "personal"], [])).toEqual(expected)
    expect(eligibleMeetings([...rows].reverse(), ["personal", "work"], [])).toEqual(expected)
  })

  test("declined, unaccepted, all-day, cancelled, unselected and skipped occurrences are excluded", () => {
    const accepted = meeting()
    const variants = [
      meeting({ uid: "declined", response: "declined" }),
      meeting({ uid: "declined-organizer", response: "declined", organizer: true }),
      meeting({ uid: "unaccepted", response: "tentative" }),
      meeting({ uid: "all-day", allDay: true }),
      meeting({ uid: "cancelled", cancelled: true }),
      meeting({ uid: "unselected", calendarId: "other" }),
      meeting({ uid: "invalid-span", end: at("11:00") }),
      meeting({ uid: "skipped" }),
    ]
    expect(eligibleMeetings([accepted, ...variants], ["work"], [occurrenceKeyOf(variants.at(-1)!)] )).toEqual([accepted])
  })

  test("a later duplicate wins independent of input order, while a cancellation tombstone hides it", () => {
    const old = meeting({ title: "Old time" })
    const moved = meeting({ title: "New time", start: at("14:00"), end: at("15:00"), updatedAt: at("10:00") })
    expect(eligibleMeetings([old, moved], ["work"], [])).toEqual([moved])
    expect(eligibleMeetings([moved, old], ["work"], [])).toEqual([moved])
    const cancelled = meeting({ cancelled: true, updatedAt: at("11:00") })
    expect(eligibleMeetings([old, cancelled], ["work"], [])).toEqual([])
  })
})

describe("calendar freshness", () => {
  test("only data older than thirty minutes is stale; unknown sync is stale and never hides meetings", () => {
    const now = at("12:31")
    expect(calendarFreshness(at("12:01"), now)).toEqual({ syncedAt: at("12:01"), ageMinutes: 30, stale: false })
    expect(calendarFreshness(at("12:00"), now)).toEqual({ syncedAt: at("12:00"), ageMinutes: 31, stale: true })
    expect(calendarFreshness(null, now)).toEqual({ syncedAt: null, ageMinutes: null, stale: true })
    expect(calendarFreshness(at("12:32"), now)).toEqual({ syncedAt: at("12:32"), ageMinutes: 0, stale: false })
  })
})
