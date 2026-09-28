import type { Instant } from "../time"
import type { CalendarAllDayEvent, CalendarOccurrence } from "./occurrence"
import type { CalendarWrite } from "./outbox"

export type CalendarChoice = { id: string; label: string }

/** Day's calendar boundary. An author may provide any implementation from
 * tend.station.ts; gog is one adapter, not a dependency of the Day workflow.
 * IDs and occurrences are provider-neutral after ingress. Write support is
 * optional; the included gog connector exposes reads only. */
export type DayCalendar = {
  /** Optional transient, user-only authorization. No URL or redirect enters Day state. */
  authorization?: {
    label: string
    begin: () => Promise<{ url: string }>
    complete: (redirect: string) => Promise<{ connected: true }>
  }
  /** A connected provider offers this for Day's calendar picker. */
  listCalendars?: () => Promise<CalendarChoice[]>
  /** For a separately reviewed write-capable connector only. */
  apply?: (write: CalendarWrite) => Promise<void>
  /** A complete bounded snapshot of the selected calendars. */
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
  /** Advance a provider cursor only after Day's snapshot is durable. */
  acknowledge?: (checkpoint: unknown) => Promise<void>
}
