import { expect, test } from "bun:test"

import type { ManagedCommandRunner } from "../lib/managed-command"
import { createGogEventsPage } from "./gog-provider"
import { GoogleSyncExpired } from "./google-provider"

test("gog reads one raw Calendar page with a fixed read-only command and opaque cursor", async () => {
  const calls: { argv: readonly string[]; timeoutMs?: number }[] = []
  const runner: ManagedCommandRunner = { run: async (argv, options) => {
    calls.push({ argv, timeoutMs: options?.timeoutMs })
    return { exitCode: 0, stdout: '{"items":[],"nextSyncToken":"next"}', stderr: "" }
  } }
  const page = createGogEventsPage({ runner, account: "brian@example.com", executable: "/opt/bin/gog" })
  expect(await page({ calendarId: "work@example.com", syncToken: "previous", pageToken: "page-two" })).toEqual({ items: [], nextSyncToken: "next" })
  expect(calls).toHaveLength(1)
  const [call] = calls
  expect(call?.timeoutMs).toBe(20_000)
  expect(call?.argv.slice(0, 13)).toEqual([
    "/opt/bin/gog", "--account", "brian@example.com", "--readonly", "--no-input", "--json",
    "api", "call", "calendar", "v3", "calendar.events.list", "--scope", "https://www.googleapis.com/auth/calendar.events.readonly",
  ])
  expect(JSON.parse(call!.argv.at(-1)!)).toEqual({ calendarId: "work@example.com", maxResults: 2500, singleEvents: true, showDeleted: true, syncToken: "previous", pageToken: "page-two" })
})

test("a 410 resets the Google sync while other failures reveal no CLI output", async () => {
  const runner = (exitCode: number, stderr: string): ManagedCommandRunner => ({ run: async () => ({ exitCode, stdout: "", stderr }) })
  await expect(createGogEventsPage({ runner: runner(1, "HTTP 410 token gone"), account: "brian@example.com" })({ calendarId: "work" })).rejects.toBeInstanceOf(GoogleSyncExpired)
  await expect(createGogEventsPage({ runner: runner(1, "secret token: private"), account: "brian@example.com" })({ calendarId: "work" })).rejects.toThrow("gog could not read Google Calendar.")
  await expect(createGogEventsPage({ runner: runner(0, ""), account: "brian@example.com" })({ calendarId: "work" })).rejects.toThrow("invalid Calendar response")
})

test("gog passes the bounded window on every page and refuses a sync token beside it", async () => {
  const calls: string[][] = []
  const runner: ManagedCommandRunner = { run: async (argv) => {
    calls.push([...argv])
    return { exitCode: 0, stdout: '{"items":[]}', stderr: "" }
  } }
  const page = createGogEventsPage({ runner, account: "brian@example.com" })
  await page({ calendarId: "work", timeMin: "2026-09-23T00:00:00.000Z", timeMax: "2026-09-24T00:00:00.000Z", pageToken: "next" })
  expect(JSON.parse(calls[0]!.at(-1)!)).toMatchObject({ timeMin: "2026-09-23T00:00:00.000Z", timeMax: "2026-09-24T00:00:00.000Z", pageToken: "next" })
  await expect(page({ calendarId: "work", syncToken: "old", timeMin: "2026-09-23T00:00:00.000Z" })).rejects.toThrow("cannot use a sync token with a Day window")
  expect(calls).toHaveLength(1)
})
