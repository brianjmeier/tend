// settings.ts — what Day is told: the zone it keeps time in (its own setting until the daemon holds one for every station) and where its store lives. Imports lib/private-state, memory and time.

import { join } from "node:path"

import { setting, settingsOf, type SettingsOf } from "tend"

import { stateRoot } from "./lib/private-state"
import { STATE } from "./memory"
import { planningClockOf } from "./time"

export const DAY_SETTINGS = {
  zone: setting.text({ title: "Time zone — an IANA name like Europe/Madrid" }),
}

export type DaySettings = SettingsOf<typeof DAY_SETTINGS> & { statePath: string }

export const daySettingsOf = (values: unknown, environment: Readonly<Record<string, string | undefined>> = process.env): DaySettings => {
  const declared = settingsOf(DAY_SETTINGS, values, "day")
  planningClockOf(declared)
  return { ...declared, statePath: join(stateRoot(environment, "day"), STATE.name) }
}
