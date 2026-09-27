import { expect, test } from "bun:test"

import type { ManagedCommandRunner } from "../lib/managed-command"
import { listGogCalendars } from "./gog-calendars"

test("a read-only calendar picker lists each readable calendar across pages", async () => {
  const calls: string[][] = []
  const runner: ManagedCommandRunner = { run: async (argv) => {
    calls.push([...argv])
    const page = JSON.parse(argv[argv.indexOf("--params") + 1]!) as { pageToken?: string }
    return { exitCode: 0, stderr: "", stdout: page.pageToken === undefined
      ? JSON.stringify({ items: [{ id: "primary", summary: "Personal" }], nextPageToken: "next" })
      : JSON.stringify({ items: [{ id: "work@example.com", summary: "Work", summaryOverride: "Team" }] }) }
  } }
  const calendars = await listGogCalendars({ runner, account: "brian@example.com" })
  expect(calendars).toEqual([{ id: "primary", label: "Personal" }, { id: "work@example.com", label: "Team" }])
  expect(calls).toHaveLength(2)
  expect(calls[0]).toContain("calendar.calendarList.list")
  expect(calls[0]).toContain("--readonly")
  expect(calls[0]).toContain("https://www.googleapis.com/auth/calendar.calendarlist.readonly")
  expect(JSON.parse(calls[0]![calls[0]!.indexOf("--params") + 1]!)).toEqual({ maxResults: 250, minAccessRole: "reader" })
})

test("the calendar picker refuses repeated pages and invalid responses without exposing provider content", async () => {
  const runner: ManagedCommandRunner = { run: async () => ({ exitCode: 0, stderr: "", stdout: JSON.stringify({ items: [], nextPageToken: "again" }) }) }
  await expect(listGogCalendars({ runner, account: "brian@example.com" })).rejects.toThrow("repeated a page")
  const failing: ManagedCommandRunner = { run: async () => ({ exitCode: 1, stderr: "token=secret", stdout: "private calendar" }) }
  await expect(listGogCalendars({ runner: failing, account: "brian@example.com" })).rejects.toThrow("gog could not list Google Calendars")
})
