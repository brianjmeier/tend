
import { describe, expect, test } from "bun:test"

import type { CalendarOccurrence } from "./calendar/occurrence"
import type { Standing } from "./lib/delegate-requests"
import { alwaysAsked, askFirst, askRead, automate, drawnMeetingsOf, dueAutomaticOf, endedOf, heardReads, isReaderOf, keptReads, meetingRowsOf, NO_MEETINGS, readIdOf, type MeetingRowInputs } from "./meeting-transcripts"
import type { Hop } from "./presentation"
import { planningClockOf } from "./time"

const HOUR = 3_600_000
const clock = planningClockOf({ zone: "Europe/Madrid" })
const at = (time: string): number => Date.parse(`2026-10-01T${time}:00+02:00`)
const IDS = { day: "day", backlog: "backlog", workers: "workers" }

const occurrence = (changes: Partial<CalendarOccurrence> = {}): CalendarOccurrence => ({
  calendarId: "work", eventId: "sync1", uid: "sync@google.com", originalStart: at("10:00"), start: at("10:00"), end: at("10:30"), title: "Platform sync",
  response: "accepted", organizer: false, allDay: false, cancelled: false, evidence: { otherAttendees: true }, updatedAt: at("08:00"), ...changes,
})
const WEEKLY = occurrence({ eventId: "weekly_20261001T080000Z", uid: "weekly@google.com", title: "Team weekly", start: at("11:00"), end: at("12:00"), originalStart: at("11:00") })
const calendarOf = (occurrences: CalendarOccurrence[]) => ({ occurrences, selectedCalendarIds: ["work"] })

const talkToDay = (compose: string): Hop => ({ label: "Ask Day about this", to: { kind: "day" }, compose })
const inputs = (over: Partial<MeetingRowInputs> = {}): MeetingRowInputs => ({
  ended: endedOf(calendarOf([occurrence(), WEEKLY]), at("12:30")), record: NO_MEETINGS, station: { id: "day", title: "Day", icon: "sun" }, clock, talkToDay, ...over,
})

describe("which meetings ended", () => {
  test("unknown and personal calendar occupancy never offers a transcript reader", () => {
    const events = [
      occurrence({ uid: "historical", evidence: undefined }),
      occurrence({ uid: "self-only", evidence: { otherAttendees: false, conferencePresent: false } }),
      occurrence({ uid: "personal", evidence: { eventType: "outOfOffice", otherAttendees: true, conferencePresent: true } }),
    ]
    expect(endedOf(calendarOf(events), at("12:30"))).toEqual([])
    expect(meetingRowsOf(inputs({ ended: endedOf(calendarOf(events), at("12:30")) }))).toEqual([])
  })

  test("Brian's own meetings that ended in the last day, each knowing whether it recurs; declined ones and others' calendars are not his", () => {
    const ended = endedOf(calendarOf([occurrence(), WEEKLY, occurrence({ uid: "declined", response: "declined" }), occurrence({ uid: "other", calendarId: "else" })]), at("12:30"))
    expect(ended.map((meeting) => [meeting.title, meeting.isRecurring])).toEqual([["Platform sync", false], ["Team weekly", true]])
    expect(endedOf(calendarOf([occurrence()]), at("10:15"))).toEqual([])
    expect(endedOf(calendarOf([occurrence()]), at("10:30") + 25 * HOUR)).toEqual([])
  })
})

describe("suggest first, never automatic by default", () => {
  test("each meeting that ended is a row in Day's group asking to check its transcript, Check transcript its lead, Talk to Day its hop", () => {
    const rows = meetingRowsOf(inputs())
    expect(rows).toHaveLength(2)
    const [row] = rows
    expect(row).toMatchObject({
      id: `meeting-suggest:${readIdOf(inputs().ended[0]!)}`, station: { title: "Day" }, title: "Check the transcript of Platform sync?", word: "Meeting ended", headline: "10:00–10:30",
      target: readIdOf(inputs().ended[0]!), lead: { action: "checkTranscript", label: "Check transcript", icon: "file" }, canDismiss: true, canSnooze: true, isBlocked: false, at: at("10:30"),
    })
    expect(row!.hop.lead).toEqual(talkToDay('About the meeting "Platform sync" (10:00–10:30): '))
  })

  test("Brian's yes asks Workers for a reader, a conversation briefed with the shared brief and wearing the meeting; the suggestion leaves; asking again is refused", () => {
    const [sync] = inputs().ended
    const asked = askRead(NO_MEETINGS, sync!, at("12:31"), false, IDS)
    expect(asked.opening.id).toBe(readIdOf(sync!))
    expect(asked.opening.delegation).toMatchObject({ role: "frontline", refs: [{ kind: "meeting", id: "Platform sync" }], workspace: { mode: "conversation" } })
    expect(asked.opening.delegation.goal).toContain("actions.workers.addMonitor")
    expect(asked.opening.delegation.goal).toContain("From Platform sync:")
    expect(meetingRowsOf(inputs({ record: asked.record })).map((row) => row.title)).toEqual(["Check the transcript of Team weekly?"])
    expect(() => askRead(asked.record, sync!, at("12:32"), false, IDS)).toThrow("Day already asked for the transcript of Platform sync.")
  })
})

