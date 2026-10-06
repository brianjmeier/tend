import { describe, expect, test } from "bun:test"

import { occurrenceKeyOf, type CalendarOccurrence } from "./occurrence"
import { EMPTY_PROMPT_STATE, stepMeetingPrompt } from "./prompt"

const at = (time: string): number => Date.parse(`2026-09-21T${time}Z`)
const meeting = (changes: Partial<CalendarOccurrence> = {}): CalendarOccurrence => ({
  calendarId: "work", eventId: "event-a", uid: "shared-uid", originalStart: at("12:00:00"),
  start: at("12:00:00"), end: at("13:00:00"), title: "Product sync", response: "accepted",
  organizer: false, allDay: false, cancelled: false, evidence: { otherAttendees: true }, updatedAt: at("11:00:00"), ...changes,
})
const input = (now: number, occurrences: readonly CalendarOccurrence[] = [meeting()]) => ({ now, occurrences, selectedCalendarIds: ["work"], syncedAt: at("11:59:00"), afkOn: false })

describe("meeting-start prompt", () => {
  test("unknown and personal occupancy never requests meeting consent", () => {
    const events = [
      meeting({ uid: "legacy", evidence: undefined }),
      meeting({ uid: "self-only", evidence: { otherAttendees: false, conferencePresent: false } }),
      meeting({ uid: "focus", evidence: { eventType: "focusTime", otherAttendees: true, conferencePresent: true } }),
    ]
    const started = stepMeetingPrompt(EMPTY_PROMPT_STATE, input(at("12:00:00"), events))
    expect(started.prompt).toBeNull()
    expect(started.requestAfkOn).toBeUndefined()
    expect(started.state.consumed).toEqual([])
    expect(() => stepMeetingPrompt(started.state, { ...input(at("12:00:05"), events), action: { kind: "take-over-now", key: occurrenceKeyOf(events[0]!) } })).toThrow("no longer available")
  })

  test("opens once at start, counts down 18 seconds, then requests AFK on with its occurrence", () => {
    const before = stepMeetingPrompt(EMPTY_PROMPT_STATE, input(at("11:59:59")))
    expect(before.prompt).toBeNull()
    const start = stepMeetingPrompt(before.state, input(at("12:00:00")))
    expect(start.prompt).toMatchObject({ key: occurrenceKeyOf(meeting()), title: "Product sync", remainingSeconds: 18 })
    expect(start.requestAfkOn).toBeUndefined()
    expect(stepMeetingPrompt(start.state, input(at("12:00:17"))).prompt?.remainingSeconds).toBe(1)
    const expired = stepMeetingPrompt(start.state, { ...input(at("12:00:18")), action: { kind: "expire", key: occurrenceKeyOf(meeting()), expiresAt: at("12:00:18") } })
    expect(expired.prompt).toBeNull()
    expect(expired.requestAfkOn).toEqual({ occurrence: occurrenceKeyOf(meeting()), at: at("12:00:18"), calendarStale: false })
    expect(stepMeetingPrompt(expired.state, input(at("12:00:19"))).requestAfkOn).toBeUndefined()
  })

  test("late discovery presents a manual choice without retroactive consent, including on repeat ticks", () => {
    const discovered = stepMeetingPrompt(EMPTY_PROMPT_STATE, input(at("12:00:19")))
    expect(discovered.requestAfkOn).toBeUndefined()
    expect(discovered.prompt).toMatchObject({ key: occurrenceKeyOf(meeting()), mode: "manual", remainingSeconds: null })
    expect(discovered.prompt).not.toHaveProperty("expiresAt")
    const repeated = stepMeetingPrompt(discovered.state, input(at("12:06:00")))
    expect(repeated.requestAfkOn).toBeUndefined()
    expect(repeated.prompt).toMatchObject({ key: occurrenceKeyOf(meeting()), mode: "manual", remainingSeconds: null })
    const staleExpiry = stepMeetingPrompt(repeated.state, { ...input(at("12:06:01")), action: { kind: "expire", key: occurrenceKeyOf(meeting()), expiresAt: at("12:00:18") } })
    expect(staleExpiry.requestAfkOn).toBeUndefined()
    expect(staleExpiry.prompt?.mode).toBe("manual")
  })

  test("a timed prompt found after reconnect becomes manual, and a stale timer cannot consent", () => {
    const started = stepMeetingPrompt(EMPTY_PROMPT_STATE, input(at("12:00:00")))
    const reconnected = stepMeetingPrompt(started.state, input(at("12:00:19")))
    expect(reconnected.requestAfkOn).toBeUndefined()
    expect(reconnected.prompt).toMatchObject({ key: occurrenceKeyOf(meeting()), mode: "manual", remainingSeconds: null })
    const staleExpiry = stepMeetingPrompt(reconnected.state, { ...input(at("12:00:20")), action: { kind: "expire", key: occurrenceKeyOf(meeting()), expiresAt: at("12:00:18") } })
    expect(staleExpiry.requestAfkOn).toBeUndefined()
    expect(staleExpiry.prompt?.mode).toBe("manual")
  })

  test("late manual prompt accepts Take over now or Not now and stays consumed", () => {
    const discovered = stepMeetingPrompt(EMPTY_PROMPT_STATE, input(at("12:00:19")))
    const accepted = stepMeetingPrompt(discovered.state, { ...input(at("12:00:20")), action: { kind: "take-over-now" } })
    expect(accepted.requestAfkOn).toEqual({ occurrence: occurrenceKeyOf(meeting()), at: at("12:00:20"), calendarStale: false })
    expect(stepMeetingPrompt(accepted.state, input(at("12:00:21"))).prompt).toBeNull()
    const refused = stepMeetingPrompt(discovered.state, { ...input(at("12:00:20")), action: { kind: "not-now" } })
    expect(refused.requestAfkOn).toBeUndefined()
    expect(refused.state.refused).toEqual([occurrenceKeyOf(meeting())])
    expect(stepMeetingPrompt(refused.state, input(at("12:06:00"))).prompt).toBeNull()
  })

  test("Not now or Skip at the expiry instant wins over cached consent", () => {
    const started = stepMeetingPrompt(EMPTY_PROMPT_STATE, input(at("12:00:00")))
    const refused = stepMeetingPrompt(started.state, { ...input(at("12:00:18")), action: { kind: "not-now" } })
    expect(refused.requestAfkOn).toBeUndefined()
    expect(refused.state.refused).toEqual([occurrenceKeyOf(meeting())])
    expect(stepMeetingPrompt(refused.state, input(at("12:00:19"))).requestAfkOn).toBeUndefined()

    const skipped = stepMeetingPrompt(started.state, { ...input(at("12:00:18")), action: { kind: "skip", key: occurrenceKeyOf(meeting()) } })
    expect(skipped.requestAfkOn).toBeUndefined()
    expect(skipped.state.refused).toEqual([occurrenceKeyOf(meeting())])
  })

  test("Skip in advance suppresses the start; an explicit Take over now uses the same consent request", () => {
    const skipped = stepMeetingPrompt(EMPTY_PROMPT_STATE, { ...input(at("11:55:00")), action: { kind: "skip", key: occurrenceKeyOf(meeting()) } })
    expect(stepMeetingPrompt(skipped.state, input(at("12:00:00"))).prompt).toBeNull()

    const opened = stepMeetingPrompt(EMPTY_PROMPT_STATE, { ...input(at("12:00:00")), countdownSeconds: 24 })
    expect(opened.prompt?.remainingSeconds).toBe(24)
    const pressed = stepMeetingPrompt(opened.state, { ...input(at("12:00:03")), action: { kind: "take-over-now" } })
    expect(pressed.requestAfkOn).toEqual({ occurrence: occurrenceKeyOf(meeting()), at: at("12:00:03"), calendarStale: false })
  })

  test("Back cancels cached consent; an active AFK window never ends at a meeting edge", () => {
    const started = stepMeetingPrompt(EMPTY_PROMPT_STATE, input(at("12:00:00")))
    const backed = stepMeetingPrompt(started.state, { ...input(at("12:00:18")), action: { kind: "back" } })
    expect(backed.requestAfkOn).toBeUndefined()
    expect(backed.prompt).toBeNull()
    const afterMeeting = stepMeetingPrompt(backed.state, { ...input(at("13:01:00")), afkOn: true })
    expect(afterMeeting.requestAfkOn).toBeUndefined()
    expect("requestAfkOff" in afterMeeting).toBe(false)
  })

  test("repeat sync does not reopen; a moved or cancelled pending occurrence cannot grant consent", () => {
    const started = stepMeetingPrompt(EMPTY_PROMPT_STATE, input(at("12:00:00")))
    const repeated = stepMeetingPrompt(started.state, input(at("12:00:01"), [meeting({ eventId: "new provider id" })]))
    expect(repeated.prompt?.remainingSeconds).toBe(17)
    const moved = stepMeetingPrompt(started.state, input(at("12:00:18"), [meeting({ start: at("14:00:00"), end: at("15:00:00") })]))
    expect(moved.requestAfkOn).toBeUndefined()
    const cancelled = stepMeetingPrompt(started.state, input(at("12:00:18"), [meeting({ cancelled: true })]))
    expect(cancelled.requestAfkOn).toBeUndefined()
  })

  test("overlapping starts yield one prompt; meeting overrun and later Back do not restart it", () => {
    const second = meeting({ uid: "second", eventId: "event-b", originalStart: at("12:00:00"), end: at("14:00:00") })
    const first = stepMeetingPrompt(EMPTY_PROMPT_STATE, input(at("12:00:00"), [second, meeting()]))
    expect(first.prompt?.key).toBe(occurrenceKeyOf(second))
    expect(first.state.consumed).toHaveLength(2)
    const on = stepMeetingPrompt(first.state, { ...input(at("12:00:18"), [second, meeting()]), afkOn: true })
    expect(on.prompt).toBeNull()
    expect(on.requestAfkOn).toBeUndefined()
    const backAfterOverrun = stepMeetingPrompt(on.state, input(at("13:30:00"), [second, meeting()]))
    expect(backAfterOverrun.prompt).toBeNull()
    expect(backAfterOverrun.requestAfkOn).toBeUndefined()
  })

  test("Not now declines all simultaneous active starts that one prompt represented", () => {
    const second = meeting({ uid: "second", eventId: "event-b", originalStart: at("12:00:00"), end: at("14:00:00") })
    const started = stepMeetingPrompt(EMPTY_PROMPT_STATE, input(at("12:00:00"), [meeting(), second]))
    const declined = stepMeetingPrompt(started.state, { ...input(at("12:00:05"), [meeting(), second]), action: { kind: "not-now" } })
    expect(declined.prompt).toBeNull()
    expect(declined.state.refused).toEqual([occurrenceKeyOf(meeting()), occurrenceKeyOf(second)].sort())
  })

  test("Take over from a meeting row names that meeting even when another prompt is open", () => {
    const second = meeting({ uid: "second", eventId: "event-b", originalStart: at("12:00:00"), end: at("14:00:00") })
    const started = stepMeetingPrompt(EMPTY_PROMPT_STATE, input(at("12:00:00"), [meeting(), second]))
    const chosen = stepMeetingPrompt(started.state, { ...input(at("12:00:05"), [meeting(), second]), action: { kind: "take-over-now", key: occurrenceKeyOf(second) } })
    expect(chosen.requestAfkOn?.occurrence).toBe(occurrenceKeyOf(second))
    expect(chosen.prompt).toBeNull()
    expect(() => stepMeetingPrompt(started.state, { ...input(at("12:00:05"), [meeting(), second]), action: { kind: "take-over-now", key: "not-a-meeting" } })).toThrow("no longer available")
  })

  test("stale calendar still prompts and stamps stale at consent time", () => {
    const started = stepMeetingPrompt(EMPTY_PROMPT_STATE, { ...input(at("12:00:00")), syncedAt: at("11:20:00") })
    const expired = stepMeetingPrompt(started.state, { ...input(at("12:00:18")), syncedAt: at("11:20:00"), action: { kind: "expire", key: occurrenceKeyOf(meeting()), expiresAt: at("12:00:18") } })
    expect(expired.requestAfkOn?.calendarStale).toBe(true)
  })
})
