import type { Tend } from "tend"

import { createManagedCommandRunner, type ManagedCommandRunner } from "../lib/managed-command"
import type { DayCalendar } from "./port"
import { createGogEventsPage } from "./gog-provider"
import { listGogCalendars } from "./gog-calendars"
import { pullGoogleMeetingsWindow } from "./google-provider"
import { createGogCalendarAuthorization } from "./gog-auth"

export type GogStationSettings = { account: string; now: () => number; client?: string; home?: string }

export const createGogDayCalendar = (settings: GogStationSettings, tend: Tend<unknown>, runner: ManagedCommandRunner = createManagedCommandRunner(tend)): DayCalendar => {
  const account = settings.account.trim()
  const identity = { client: settings.client, home: settings.home }
  return {
    authorization: createGogCalendarAuthorization({ runner, account, ...identity }),
    listCalendars: () => listGogCalendars({ runner, account, ...identity }),
    meetings: async ({ calendarIds, priorOccurrences, window }) => {
      const pulled = await pullGoogleMeetingsWindow({ calendarIds, priorOccurrences, window, listPage: createGogEventsPage({ runner, account, ...identity }), now: settings.now })
      return pulled
    },
  }
}
