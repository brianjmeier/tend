import { beforeEach as resetIds } from "bun:test";
import { stationIoFixture } from "../../testing/station-io";
/**
 * The backlog refinement at Day's boundary (DAY-03): the Sprint Grooming
 * meeting on Day's calendar raises a reminder, never a start; Brian's Start
 * prep asks Backlog through prepare-refinement and the answer is heard and
 * forgotten; the prep Backlog publishes becomes rows in Backlog's group and a
 * prep block's progress; Backlog's propose-action-points becomes Later
 * proposals Brian takes, and nobody else's does.
 */

import { afterEach, beforeEach, expect, test } from "bun:test"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import type { ManagedWork, Tend } from "tend"
import { requestTestKit } from "tend/testing"

import { createDayStation, type DayDraw, type DaySeams } from "./station"
import { EXAMPLE_WORKFLOW_SETTINGS } from "./example-settings"
import type { Items } from "./lib/published-items"
import { NO_REFINEMENT, PREPARE_REFINEMENT, PROPOSE_ACTION_POINTS, type Refinement } from "./lib/refinement-items"
import { createWorkflowProfile } from "./lib/workflow-profile"
import { EMPTY_STATE } from "./memory"
import { daySettingsOf } from "./settings"
import { createDayStore } from "./store"

let testIds = stationIoFixture().io.newId;
resetIds(() => { testIds = stationIoFixture().io.newId; });

const SETTINGS = daySettingsOf({ zone: "Europe/Madrid" }, { XDG_STATE_HOME: "/nonexistent/tend-test-state" })
const at = (time: string): number => Date.parse(`2026-09-30T${time}:00+02:00`)
const NOW = at("10:30")
const MEETING = { title: "Sprint Grooming", start: at("12:00"), end: at("13:00") }

let root = ""
let environment: Readonly<Record<string, string>> = {}
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "day-refinement-"))
  environment = { XDG_STATE_HOME: root }
})
afterEach(async () => {
  await rm(root, { recursive: true, force: true })
})

const ITEMS: Items = {
  source: "Tracker · THE", publishedAt: NOW,
  items: [
    { kind: "project", id: "p1", key: "", title: "Deadlines", isDone: false, url: "", repository: "monorepo", tickets: [{ id: "THE-2", key: "THE-2", title: "Digest", isDone: false }] },
    { kind: "project", id: "p2", key: "", title: "Billing", isDone: false, url: "", repository: "monorepo", tickets: [] },
    { kind: "ticket", id: "THE-2", key: "THE-2", title: "Digest", isDone: false, url: "", repository: "monorepo", spec: "none" },
  ],
}

const PREP: Refinement = {
  publishedAt: NOW, meeting: MEETING, presenter: { sessionId: "s-presenter", isAlive: true }, isFollowedUp: false,
  projects: [{ name: "Deadlines", agent: { sessionId: "s-deadlines", isAlive: true }, summary: { specced: 0, speccing: 0, none: 1, open: 1, proposed: 0, split: 0 },
    tickets: [{ key: "THE-2", title: "Digest", spec: "none", blockedBy: [], questions: ["Weekly or daily?"], assignee: "", proposals: [] }] }],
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
  } as unknown as Tend<DayDraw>
  return { tend, draws, requests }
}

const never = (): ManagedWork<void> => ({ result: new Promise<void>(() => {}), teardown: () => {} })

const withMeeting = async () => {
  await createDayStore(join(root, "day.json")).save({ ...EMPTY_STATE, calendar: { ...EMPTY_STATE.calendar, selectedCalendarIds: ["work"], occurrences: [{
    calendarId: "work", eventId: "e", uid: "grooming", originalStart: MEETING.start, start: MEETING.start, end: MEETING.end, title: "Sprint Grooming",
    response: "accepted", organizer: false, allDay: false, cancelled: false, updatedAt: NOW - 3_600_000,
  }] } })
}

const dayWith = (seams: Partial<DaySeams> = {}) => createDayStation(createWorkflowProfile(EXAMPLE_WORKFLOW_SETTINGS, stationIoFixture().io), { ...SETTINGS, statePath: join(root, "day.json") }, { newId: testIds, newGoalId: testIds, ids: testIds, environment,
  now: () => NOW, names: { read: async () => ITEMS }, workerFeed: async () => ({ status: "fresh", at: NOW, workers: [] }), sleep: never, refinement: async () => NO_REFINEMENT, ...seams,
})

