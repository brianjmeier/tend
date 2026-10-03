import { beforeEach as resetIds } from "bun:test";
import { stationIoFixture } from "../../testing/station-io";
/**
 * DAY-04 at Day's boundary: a meeting that ended raises "Check the transcript
 * of <meeting>?" in Day's group and starts nothing; Brian's Check transcript
 * asks Workers for a reader briefed with the shared brief; once Workers seats
 * it, that reader reads the day and proposes as the assistant does, and no
 * other worker may; a recurring meeting asks whether to do this for all of
 * them, a yes is listed in Day's settings with Ask first, and the next one is
 * read as it ends, with no suggestion.
 */

import { afterEach, beforeEach, expect, test } from "bun:test"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import type { ManagedWork, Tend } from "tend"
import { requestTestKit } from "tend/testing"

import type { CalendarOccurrence } from "./calendar/occurrence"
import { createDayStation, type DayDraw, type DaySeams } from "./station"
import { EXAMPLE_WORKFLOW_SETTINGS } from "./example-settings"
import { DELEGATE } from "./lib/delegate-requests"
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
  response: "accepted", organizer: false, allDay: false, cancelled: false, updatedAt: at("08:00"), ...changes,
})
const THIS_WEEK = occurrence({})
const LATER_TODAY = occurrence({ eventId: "weekly_20261001T140000Z", originalStart: at("16:00"), start: at("16:00"), end: at("17:00") })

const withCalendar = async (occurrences: CalendarOccurrence[]) => {
  await createDayStore(join(root, "day.json")).save({ ...EMPTY_STATE, calendar: { ...EMPTY_STATE.calendar, selectedCalendarIds: ["work"], occurrences } })
}

const harness = () => {
  const draws: DayDraw[] = []
  const requests = requestTestKit({ stations: ["day", "backlog", "workers"] })
  const tend = {
    draw: async (draw: DayDraw) => { draws.push(draw) },
    manage: (start: () => ManagedWork<unknown>) => { const work = start(); return work.result.finally(work.teardown) },
    requests: requests.handle("day"),
    sessions: { spawn: async () => ({ id: "s-day" }), send: async () => {}, revive: async () => {}, await: async () => ({ kind: "session", state: "resting" }) },
    grants: { mint: async () => ({ id: "grant" }), revoke: async () => {}, calls: async () => ({ calls: [], next: null }) },
    stations: { actions: async () => [] },
  } as unknown as Tend<DayDraw>
  return { tend, draws, requests }
}

const never = (): ManagedWork<void> => ({ result: new Promise<void>(() => {}), teardown: () => {} })

const dayAt = (now: () => number, seats: Seat[], seams: Partial<DaySeams> = {}) => createDayStation(createWorkflowProfile(EXAMPLE_WORKFLOW_SETTINGS, stationIoFixture().io), { ...SETTINGS, statePath: join(root, "day.json") }, { newId: testIds, newGoalId: testIds, ids: testIds, environment,
  now, names: { read: async () => NO_ITEMS }, workerFeed: async () => ({ status: "fresh", at: now(), workers: [] }), sleep: never, seats: async () => seats, ...seams,
})

const tick = (kit: ReturnType<typeof requestTestKit>) => ({ machine: "m", id: "day", title: "Day", sessions: [], ...kit.props("day") }) as never
const as = (caller: { kind: "user" } | { kind: "agent"; sessionId: string }) => ({ machine: "m", id: "day", title: "Day", sessions: [], requests: [], asked: [], caller }) as never
const rowsOf = (draw: DayDraw) => draw.needsYou!.groups.flatMap((group) => group.rows)

