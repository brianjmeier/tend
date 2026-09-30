import type { ManagedCommandRunner } from "../lib/managed-command"
import { gogClientArgs, gogHomeOverride } from "./gog-identity"
import type { DayCalendar } from "./port"

type Authorization = NonNullable<DayCalendar["authorization"]>

const MAX_URL = 16_384
const TIMEOUT_MS = 60_000
const invalidResponse = () => new Error("gog returned an invalid authorization response.")

const jsonObject = (stdout: string): Record<string, unknown> => {
  let value: unknown
  try { value = JSON.parse(stdout) } catch { throw invalidResponse() }
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw invalidResponse()
  return value as Record<string, unknown>
}

const consentUrlOf = (result: Record<string, unknown>): string => {
  const value = result.auth_url
  if (typeof value !== "string" || value.length > MAX_URL) throw new Error("gog returned an invalid authorization URL.")
  try {
    const url = new URL(value)
    if (url.origin === "https://accounts.google.com" && ["/o/oauth2/auth", "/o/oauth2/v2/auth"].includes(url.pathname) &&
        url.searchParams.get("redirect_uri") === "http://localhost:1" &&
        !!url.searchParams.get("client_id") && !!url.searchParams.get("state") && !!url.searchParams.get("code_challenge")) return value
  } catch {}
  throw new Error("gog returned an invalid authorization URL.")
}

const redirectIsComplete = (value: string): boolean => {
  if (value.length === 0 || value.length > MAX_URL || /[\u0000-\u001f\u007f]/.test(value)) return false
  try {
    const url = new URL(value)
    return url.origin === "http://localhost:1" && url.pathname === "/" && !url.hash &&
      url.searchParams.getAll("state").length === 1 && url.searchParams.get("state") !== "" &&
      url.searchParams.getAll("code").length === 1 && url.searchParams.get("code") !== "" &&
      !url.searchParams.has("error")
  } catch { return false }
}

/** gog v0.42.0 keeps the PKCE verifier, OAuth client and token under its own
 * home. Day carries only the short-lived consent URL and pasted redirect. */
export const createGogCalendarAuthorization = (options: {
  runner: ManagedCommandRunner
  account: string
  client?: string
  home?: string
  executable?: string
}): Authorization => {
  const account = options.account.trim()
  const client = options.client?.trim() || undefined
  const argv = [options.executable ?? "gog", ...gogClientArgs(options), "--readonly", "--no-input", "--json",
    "auth", "add", account, "--services", "calendar", "--remote", "--step"]
  const invoke = async (step: "1" | "2", redirect?: string): Promise<Record<string, unknown>> => {
    let result
    try {
      result = await options.runner.run([...argv, step, ...(redirect === undefined ? [] : ["--auth-url", redirect])], {
        timeoutMs: TIMEOUT_MS, source: step === "1" ? "day-calendar-auth-begin" : "day-calendar-auth-complete",
        ...gogHomeOverride(options),
      })
    } catch { throw new Error(step === "1" ? "gog could not begin Google Calendar authorization." : "gog could not complete Google Calendar authorization. Begin again if the redirect expired.") }
    if (result.exitCode !== 0) throw new Error(step === "1" ? "gog could not begin Google Calendar authorization." : "gog could not complete Google Calendar authorization. Begin again if the redirect expired.")
    return jsonObject(result.stdout)
  }
  return {
    label: "Google Calendar",
    begin: async () => {
      if (account === "") throw new Error("Day needs a Google account for gog.")
      const result = await invoke("1")
      return { url: consentUrlOf(result) }
    },
    complete: async (redirect) => {
      if (account === "") throw new Error("Day needs a Google account for gog.")
      if (!redirectIsComplete(redirect)) throw new Error("Paste the complete browser redirect URL from Google.")
      const result = await invoke("2", redirect)
      if (result.stored !== true || typeof result.email !== "string" || result.email.toLowerCase() !== account.toLowerCase() ||
          !Array.isArray(result.services) || !result.services.includes("calendar") || typeof result.client !== "string" ||
          (client !== undefined && result.client !== client)) throw new Error("gog did not confirm the selected Google Calendar account.")
      return { connected: true }
    },
  }
}
