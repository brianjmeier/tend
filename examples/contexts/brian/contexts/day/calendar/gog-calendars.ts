import type { ManagedCommandRunner } from "../lib/managed-command"
import { gogClientArgs, gogHomeOverride, type GogIdentity } from "./gog-identity"
import type { CalendarChoice } from "./port"

const SCOPE = "https://www.googleapis.com/auth/calendar.calendarlist.readonly"
const MAX_PAGES = 20
const TIMEOUT_MS = 20_000
const usable = (value: unknown, limit: number): value is string =>
  typeof value === "string" && value.length > 0 && value.length <= limit && value === value.trim() && !/[\u0000-\u001f\u007f]/.test(value)

const pageOf = (stdout: string): { choices: CalendarChoice[]; next?: string } => {
  let parsed: unknown
  try { parsed = JSON.parse(stdout) } catch { throw new Error("gog returned an invalid Google Calendar list.") }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed) ||
      !Array.isArray((parsed as { items?: unknown }).items)) throw new Error("gog returned an invalid Google Calendar list.")
  const page = parsed as { items: unknown[]; nextPageToken?: unknown }
  if (page.nextPageToken !== undefined && !usable(page.nextPageToken, 1_024)) throw new Error("gog returned an invalid Google Calendar list.")
  const choices = page.items.map((item): CalendarChoice => {
    if (typeof item !== "object" || item === null || Array.isArray(item)) throw new Error("gog returned an invalid Google Calendar list.")
    const row = item as { id?: unknown; summary?: unknown; summaryOverride?: unknown }
    if (!usable(row.id, 1_024)) throw new Error("gog returned an invalid Google Calendar list.")
    const label = usable(row.summaryOverride, 200) ? row.summaryOverride : usable(row.summary, 200) ? row.summary : row.id
    return { id: row.id, label }
  })
  return { choices, ...(page.nextPageToken === undefined ? {} : { next: page.nextPageToken }) }
}

/** gog holds OAuth. Day reads only calendar names and ids for its picker. */
export const listGogCalendars = async (options: {
  runner: ManagedCommandRunner
  account: string
  executable?: string
} & GogIdentity): Promise<CalendarChoice[]> => {
  if (!usable(options.account, 320)) throw new Error("Day needs a Google account for gog.")
  const choices = new Map<string, CalendarChoice>()
  const seen = new Set<string>()
  let pageToken: string | undefined
  for (let pageNumber = 0; pageNumber < MAX_PAGES; pageNumber += 1) {
    const params = { maxResults: 250, minAccessRole: "reader", ...(pageToken === undefined ? {} : { pageToken }) }
    const argv = [options.executable ?? "gog", ...gogClientArgs(options), "--account", options.account, "--readonly", "--no-input", "--json",
      "api", "call", "calendar", "v3", "calendar.calendarList.list", "--scope", SCOPE, "--params", JSON.stringify(params)]
    let result
    try { result = await options.runner.run(argv, { timeoutMs: TIMEOUT_MS, source: "day-calendar-list", ...gogHomeOverride(options) }) }
    catch { throw new Error("gog could not list Google Calendars.") }
    if (result.exitCode !== 0) throw new Error("gog could not list Google Calendars.")
    const page = pageOf(result.stdout)
    for (const choice of page.choices) choices.set(choice.id, choice)
    if (page.next === undefined) return [...choices.values()]
    if (seen.has(page.next)) throw new Error("Google Calendar repeated a page.")
    seen.add(page.next)
    pageToken = page.next
  }
  throw new Error("Google Calendar returned too many pages.")
}
