// settings.ts — what Day is told: the zone it keeps time in (its own setting until the daemon holds one for every station), the working hours the rail draws, the repository a named block's worker starts in when what was published places it nowhere, and where its store lives. Imports lib/private-state, memory and time.

import { join } from "node:path"

import { setting, settingsOf, type SettingsOf } from "tend"

import { stateRoot } from "./lib/private-state"
import { STATE } from "./memory"
import { planningClockOf, type LocalTime } from "./time"

export const DAY_SETTINGS = {
  zone: setting.text({ title: "Time zone — an IANA name like Europe/Madrid" }),
  hours: setting.text({ title: "Working hours — HH:MM–HH:MM in that zone", default: "09:00–17:00" }),
  repository: setting.text({ title: "Default repository — one Workers manages", default: "" }),
}

/** The rail's edges, two local times on the planning day. */
export type WorkingHours = { from: LocalTime; to: LocalTime }

export type DaySettings = Omit<SettingsOf<typeof DAY_SETTINGS>, "hours"> & { hours: WorkingHours; statePath: string }

const WORKING_HOURS = /^(\d{2}:\d{2})[–-](\d{2}:\d{2})$/

export const workingHoursOf = (text: string): WorkingHours => {
  const match = WORKING_HOURS.exec(text)
  if (match === null) throw new Error(`Day's working hours are HH:MM–HH:MM — got ${JSON.stringify(text)}.`)
  const hours = { from: match[1]!, to: match[2]! }
  if (hours.to <= hours.from) throw new Error(`Day's working hours must end after they start — got ${JSON.stringify(text)}.`)
  return hours
}

export const daySettingsOf = (values: unknown, environment: Readonly<Record<string, string | undefined>> = process.env): DaySettings => {
  const declared = settingsOf(DAY_SETTINGS, values, "day")
  planningClockOf(declared)
  return { zone: declared.zone, hours: workingHoursOf(declared.hours), repository: declared.repository, statePath: join(stateRoot(environment, "day"), STATE.name) }
}