describe("the reader Workers starts", () => {
  const [sync] = inputs().ended
  const asked = askRead(NO_MEETINGS, sync!, at("12:31"), false, IDS)
  const launched: Standing = { state: "launched", id: asked.opening.id, slot: "slot-r", entry: null }

  test("a launched reader marks the read started, a refusal is a row Brian checks again from, and each answered request is forgotten", () => {
    const started = heardReads(asked.record, [launched], at("12:32"), IDS)
    expect(started.record.reads[0]).toMatchObject({ state: "started" })
    expect(started.answered).toEqual([asked.opening.id])
    const refused = heardReads(asked.record, [{ state: "refused", id: asked.opening.id, refusal: "No program." }], at("12:32"), IDS)
    const row = meetingRowsOf(inputs({ record: refused.record })).find((each) => each.word === "Not read")!
    expect(row).toMatchObject({ title: "Platform sync", headline: "No program.", lead: { action: "checkTranscript" }, target: asked.opening.id })
    expect(askRead(refused.record, sync!, at("12:40"), false, IDS).record.reads[0]).toMatchObject({ state: "asked" })
  })

  test("an ask the daemon no longer holds is opened again under its id; one still pending is left", () => {
    expect(heardReads(asked.record, [], at("12:32"), IDS).again.map((opening) => opening.id)).toEqual([asked.opening.id])
    expect(heardReads(asked.record, [{ state: "pending", id: asked.opening.id }], at("12:32"), IDS).again).toEqual([])
  })

  test("the reader is the session Workers seats for Day's request; no other worker is", () => {
    const seats = [{ slot: "slot-r", sessionId: "s-reader", requestId: asked.opening.id }, { slot: "slot-b", sessionId: "s-block", requestId: "start-1" }]
    expect(isReaderOf(asked.record, seats, "s-reader")).toBe(true)
    expect(isReaderOf(asked.record, seats, "s-block")).toBe(false)
  })

  test("reads of meetings past a week are let go", () => {
    expect(keptReads(asked.record, at("10:30") + 8 * 24 * HOUR).reads).toEqual([])
    expect(keptReads(asked.record, at("12:40")).reads).toHaveLength(1)
  })
})

describe("recurring meetings: do this automatically for all of them?", () => {
  const weekly = inputs().ended[1]!
  const asked = askRead(NO_MEETINGS, weekly, at("12:31"), false, IDS)

  test("checking a recurring meeting asks, a row of its own with Always as its lead; a one-off never asks", () => {
    const row = meetingRowsOf(inputs({ record: asked.record })).find((each) => each.id.startsWith("meeting-always:"))!
    expect(row).toMatchObject({ title: "Do you want me to do this automatically for all Team weekly?", word: "Recurring", lead: { action: "automateMeeting", label: "Always", icon: "refresh" }, target: asked.opening.id, canDismiss: true })
    const oneOff = askRead(NO_MEETINGS, inputs().ended[0]!, at("12:31"), false, IDS)
    expect(meetingRowsOf(inputs({ record: oneOff.record })).filter((each) => each.id.startsWith("meeting-always:"))).toEqual([])
  })

  test("a yes is a per-meeting setting: the question leaves, Day's settings list it, Ask first takes it back", () => {
    const automated = automate(asked.record, asked.opening.id, at("12:35"))
    expect(automated.automatic).toEqual([{ series: "weekly@google.com", title: "Team weekly", at: at("12:35") }])
    expect(alwaysAsked(automated)).toEqual([])
    expect(drawnMeetingsOf(automated)).toEqual({ automatic: [{ series: "weekly@google.com", title: "Team weekly", press: { action: "askFirstMeeting", label: "Ask first", icon: "x" } }] })
    expect(askFirst(automated, "weekly@google.com").automatic).toEqual([])
    expect(() => automate(NO_MEETINGS, "nothing", at("12:35"))).toThrow("Day holds no read of that meeting.")
  })

  test("a meeting set so is read when it ends, with no suggestion; one that ended before the yes is not", () => {
    const automated = automate(asked.record, asked.opening.id, at("12:35"))
    const next = occurrence({ eventId: "weekly_20261008T080000Z", uid: "weekly@google.com", title: "Team weekly", start: at("13:00"), end: at("14:00"), originalStart: at("13:00") })
    const ended = endedOf(calendarOf([occurrence(), WEEKLY, next]), at("14:05"))
    expect(dueAutomaticOf(automated, ended).map((meeting) => meeting.start)).toEqual([at("13:00")])
    expect(meetingRowsOf(inputs({ ended, record: automated })).map((row) => row.title)).toEqual(["Check the transcript of Platform sync?"])
    const read = askRead(automated, dueAutomaticOf(automated, ended)[0]!, at("14:05"), true, IDS)
    expect(meetingRowsOf(inputs({ ended, record: read.record })).filter((row) => row.id.startsWith("meeting-always:"))).toEqual([])
  })
})
