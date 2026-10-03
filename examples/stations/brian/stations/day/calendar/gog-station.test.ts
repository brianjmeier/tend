import { expect, test } from "bun:test"

import type { ManagedCommandRunner } from "../lib/managed-command"
import { createGogDayCalendar } from "./gog-station"

const tend = {} as never

test("Day's gog station reads selected calendars but exposes no calendar write method", async () => {
  const calls: string[][] = []
  const runner: ManagedCommandRunner = { run: async (argv) => {
    calls.push([...argv])
    return { exitCode: 0, stdout: '{"items":[]}', stderr: "" }
  } }
  const station = createGogDayCalendar({ account: "brian@example.com", now: () => Date.parse("2026-09-27T12:00:00Z") }, tend, runner)
  const pulled = await station.meetings!({
    calendarIds: ["work-calendar"], priorOccurrences: [],
    window: { from: Date.parse("2026-09-27T00:00:00Z"), to: Date.parse("2026-09-28T00:00:00Z") },
  })
  expect(pulled.occurrences).toEqual([])
  expect(JSON.parse(calls[0]!.at(-1)!)).toMatchObject({ calendarId: "work-calendar", timeMin: "2026-09-27T00:00:00.000Z", timeMax: "2026-09-28T00:00:00.000Z" })
  expect(station.apply).toBeUndefined()
  expect(calls).toHaveLength(1)
  expect(calls[0]!.join(" ")).not.toContain("--allow-write")
})

test("the calendar picker uses its supplied runner for gog", async () => {
  const calls: string[][] = []
  const runner: ManagedCommandRunner = { run: async (argv) => {
    calls.push([...argv])
    return { exitCode: 0, stdout: '{"items":[{"id":"work","summary":"Work"}]}', stderr: "" }
  } }
  const calendar = createGogDayCalendar({ account: "brian@example.com", now: () => Date.parse("2026-09-27T12:00:00Z") }, tend, runner)
  await expect(calendar.listCalendars!()).resolves.toEqual([{ id: "work", label: "Work" }])
  expect(calls[0]!.join(" ")).toContain("calendar.calendarList.list")
})

test("a named gog client and home remain effective for auth, calendar list and reads without exposing writes", async () => {
  const calls: Array<{ argv: readonly string[]; home: string | undefined }> = []
  const runner: ManagedCommandRunner = { run: async (argv, options) => {
    calls.push({ argv: [...argv], home: options?.env?.GOG_HOME })
    if (argv.includes("auth")) return { exitCode: 0, stdout: argv.includes("1")
      ? JSON.stringify({ auth_url: "https://accounts.google.com/o/oauth2/v2/auth?client_id=qa&redirect_uri=http%3A%2F%2Flocalhost%3A1&state=once&code_challenge=challenge" })
      : JSON.stringify({ stored: true, email: "brian@example.com", services: ["calendar"], client: "day-qa" }), stderr: "" }
    return { exitCode: 0, stdout: '{"items":[]}', stderr: "" }
  } }
  const calendar = createGogDayCalendar({ account: "  brian@example.com  ", now: () => Date.parse("2026-09-27T12:00:00Z"),
    client: "day-qa", home: "/private/day-qa-gog" }, tend, runner)
  await calendar.authorization!.begin()
  await calendar.authorization!.complete("http://localhost:1/?state=once&code=secret")
  await calendar.listCalendars!()
  await calendar.meetings!({ calendarIds: ["work"], priorOccurrences: [], window: { from: Date.parse("2026-09-27T00:00:00Z"), to: Date.parse("2026-09-28T00:00:00Z") } })
  expect(calendar.apply).toBeUndefined()
  expect(calls).toHaveLength(4)
  expect(calls.every((call) => call.argv.includes("--client") && call.argv.includes("day-qa") && call.home === "/private/day-qa-gog")).toBe(true)
  expect(calls.every((call) => call.argv.includes("brian@example.com") && !call.argv.includes("  brian@example.com  "))).toBe(true)
  expect(calls.every((call) => call.argv.includes("--readonly") && !call.argv.includes("--allow-write"))).toBe(true)
  expect(calls.slice(2).every((call) => call.argv.includes("--account") && call.argv.includes("brian@example.com"))).toBe(true)
})