const tick = (kit: ReturnType<typeof requestTestKit>) => ({ machine: "m", id: "day", title: "Day", sessions: [], ...kit.props("day") }) as never
const user = () => ({ machine: "m", id: "day", title: "Day", sessions: [], requests: [], asked: [], caller: { kind: "user" } }) as never
const rowsOf = (draw: DayDraw) => draw.needsYou!.groups.flatMap((group) => group.rows)

test("Sprint Grooming on the calendar raises a reminder in Day's group, never a start; Start prep asks Backlog for every project he picked, and the reminder says so", async () => {
  await withMeeting()
  const { tend, draws, requests } = harness()
  const day = dayWith()
  await day.loop!.run(tend, tick(requests))
  const reminder = rowsOf(draws.at(-1)!).find((row) => row.word === "Prep not started")!
  expect(reminder.station.title).toBe("Day")
  expect(requests.props("backlog").requests).toEqual([])
  const start = reminder.menu.find((item) => item.label === "Start prep")!
  expect(start.picks!.options.map((option) => option.value)).toEqual(["Deadlines", "Billing"])
  await day.actions![start.action]!.run(tend, { id: start.subject, projects: ["Deadlines", "Billing"] } as never, user())
  expect(requests.props("backlog").requests.map((request) => [request.kind, request.input])).toEqual([[PREPARE_REFINEMENT, { meeting: MEETING, projects: ["Deadlines", "Billing"] }]])
  expect(rowsOf(draws.at(-1)!).find((row) => row.id.startsWith("refinement-remind"))).toMatchObject({ word: "Asked Backlog", headline: "Preparing Deadlines, Billing" })
  await expect(day.actions![start.action]!.run(tend, { id: start.subject, projects: ["Deadlines"] } as never, user())).rejects.toThrow("Backlog was already asked to prepare Deadlines")
})

test("Backlog's answer is heard and the request forgotten; the prep it publishes is a row in Backlog's group hopping to the project's agent, and a prep block carries its progress", async () => {
  await withMeeting()
  const { tend, draws, requests } = harness()
  let published: Refinement = NO_REFINEMENT
  const day = dayWith({ refinement: async () => published })
  await day.loop!.run(tend, tick(requests))
  const start = rowsOf(draws.at(-1)!).find((row) => row.word === "Prep not started")!.menu[0]!
  await day.actions![start.action]!.run(tend, { id: start.subject, projects: ["Deadlines"] } as never, user())
  const asked = requests.props("backlog").requests[0]!
  await requests.handle("backlog").settle({ id: asked.id, result: { projects: ["Deadlines"] } })
  published = PREP
  await day.loop!.run(tend, tick(requests))
  expect(requests.props("day").asked).toEqual([])
  const rows = rowsOf(draws.at(-1)!)
  expect(rows.find((row) => row.id.startsWith("refinement-remind"))).toBeUndefined()
  const question = rows.find((row) => row.word === "Open question")!
  expect(question.station.title).toBe("Backlog")
  expect(question.hop.lead.to).toEqual({ kind: "session", sessionId: "s-deadlines" })
})

test("Backlog's propose-action-points becomes Later proposals Brian takes, settled with how many; another station's is refused", async () => {
  const { tend, draws, requests } = harness()
  const day = dayWith()
  await requests.handle("backlog").open({ to: "day", kind: PROPOSE_ACTION_POINTS, input: { meeting: MEETING, points: [{ title: "Ask Alan about cycle 43", reason: "Brian took it" }] }, id: "points-1" })
  await requests.handle("workers").open({ to: "day", kind: PROPOSE_ACTION_POINTS, input: { meeting: MEETING, points: [{ title: "x", reason: "y" }] }, id: "points-w" })
  await day.loop!.run(tend, tick(requests))
  expect(requests.props("backlog").asked.find((request) => request.id === "points-1")!.outcome).toMatchObject({ state: "settled", result: { proposed: 1 } })
  expect(requests.props("workers").asked.find((request) => request.id === "points-w")!.outcome).toMatchObject({ state: "refused", refusal: "Only backlog proposes a meeting's action points to Day." })
  expect(draws.at(-1)!.assistant!.proposals.map((proposal) => [proposal.title, proposal.headline])).toEqual([["Ask Alan about cycle 43", expect.stringContaining("From Sprint Grooming: Brian took it")]])
})
