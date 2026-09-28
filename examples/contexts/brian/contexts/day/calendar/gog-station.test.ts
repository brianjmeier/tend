import { expect, test } from "bun:test"

import type { ManagedCommandRunner } from "../lib/managed-command"
import { createGogDayCalendar } from "./gog-station"
import { enqueueCalendarWrites } from "./outbox"

const tend = {} as never

test("Day's gog station reads only selected calendars in its bounded window and writes queued blocks", async () => {
  const calls: string[][] = []
  const runner: ManagedCommandRunner = { run: async (argv) => {
    calls.push([...argv])
    return { exitCode: 0, stdout: '{"items":[]}', stderr: "" }
  } }
  const station = createGogDayCalendar({ account: "brian@example.com", calendarId: "day-calendar", now: () => Date.parse("2026-09-27T12:00:00Z") }, tend, runner)
  const pulled = await station.meetings!({
    calendarIds: ["work-calendar"], priorOccurrences: [],
    window: { from: Date.parse("2026-09-27T00:00:00Z"), to: Date.parse("2026-09-28T00:00:00Z") },
  })
  expect(pulled.occurrences).toEqual([])
  expect(JSON.parse(calls[0]!.at(-1)!)).toMatchObject({ calendarId: "work-calendar", timeMin: "2026-09-27T00:00:00.000Z", timeMax: "2026-09-28T00:00:00.000Z" })
  const block = { id: "block-1", name: { kind: "text" as const, line: "Plan", isResolving: false }, start: 1_790_000_000_000, end: 1_790_003_600_000, reason: "", repository: "" }
  const write = enqueueCalendarWrites({ next: 1, writes: [], step: null }, [{ kind: "blockCut", block }], 1_790_000_000_000).writes[0]!
  await station.blockCut(block, write)
  expect(calls).toHaveLength(2)
  expect(calls[1]!.join(" ")).toContain("calendar.events.insert")
  expect(JSON.parse(calls[1]![calls[1]!.indexOf("--params") + 1]!)).toMatchObject({ calendarId: "day-calendar" })
})

test("the calendar picker uses its supplied runner for gog", async () => {
  const calls: string[][] = []
  const runner: ManagedCommandRunner = { run: async (argv) => {
    calls.push([...argv])
    return { exitCode: 0, stdout: '{"items":[{"id":"work","summary":"Work"}]}', stderr: "" }
  } }
  const calendar = createGogDayCalendar({ account: "brian@example.com", calendarId: "day", now: Date.now }, tend, runner)
  await expect(calendar.listCalendars!()).resolves.toEqual([{ id: "work", label: "Work" }])
  expect(calls[0]!.join(" ")).toContain("calendar.calendarList.list")
})
