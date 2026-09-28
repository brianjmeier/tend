// gog owns OAuth, token refresh and account selection. Day gives it one
// read-only Calendar method and consumes Google's JSON response.

import type { ManagedCommandRunner } from "../lib/managed-command"
import { gogClientArgs, gogHomeOverride, type GogIdentity } from "./gog-identity"
import { assertGoogleListRequest, GoogleSyncExpired, type GoogleListPage } from "./google-provider"

const READ_SCOPE = "https://www.googleapis.com/auth/calendar.events.readonly"
const TIMEOUT_MS = 20_000

const parametersOf = (request: Parameters<GoogleListPage>[0]) => ({
  calendarId: request.calendarId,
  maxResults: 2_500,
  singleEvents: true,
  showDeleted: true,
  ...(request.syncToken === undefined ? {} : { syncToken: request.syncToken }),
  ...(request.timeMin === undefined ? {} : { timeMin: request.timeMin }),
  ...(request.timeMax === undefined ? {} : { timeMax: request.timeMax }),
  ...(request.pageToken === undefined ? {} : { pageToken: request.pageToken }),
})

const responseOf = (stdout: string): unknown => {
  try {
    const response: unknown = JSON.parse(stdout)
    if (typeof response === "object" && response !== null && !Array.isArray(response)) return response
  } catch {}
  throw new Error("gog returned an invalid Calendar response.")
}

/** One bounded, noninteractive CLI call. Errors never echo credentials or event content. */
export const createGogEventsPage = (options: { runner: ManagedCommandRunner; account: string; executable?: string } & GogIdentity): GoogleListPage => async (request) => {
  if (options.account.trim() === "") throw new Error("Day needs a Google account for gog.")
  assertGoogleListRequest(request)
  const argv = [
    options.executable ?? "gog", ...gogClientArgs(options), "--account", options.account, "--readonly", "--no-input", "--json",
    "api", "call", "calendar", "v3", "calendar.events.list", "--scope", READ_SCOPE,
    "--params", JSON.stringify(parametersOf(request)),
  ]
  let result
  try { result = await options.runner.run(argv, { timeoutMs: TIMEOUT_MS, source: "day-calendar-read", ...gogHomeOverride(options) }) }
  catch { throw new Error("gog could not read Google Calendar.") }
  if (result.exitCode !== 0) {
    if (/\b410\b/.test(result.stderr) || /\b410\b/.test(result.stdout)) throw new GoogleSyncExpired()
    throw new Error("gog could not read Google Calendar.")
  }
  return responseOf(result.stdout)
}
