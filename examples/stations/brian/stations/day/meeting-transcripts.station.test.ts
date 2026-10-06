import { beforeEach as resetIds } from "bun:test";
import { stationIoFixture } from "../../testing/station-io";

import { afterEach, beforeEach, expect, test } from "bun:test"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import type { ManagedWork, Tend } from "tend"
import { requestTestKit } from "tend/testing"

import { occurrenceKeyOf, type CalendarOccurrence } from "./calendar/occurrence"
import { createDayStation, type DayDraw, type DaySeams } from "./station"
import { EXAMPLE_WORKFLOW_SETTINGS } from "./example-settings"
import { NO_ITEMS } from "./lib/published-items"
import { createWorkflowProfile } from "./lib/workflow-profile"
import { EMPTY_STATE } from "./memory"
import type { Seat } from "./proposal"
import { daySettingsOf } from "./settings"
import { createDayStore } from "./store"

let testIds = stationIoFixture().io.newId;
resetIds(() => { testIds = stationIoFixture().io.newId; });

const SETTINGS = daySettingsOf({ zone: "Europe/Madrid" }, { XDG_STATE_HOME: "/nonexistent/tend-test-state" })
const at = (time: string): number => Date.parse(`2026-10-01T${time}:00+02:00`)

let root = ""
let environment: Readonly<Record<string, string>> = {}
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "day-meetings-"))
  environment = { XDG_STATE_HOME: root }
})
afterEach(async () => {
  await rm(root, { recursive: true, force: true })
})

const occurrence = (changes: Partial<CalendarOccurrence>): CalendarOccurrence => ({
  calendarId: "work", eventId: "weekly_20261001T080000Z", uid: "weekly@google.com", originalStart: at("10:00"), start: at("10:00"), end: at("11:00"), title: "Team weekly",
  evidence: { otherAttendees: true }, response: "accepted", organizer: false, allDay: false, cancelled: false, updatedAt: at("08:00"), ...changes,
})
const THIS_WEEK = occurrence({})
const LATER_TODAY = occurrence({ eventId: "weekly_20261001T140000Z", originalStart: at("16:00"), start: at("16:00"), end: at("17:00") })

const withCalendar = async (occurrences: CalendarOccurrence[]) => {
  await createDayStore(join(root, "day.json")).save({ ...EMPTY_STATE, calendar: { ...EMPTY_STATE.calendar, selectedCalendarIds: ["work"], occurrences } })
}

const harness = () => {
  const draws: DayDraw[] = []
  const spawned: Parameters<Tend["sessions"]["spawn"]>[0][] = []
  const requests = requestTestKit({ stations: ["day", "backlog", "workers"] })
  const tend = {
    draw: async (draw: DayDraw) => { draws.push(draw) },
    manage: (start: () => ManagedWork<unknown>) => { const work = start(); return work.result.finally(work.teardown) },
    requests: requests.handle("day"),
    sessions: { spawn: async (input: Parameters<Tend["sessions"]["spawn"]>[0]) => { spawned.push(input); return { id: `s-day-${spawned.length}` } }, send: async () => {}, revive: async () => {}, await: async () => ({ kind: "session", state: "resting" }) },
    grants: { mint: async () => ({ id: "grant" }), revoke: async () => {}, calls: async () => ({ calls: [], next: null }) },
    stations: { actions: async () => [] },
  } as unknown as Tend<DayDraw>
  return { tend, draws, requests, spawned }
}

const never = (): ManagedWork<void> => ({ result: new Promise<void>(() => {}), teardown: () => {} })

const dayAt = (now: () => number, seats: Seat[], seams: Partial<DaySeams> = {}) => createDayStation(createWorkflowProfile(EXAMPLE_WORKFLOW_SETTINGS, stationIoFixture().io), { ...SETTINGS, statePath: join(root, "day.json") }, { newId: testIds, newGoalId: testIds, ids: testIds, environment,
  now, names: { read: async () => NO_ITEMS }, workerFeed: async () => ({ status: "fresh", at: now(), workers: [] }), sleep: never, seats: async () => seats, ...seams,
})

const tick = (kit: ReturnType<typeof requestTestKit>) => ({ machine: "m", id: "day", title: "Day", sessions: [], ...kit.props("day") }) as never
const as = (caller: { kind: "user" } | { kind: "agent"; sessionId: string }) => ({ machine: "m", id: "day", title: "Day", sessions: [], requests: [], asked: [], caller }) as never
const rowsOf = (draw: DayDraw) => draw.needsYou!.groups.flatMap((group) => group.rows)

test("ended meetings remain calendar occupancy without unsolicited reader requests", async () => {
  await withCalendar([THIS_WEEK])
  const { tend, draws, requests, spawned } = harness()
  await dayAt(() => at("11:05"), []).loop!.run(tend, tick(requests))
  expect(requests.props("workers").requests).toEqual([])
  expect(spawned).toEqual([])
  expect(rowsOf(draws.at(-1)!).filter((row) => row.id.startsWith("meeting-"))).toEqual([])
  expect(draws.at(-1)!.calendar?.meetings).toHaveLength(1)
  expect(draws.at(-1)!.meetings).toEqual({ automatic: [] })
})

test("explicit transcript review creates a Day-owned conversation for the exact ended occurrence", async () => {
  await withCalendar([THIS_WEEK])
  const { tend, requests, spawned } = harness()
  const day = dayAt(() => at("11:05"), [], { assistant: true })
  const result = await day.actions!.checkTranscript!.run(tend, { id: occurrenceKeyOf(THIS_WEEK) } as never, as({ kind: "user" }))
  expect(result).toEqual({ id: "s-day-1" })
  expect(requests.props("workers").requests).toEqual([])
  expect(spawned[0]!.refs![0]!.kind).toBe("day-review")
  expect(spawned[0]!.conversation!.prompt).toContain(occurrenceKeyOf(THIS_WEEK))
  expect(spawned[0]!.conversation!.prompt).toContain("otherwise ask Brian")
  await expect(day.actions!.automateMeeting!.run(tend, { id: "weekly@google.com" } as never, as({ kind: "user" }))).rejects.toThrow("choose Review meeting")
})

test("future, unknown and personal calendar entries cannot launch transcript reviews", async () => {
  const unknown = occurrence({ uid: "unknown", evidence: undefined })
  const personal = occurrence({ uid: "focus", evidence: { eventType: "focusTime", conferencePresent: true } })
  await withCalendar([LATER_TODAY, unknown, personal])
  const { tend, spawned } = harness()
  const action = dayAt(() => at("11:05"), [], { assistant: true }).actions!.checkTranscript!
  await expect(action.run(tend, { id: occurrenceKeyOf(LATER_TODAY) } as never, as({ kind: "user" }))).rejects.toThrow("has not ended")
  for (const event of [unknown, personal]) await expect(action.run(tend, { id: occurrenceKeyOf(event) } as never, as({ kind: "user" }))).rejects.toThrow("no confirmed meeting")
  expect(spawned).toEqual([])
})
