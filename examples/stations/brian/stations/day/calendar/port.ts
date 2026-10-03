import type { Instant } from "../time"
import type { CalendarAllDayEvent, CalendarOccurrence } from "./occurrence"
import type { CalendarWrite } from "./outbox"

export type CalendarChoice = { id: string; label: string }

export type DayCalendar = {
  authorization?: {
    label: string
    begin: () => Promise<{ url: string }>
    complete: (redirect: string) => Promise<{ connected: true }>
  }
  listCalendars?: () => Promise<CalendarChoice[]>
  apply?: (write: CalendarWrite) => Promise<void>
  meetings?: (input: {
    calendarIds: readonly string[]
    priorOccurrences: readonly CalendarOccurrence[]
    window: { from: Instant; to: Instant }
  }) => Promise<{
    occurrences: readonly CalendarOccurrence[]
    allDay?: readonly CalendarAllDayEvent[]
    syncedAt: Instant
    checkpoint?: unknown
  }>
  acknowledge?: (checkpoint: unknown) => Promise<void>
}
