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
  const calendar = createGogDayCalendar({ account: "brian@example.com", now: Date.now }, tend, runner)
  await expect(calendar.listCalendars!()).resolves.toEqual([{ id: "work", label: "Work" }])
  expect(calls[0]!.join(" ")).toContain("calendar.calendarList.list")
})