test("a meeting that ended is a suggestion in Day's group, never a start; Check transcript asks Workers for a reader with the shared brief, and the suggestion leaves", async () => {
  await withCalendar([THIS_WEEK])
  const { tend, draws, requests } = harness()
  const day = dayAt(() => at("11:05"), [])
  await day.loop!.run(tend, tick(requests))
  expect(requests.props("workers").requests).toEqual([])
  const row = rowsOf(draws.at(-1)!).find((each) => each.id.startsWith("meeting-suggest:"))!
  expect(row).toMatchObject({ station: { title: "Day" }, title: "Check the transcript of Team weekly?", word: "Meeting ended", lead: { action: "checkTranscript", label: "Check transcript" } })
  await day.actions![row.lead!.action]!.run(tend, { id: row.target } as never, as({ kind: "user" }))
  const [asked] = requests.props("workers").requests
  expect(asked).toMatchObject({ kind: DELEGATE, input: { role: "frontline", refs: [{ kind: "meeting", id: "Team weekly" }], workspace: { mode: "conversation" } } })
  expect((asked!.input as { goal: string }).goal).toContain("actions.workers.addMonitor")
  const rows = rowsOf(draws.at(-1)!)
  expect(rows.find((each) => each.id.startsWith("meeting-suggest:"))).toBeUndefined()
  expect(rows.find((each) => each.id.startsWith("meeting-always:"))).toMatchObject({ title: "Do you want me to do this automatically for all Team weekly?", lead: { action: "automateMeeting", label: "Always" } })
  await expect(day.actions!.checkTranscript!.run(tend, { id: row.target } as never, as({ kind: "user" }))).rejects.toThrow("Day already asked for the transcript of Team weekly.")
})

test("once Workers seats the reader, it reads the day and proposes as the assistant does; no other worker may", async () => {
  await withCalendar([THIS_WEEK])
  const { tend, draws, requests } = harness()
  const seats: Seat[] = []
  const day = dayAt(() => at("11:05"), seats)
  await day.loop!.run(tend, tick(requests))
  const row = rowsOf(draws.at(-1)!).find((each) => each.id.startsWith("meeting-suggest:"))!
  await day.actions!.checkTranscript!.run(tend, { id: row.target } as never, as({ kind: "user" }))
  const asked = requests.props("workers").requests[0]!
  await requests.handle("workers").settle({ id: asked.id, result: { slot: "slot-reader" } })
  seats.push({ slot: "slot-reader", sessionId: "s-reader", requestId: asked.id }, { slot: "slot-other", sessionId: "s-other", requestId: "start-1" })
  await day.loop!.run(tend, tick(requests))
  expect(requests.props("day").asked.filter((each) => each.kind === DELEGATE)).toEqual([])
  expect(await day.actions!.read!.run(tend, {} as never, as({ kind: "agent", sessionId: "s-reader" }))).toHaveProperty("day")
  await day.actions!.proposeLater!.run(tend, { title: "Send Alan the cycle numbers", reason: "From Team weekly: Brian took it" } as never, as({ kind: "agent", sessionId: "s-reader" }))
  expect(draws.at(-1)!.assistant!.proposals.map((proposal) => proposal.title)).toEqual(["Send Alan the cycle numbers"])
  await expect(day.actions!.proposeLater!.run(tend, { title: "x", reason: "y" } as never, as({ kind: "agent", sessionId: "s-other" }))).rejects.toThrow("Only Day's assistant")
})

test("Always sets the meeting to be read every time: listed in Day's settings with Ask first, the next one asked for as it ends with no suggestion; Ask first suggests it again", async () => {
  await withCalendar([THIS_WEEK, LATER_TODAY])
  const { tend, draws, requests } = harness()
  let now = at("11:05")
  const day = dayAt(() => now, [])
  await day.loop!.run(tend, tick(requests))
  const suggestion = rowsOf(draws.at(-1)!).find((each) => each.id.startsWith("meeting-suggest:"))!
  await day.actions!.checkTranscript!.run(tend, { id: suggestion.target } as never, as({ kind: "user" }))
  const always = rowsOf(draws.at(-1)!).find((each) => each.id.startsWith("meeting-always:"))!
  await day.actions![always.lead!.action]!.run(tend, { id: always.target } as never, as({ kind: "user" }))
  expect(draws.at(-1)!.meetings).toEqual({ automatic: [{ series: "weekly@google.com", title: "Team weekly", press: { action: "askFirstMeeting", label: "Ask first", icon: "x" } }] })
  expect(rowsOf(draws.at(-1)!).find((each) => each.id.startsWith("meeting-always:"))).toBeUndefined()
  now = at("17:05")
  await day.loop!.run(tend, tick(requests))
  expect(requests.props("workers").requests).toHaveLength(2)
  expect(rowsOf(draws.at(-1)!).filter((each) => each.id.startsWith("meeting-"))).toEqual([])
  await day.actions!.askFirstMeeting!.run(tend, { id: "weekly@google.com" } as never, as({ kind: "user" }))
  expect(draws.at(-1)!.meetings).toEqual({ automatic: [] })
})
