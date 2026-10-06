import { describe, expect, test } from "bun:test"

import { decodeState, EMPTY_STATE, encodeState } from "../memory"
import { calendarEventKindOf, eligibleCalendarEvents, eligibleMeetings, occurrenceKeyOf, type CalendarAllDayEvent, type CalendarOccurrence } from "./occurrence"
import { EMPTY_CALENDAR, receiveCalendarSnapshot, selectCalendars, stepCalendar } from "./state"

const at = (time: string): number => Date.parse(`2026-09-23T${time}Z`)
const meeting = (changes: Partial<CalendarOccurrence> = {}): CalendarOccurrence => ({
  calendarId: "work", eventId: "event-1", uid: "shared-uid", originalStart: at("12:00:00"),
  start: at("12:00:00"), end: at("13:00:00"), title: "Product sync", response: "accepted",
  organizer: false, allDay: false, cancelled: false, updatedAt: at("11:00:00"), ...changes,
})
const prepared = () => receiveCalendarSnapshot(selectCalendars(EMPTY_CALENDAR, ["work"]), [meeting({ evidence: { otherAttendees: true } })], at("11:59:50"))
const allDay: CalendarAllDayEvent = { calendarId: "work", eventId: "away", uid: "away-uid", originalStartDate: "2026-09-23", startDate: "2026-09-23", endDate: "2026-09-25", title: "Conference", response: "accepted", organizer: false, cancelled: false, updatedAt: at("11:00:00") }
const restored = (calendar: typeof EMPTY_CALENDAR) => decodeState(JSON.parse(JSON.stringify(encodeState({ ...EMPTY_STATE, calendar })))).calendar

