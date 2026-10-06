// settings.ts — what Day is told: the zone it keeps time in (its own setting until the daemon holds one for every station), the working hours the rail draws, the time Wrap up runs at (the end of the working hours unless set), the hour Night ends itself (07:00 unless set), the repository a named block's worker starts in when what was published places it nowhere, the checkout Day's assistant works in (DAY-05), and where its store lives. Imports lib/private-state, memory, night and time.

import { join } from "node:path"

import { setting, settingsOf, type SettingsOf } from "tend"

import { stateRoot } from "./lib/private-state"
import { STATE } from "./memory"
import { DEFAULT_NIGHT_ENDS } from "./night"
import { DEFAULT_REFINEMENT_TITLE } from "./refinement"
import { isLocalTime, planningClockOf, type LocalTime } from "./time"

export const DAY_CORE_SETTINGS = {
  zone: setting.text({ title: "Time zone — an IANA name like Europe/Madrid" }),
  hours: setting.text({ title: "Working hours — HH:MM–HH:MM in that zone", default: "09:00–17:00" }),
  wrapUp: setting.text({ title: "Wrap up — HH:MM; empty ends with the working hours", default: "" }),
  repository: setting.text({ title: "Default repository — one Workers manages", default: "" }),
  nightEnds: setting.text({ title: "Night ends — HH:MM in that zone", default: DEFAULT_NIGHT_ENDS }),
  refinementMeeting: setting.text({ title: "Refinement meeting — its title, a pattern in any case", default: DEFAULT_REFINEMENT_TITLE }),
  assistantCheckout: setting.text({ title: "Assistant checkout — the main repo it works in", default: "" }),
}

/** Day defaults to Zapier; gog remains an optional compatibility connector. */
const CALENDAR_PROVIDER_TITLE = "Google Calendar connection: zapier or gog"
const DAY_SETTINGS_CURRENT = {
  ...DAY_CORE_SETTINGS,
  calendarProvider: setting.text({ title: CALENDAR_PROVIDER_TITLE, default: "zapier" }),
  googleAccount: setting.text({ title: "Optional gog account — used only when the connection is gog", default: "" }),
}
const DAY_SETTINGS_GOG = {
  ...DAY_SETTINGS_CURRENT,
  calendarProvider: setting.text({ title: CALENDAR_PROVIDER_TITLE, default: "gog" }),
}
const DAY_SETTINGS_CURRENT_WITH_LEGACY_ID = {
  ...DAY_SETTINGS_CURRENT,
  calendarId: setting.text({ title: "Legacy Gog event calendar id — no longer used", optional: true }),
}
const DAY_SETTINGS_GOG_WITH_LEGACY_ID = {
  ...DAY_SETTINGS_GOG,
  calendarId: setting.text({ title: "Legacy Gog event calendar id — no longer used", optional: true }),
}
export const DAY_SETTINGS = DAY_SETTINGS_CURRENT_WITH_LEGACY_ID
export const daySettingsSchemaOf = (values: unknown) => {
  const raw = typeof values === "object" && values !== null && !Array.isArray(values) ? values as Record<string, unknown> : {}
  const provider = raw.calendarProvider ?? (typeof raw.googleAccount === "string" && raw.googleAccount.trim() !== "" ? "gog" : "zapier")
  const legacy = Object.hasOwn(raw, "calendarId")
  if (provider === "gog") return legacy ? DAY_SETTINGS_GOG_WITH_LEGACY_ID : DAY_SETTINGS_GOG
  return legacy ? DAY_SETTINGS_CURRENT_WITH_LEGACY_ID : DAY_SETTINGS_CURRENT
}

/** The rail's edges, two local times on the planning day. */
export type WorkingHours = { from: LocalTime; to: LocalTime }

export type DaySettings = Omit<SettingsOf<typeof DAY_CORE_SETTINGS>, "hours" | "wrapUp" | "nightEnds"> & { hours: WorkingHours; wrapUp: LocalTime; nightEnds: LocalTime; statePath: string }
export type GogDaySettings = DaySettings & Pick<SettingsOf<typeof DAY_SETTINGS>, "googleAccount"> & { calendarProvider: "zapier" | "gog"; calendarId?: string }

const WORKING_HOURS = /^(\d{2}:\d{2})[–-](\d{2}:\d{2})$/

export const workingHoursOf = (text: string): WorkingHours => {
  const match = WORKING_HOURS.exec(text)
  if (match === null) throw new Error(`Day's working hours are HH:MM–HH:MM — got ${JSON.stringify(text)}.`)
  const hours = { from: match[1]!, to: match[2]! }
  if (hours.to <= hours.from) throw new Error(`Day's working hours must end after they start — got ${JSON.stringify(text)}.`)
  return hours
}

const wrapUpOf = (text: string, hours: WorkingHours): LocalTime => {
  if (text === "") return hours.to
  if (!isLocalTime(text)) throw new Error(`Day's Wrap up time is HH:MM — got ${JSON.stringify(text)}.`)
  return text
}

const nightEndsOf = (text: string): LocalTime => {
  if (!isLocalTime(text)) throw new Error(`Day's Night end is HH:MM — got ${JSON.stringify(text)}.`)
  return text
}

const withDayClock = <T extends SettingsOf<typeof DAY_CORE_SETTINGS>>(declared: T, environment: Readonly<Record<string, string | undefined>>) => {
  planningClockOf(declared)
  const hours = workingHoursOf(declared.hours)
  return { ...declared, hours, wrapUp: wrapUpOf(declared.wrapUp, hours), nightEnds: nightEndsOf(declared.nightEnds), statePath: join(stateRoot(environment, "day"), STATE.name) }
}

export const dayCoreSettingsOf = (values: unknown, environment: Readonly<Record<string, string | undefined>>): DaySettings =>
  withDayClock(settingsOf(DAY_CORE_SETTINGS, values, "day"), environment)

export const daySettingsOf = (values: unknown, environment: Readonly<Record<string, string | undefined>>): GogDaySettings => {
  const raw = typeof values === "object" && values !== null && !Array.isArray(values) ? values as Record<string, unknown> : {}
  const provider = raw.calendarProvider ?? (typeof raw.googleAccount === "string" && raw.googleAccount.trim() !== "" ? "gog" : "zapier")
  if (provider !== "zapier" && provider !== "gog") throw new Error("Day's calendar connection must be zapier or gog.")
  const parsed = settingsOf(daySettingsSchemaOf(raw), { ...raw, calendarProvider: provider }, "day")
  const settings = withDayClock(parsed, environment)
  return { ...settings, calendarProvider: provider, ...(typeof raw.calendarId === "string" ? { calendarId: raw.calendarId } : {}) }
}
