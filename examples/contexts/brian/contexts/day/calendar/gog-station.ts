import type { Tend } from "tend"

import { createManagedCommandRunner, type ManagedCommandRunner } from "../lib/managed-command"
import type { DayCalendar } from "../context"
import { createGogEventsPage } from "./gog-provider"
import { listGogCalendars } from "./gog-calendars"
import { pullGoogleMeetingsWindow } from "./google-provider"
import { createGogCalendarWrites } from "./gog-writer"

export type GogStationSettings = { account: string; calendarId: string; now: () => number }

export const listDayGogCalendars = (tend: Tend<unknown>, account: string, runner = createManagedCommandRunner(tend)) =>
  listGogCalendars({ runner, account })

export const createGogDayCalendar = (settings: GogStationSettings, tend: Tend<unknown>, runner: ManagedCommandRunner = createManagedCommandRunner(tend)): DayCalendar => {
  const writes = createGogCalendarWrites({ runner, account: settings.account, calendarId: settings.calendarId })
  return {
    meetings: async ({ calendarIds, priorOccurrences, window }) => {
      const pulled = await pullGoogleMeetingsWindow({ calendarIds, priorOccurrences, window, listPage: createGogEventsPage({ runner, account: settings.account }), now: settings.now })
      return pulled
    },
    blockCut: (block, write, _tend) => writes.blockCut(block, write),
    blockMoved: (block, write, _tend) => writes.blockMoved(block, write),
    blockDropped: (block, write, _tend) => writes.blockDropped(block, write),
  }
}