describe("durable Day calendar", () => {
  test("legacy unknown events survive restart as occupancy and never open a meeting prompt", () => {
    const calendar = receiveCalendarSnapshot(selectCalendars(EMPTY_CALENDAR, ["work"]), [meeting()], at("11:59:50"))
    const recovered = restored(calendar)
    expect(recovered.occurrences).toEqual([meeting()])
    expect(recovered.occurrences[0]).not.toHaveProperty("evidence")
    expect(eligibleCalendarEvents(recovered.occurrences, ["work"], [])).toEqual([meeting()])
    expect(eligibleMeetings(recovered.occurrences, ["work"], [])).toEqual([])
    const started = stepCalendar(recovered, { now: at("12:00:00"), afkOn: false })
    expect(started.prompt).toBeNull()
    expect(started.requestAfkOn).toBeUndefined()
    expect(started.calendar.prompt.consumed).toEqual([])
  })

  test("normalized evidence survives restart for timed and all-day events", () => {
    const events = [
      meeting({ uid: "meeting", evidence: { eventType: "default", otherAttendees: true, conferencePresent: false } }),
      meeting({ uid: "personal", evidence: { eventType: "focusTime", otherAttendees: true, conferencePresent: true } }),
      meeting({ uid: "unknown", evidence: { eventType: "unknown", otherAttendees: false } }),
    ]
    const dateEvent = { ...allDay, evidence: { eventType: "outOfOffice" as const, conferencePresent: true } }
    const calendar = receiveCalendarSnapshot(selectCalendars(EMPTY_CALENDAR, ["work"]), events, at("11:59:50"), [dateEvent])
    const recovered = restored(calendar)
    expect(recovered).toEqual(calendar)
    expect(recovered.occurrences.map(calendarEventKindOf)).toEqual(["meeting", "personal", "unknown"])
    expect(recovered.allDay.map(calendarEventKindOf)).toEqual(["personal"])
    expect(eligibleCalendarEvents(recovered.occurrences, ["work"], [])).toHaveLength(3)
    expect(eligibleMeetings(recovered.occurrences, ["work"], []).map((event) => event.uid)).toEqual(["meeting"])
  })

  test.each([{}, null, { otherAttendees: "yes" }, { conferencePresent: 1 }, { eventType: "not-a-provider-type" }, { otherAttendees: true, attendees: [] }])("malformed or raw provider evidence is refused on read: %j", (evidence) => {
    const file = encodeState({ ...EMPTY_STATE, calendar: receiveCalendarSnapshot(selectCalendars(EMPTY_CALENDAR, ["work"]), [meeting()], at("11:59:50"), [allDay]) })
    expect(() => decodeState({ ...file, calendar: { ...file.calendar, occurrences: [{ ...file.calendar.occurrences[0]!, evidence }] } })).toThrow("A calendar occurrence in day.json is not one")
    expect(() => decodeState({ ...file, calendar: { ...file.calendar, allDay: [{ ...file.calendar.allDay[0]!, evidence }] } })).toThrow("A calendar occurrence in day.json is not one")
  })

  test("all-day dates survive restart without becoming a meeting or AFK start", () => {
    const calendar = receiveCalendarSnapshot(selectCalendars(EMPTY_CALENDAR, ["work"]), [], at("11:59:50"), [allDay])
    expect(restored(calendar).allDay).toEqual([allDay])
    expect(stepCalendar(calendar, { now: at("12:00:00"), afkOn: false }).prompt).toBeNull()
    const encoded = encodeState({ ...EMPTY_STATE, calendar })
    const older = { ...encoded, calendar: { ...encoded.calendar, allDay: undefined } }
    expect(decodeState(older).calendar.allDay).toEqual([])
  })
  test("a repeated sync keeps one latest copy per calendar occurrence and preserves consumed starts", () => {
    const moved = meeting({ title: "Moved sync", start: at("14:00:00"), end: at("15:00:00"), updatedAt: at("11:30:00") })
    const shared = meeting({ calendarId: "personal", eventId: "copy-1", updatedAt: at("11:10:00") })
    const selected = selectCalendars({ ...EMPTY_CALENDAR, prompt: { consumed: [occurrenceKeyOf(meeting())], refused: [] } }, ["work", "personal", "work"])
    const first = receiveCalendarSnapshot(selected, [meeting(), moved, shared], at("11:50:00"))
    expect(first.occurrences).toHaveLength(2)
    expect(eligibleCalendarEvents(first.occurrences, first.selectedCalendarIds, [])).toHaveLength(1)
    const started = stepCalendar(first, { now: at("14:00:00"), afkOn: false }).calendar
    const repeated = receiveCalendarSnapshot(started, [shared, moved, meeting(), moved], at("14:00:01"))
    expect(repeated.occurrences).toHaveLength(2)
    expect(repeated.prompt.consumed).toEqual([occurrenceKeyOf(meeting())])
    expect(restored(repeated)).toEqual(repeated)
    expect(receiveCalendarSnapshot(repeated, [meeting()], at("11:00:00"))).toBe(repeated)
  })

  test("a cancellation tombstone survives a restart and hides the old copy", () => {
    const cancelled = meeting({ cancelled: true, updatedAt: at("11:40:00") })
    const next = receiveCalendarSnapshot(selectCalendars(EMPTY_CALENDAR, ["work"]), [meeting(), cancelled], at("11:50:00"))
    expect(next.occurrences).toEqual([cancelled])
    const recovered = restored(next)
    expect(recovered.occurrences).toEqual([cancelled])
    expect(eligibleCalendarEvents(recovered.occurrences, recovered.selectedCalendarIds, [])).toEqual([])
  })

  test("reconnect after a missed countdown keeps AFK off and a manual choice across repeat ticks", () => {
    const started = stepCalendar(prepared(), { now: at("12:00:00"), afkOn: false })
    expect(started.prompt).toMatchObject({ mode: "countdown", remainingSeconds: 18 })
    const recoveredState = decodeState(JSON.parse(JSON.stringify(encodeState({ ...EMPTY_STATE, calendar: started.calendar }))))
    expect(recoveredState.afk).toEqual([])
    const recovered = recoveredState.calendar
    const late = stepCalendar(recovered, { now: at("12:00:19"), afkOn: false })
    expect(late.requestAfkOn).toBeUndefined()
    expect(late.prompt).toMatchObject({ mode: "manual", remainingSeconds: null })
    expect(restored(late.calendar).prompt.pending?.mode).toBe("manual")
    expect(stepCalendar(late.calendar, { now: at("12:05:00"), afkOn: false }).requestAfkOn).toBeUndefined()
    expect(stepCalendar(late.calendar, { now: at("12:05:00"), afkOn: false }).prompt?.mode).toBe("manual")
  })

  test("same-day recovery before the deadline keeps the remaining countdown and one consumed start", () => {
    const started = stepCalendar(prepared(), { now: at("12:00:00"), afkOn: false })
    const recovered = restored(started.calendar)
    const resumed = stepCalendar(recovered, { now: at("12:00:10"), afkOn: false })
    expect(resumed.prompt).toMatchObject({ mode: "countdown", remainingSeconds: 8 })
    expect(resumed.calendar.prompt.consumed).toEqual([occurrenceKeyOf(meeting())])
    const expired = stepCalendar(resumed.calendar, { now: at("12:00:18"), afkOn: false, action: { kind: "expire", key: occurrenceKeyOf(meeting()), expiresAt: at("12:00:18") } })
    expect(expired.requestAfkOn).toMatchObject({ occurrence: occurrenceKeyOf(meeting()), at: at("12:00:18") })
    expect(stepCalendar(expired.calendar, { now: at("12:00:19"), afkOn: true }).requestAfkOn).toBeUndefined()
  })

  test("invalid calendar instants and prompt marks are refused on read", () => {
    const file = encodeState({ ...EMPTY_STATE, calendar: prepared() })
    expect(() => decodeState({ ...file, calendar: { ...file.calendar, occurrences: [{ ...file.calendar.occurrences[0]!, start: "12:00" }] } })).toThrow("A calendar occurrence in day.json is not one")
    expect(() => decodeState({ ...file, calendar: { ...file.calendar, prompt: { consumed: ["not-an-occurrence"], refused: [] } } })).toThrow("Day's calendar prompt in day.json is not one")
    expect(() => decodeState({ ...file, calendar: { ...file.calendar, prompt: { consumed: [occurrenceKeyOf(meeting()), occurrenceKeyOf(meeting())], refused: [] } } })).toThrow("Day's calendar prompt in day.json is not one")
  })
})
