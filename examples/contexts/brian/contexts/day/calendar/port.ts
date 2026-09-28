import type { Tend } from "tend"

import type { Block } from "../block"
import type { DayDraw } from "../context"
import type { Instant } from "../time"
import type { CalendarAllDayEvent, CalendarOccurrence } from "./occurrence"
import type { CalendarWrite } from "./outbox"

export type CalendarChoice = { id: string; label: string }

/** Day's calendar boundary. An author may provide any implementation from
 * tend.station.ts; gog is one adapter, not a dependency of the Day workflow.
 * IDs, occurrences and write receipts are provider-neutral after ingress. */
export type DayCalendar = {
  /** A connected provider offers this for Day's calendar picker. */
  listCalendars?: (tend?: Tend<DayDraw>) => Promise<CalendarChoice[]>
  /** A replayed write id must not produce a second external effect. */
  blockCut: (block: Block, write: CalendarWrite, tend?: Tend<DayDraw>) => Promise<void>
  blockMoved: (block: Block, write: CalendarWrite, tend?: Tend<DayDraw>) => Promise<void>
  blockDropped: (block: Block, write: CalendarWrite, tend?: Tend<DayDraw>) => Promise<void>
  /** A complete bounded snapshot of the selected calendars. */
  meetings?: (input: {
    calendarIds: readonly string[]
    priorOccurrences: readonly CalendarOccurrence[]
    window: { from: Instant; to: Instant }
  }, tend?: Tend<DayDraw>) => Promise<{
    occurrences: readonly CalendarOccurrence[]
    allDay?: readonly CalendarAllDayEvent[]
    syncedAt: Instant
    checkpoint?: unknown
  }>
  /** Advance a provider cursor only after Day's snapshot is durable. */
  acknowledge?: (checkpoint: unknown) => Promise<void>
}
