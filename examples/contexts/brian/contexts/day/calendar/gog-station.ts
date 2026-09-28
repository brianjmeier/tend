import type { Tend } from "tend"

import { createManagedCommandRunner, type ManagedCommandRunner } from "../lib/managed-command"
import type { DayCalendar } from "./port"
import { createGogEventsPage } from "./gog-provider"
import { listGogCalendars } from "./gog-calendars"
import { pullGoogleMeetingsWindow } from "./google-provider"
import { createGogCalendarWriter } from "./gog-writer"

export type GogStationSettings = { account: string; calendarId: string; now: () => number }

export const createGogDayCalendar = (settings: GogStationSettings, tend: Tend<unknown>, runner: ManagedCommandRunner = createManagedCommandRunner(tend)): DayCalendar => {
  const apply = createGogCalendarWriter({ runner, account: settings.account, calendarId: settings.calendarId })
  return {
    listCalendars: () => listGogCalendars({ runner, account: settings.account }),
    meetings: async ({ calendarIds, priorOccurrences, window }) => {
      const pulled = await pullGoogleMeetingsWindow({ calendarIds, priorOccurrences, window, listPage: createGogEventsPage({ runner, account: settings.account }), now: settings.now })
      return pulled
    },
    apply,
  }
}
