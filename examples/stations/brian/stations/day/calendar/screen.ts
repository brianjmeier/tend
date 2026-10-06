
import { allDayEventsOn, calendarEventKindOf, calendarFreshness, eligibleCalendarEvents, occurrenceKeyOf, type CalendarEventKind, type CalendarOccurrence } from "./occurrence"
import type { CalendarMemory } from "./state"
import type { Instant, PlanningClock } from "../time"

export type MeetingBand = {
  key: string
  title: string
  calendarId: string
  span: { start: Instant; end: Instant }
  spanLabel: string
  when: "upcoming" | "happening" | "past"
  skipped: boolean
  calendarStale: boolean
  calendarAgeMinutes: number | null
  kind?: CalendarEventKind
}

export type MeetingPromptDraw = { key: string; title: string; calendarStale: boolean } & (
  | { mode: "countdown"; ms: number; leftMs: number }
  | { mode: "manual" }
)

export type CalendarScreen = {
  selectedCalendarIds: readonly string[]
  allDay: { key: string; title: string }[]
  meetings: MeetingBand[]
  prompt: MeetingPromptDraw | null
  freshness: { syncedAt: Instant | null; ageMinutes: number | null; stale: boolean }
}

export const NO_CALENDAR_SCREEN: CalendarScreen = {
  selectedCalendarIds: [], allDay: [], meetings: [], prompt: null, freshness: { syncedAt: null, ageMinutes: null, stale: true },
}

export const calendarSourceOf = (calendar: CalendarMemory, screen: CalendarScreen): string[] => {
  if (calendar.selectedCalendarIds.length === 0) return []
  if (screen.freshness.syncedAt === null) return ["Calendar not synced"]
  if (screen.freshness.stale) return [`Calendar ${screen.freshness.ageMinutes}m old`]
  return ["Calendar"]
}

const whenOf = (start: Instant, end: Instant, now: Instant): MeetingBand["when"] =>
  now < start ? "upcoming" : now >= end ? "past" : "happening"

const meetingBand = (clock: PlanningClock, now: Instant, skipped: ReadonlySet<string>, freshness: CalendarScreen["freshness"]) => (event: CalendarOccurrence): MeetingBand => ({
  key: occurrenceKeyOf(event), title: event.title, calendarId: event.calendarId,
  span: { start: event.start, end: event.end },
  spanLabel: `${clock.timeOf(event.start)} – ${clock.timeOf(event.end)}`,
  when: whenOf(event.start, event.end, now), skipped: skipped.has(occurrenceKeyOf(event)),
  calendarStale: freshness.stale, calendarAgeMinutes: freshness.ageMinutes,
  kind: calendarEventKindOf(event),
})

const promptOf = (calendar: CalendarMemory, now: Instant, stale: boolean): MeetingPromptDraw | null => {
  const pending = calendar.prompt.pending
  if (pending === undefined) return null
  const identity = { key: pending.key, title: pending.title, calendarStale: stale }
  if (pending.mode === "manual") return { ...identity, mode: "manual" }
  return { ...identity, mode: "countdown", ms: pending.expiresAt - pending.meetingStart, leftMs: Math.max(0, pending.expiresAt - now) }
}

export const calendarScreenOf = (calendar: CalendarMemory, clock: PlanningClock, now: Instant): CalendarScreen => {
  const today = clock.dayOf(now)
  const day = clock.boundsOf(today)
  const skipped = new Set(calendar.prompt.refused)
  const freshness = calendarFreshness(calendar.syncedAt, now)
  const meetings = eligibleCalendarEvents(calendar.occurrences, calendar.selectedCalendarIds, [])
    .filter((meeting) => meeting.start < day.end && meeting.end > day.start)
    .map(meetingBand(clock, now, skipped, freshness))
  const allDay = allDayEventsOn(calendar.allDay, calendar.selectedCalendarIds, today)
  return {
    selectedCalendarIds: calendar.selectedCalendarIds,
    allDay: allDay.map((event) => ({ key: JSON.stringify([event.uid, event.originalStartDate]), title: event.title || "Untitled event" })),
    meetings, prompt: promptOf(calendar, now, freshness.stale), freshness,
  }
}
