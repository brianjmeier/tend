import { beforeEach as resetIds } from "bun:test";
import { stationIoFixture } from "../../testing/station-io";
/**
 * Needs you at Day's boundary (needs-you rulings, 2026-09-30): the list rides
 * Day's draw with the one number and the notices; seen, Dismiss and Snooze
 * are Day's own presses over it; Talk to Day opens the assistant pre-filled;
 * undoing a spec Take asks Backlog to withdraw what it filed; Change reviews
 * an answer and opens its worker.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import type { ManagedWork, SessionSummary, Tend } from "tend"
import { requestTestKit } from "tend/testing"

import { ASSISTANT_REF_KIND } from "./assistant"
import { createDayStation, type DayDraw, type DaySeams } from "./station"
import { EXAMPLE_WORKFLOW_SETTINGS } from "./example-settings"
import type { DayWorkerLifecycleFact } from "./lib/day-worker-feed"
import { NO_ITEMS, REBLOCK, UNBLOCK, WITHDRAW_TICKET } from "./lib/published-items"
import { createWorkflowProfile } from "./lib/workflow-profile"
import { EMPTY_STATE } from "./memory"
import { presentDay } from "./presentation"
import { createDayStore } from "./store"
import { daySettingsOf } from "./settings"

let testIds = stationIoFixture().io.newId;
resetIds(() => { testIds = stationIoFixture().io.newId; });

const SETTINGS = daySettingsOf({ zone: "Europe/Madrid" }, { XDG_STATE_HOME: "/nonexistent/tend-test-state" })
/** Wednesday 30 September 2026, 10:30 in Madrid. */
const NOW = Date.parse("2026-09-30T08:30:00Z")
const at = (time: string): number => Date.parse(`2026-09-30T${time}:00+02:00`)

let root = ""
let environment: Readonly<Record<string, string>> = {}
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "day-needs-"))
  environment = { XDG_STATE_HOME: root }
})
afterEach(async () => {
  await rm(root, { recursive: true, force: true })
})

const asking: DayWorkerLifecycleFact = { slot: "slot-a", sessionId: "s-a", title: "Rename the field", work: "needs", ownNeeds: true, word: "asks", hand: "Which name?", at: new Date(at("10:00")).toISOString(), lifecycle: "resting", children: [] }

const harness = () => {
  const draws: DayDraw[] = []
  const spawned: { displayName: string }[] = []
  const requests = requestTestKit({ stations: ["day", "backlog"] })
  const tend = {
    draw: async (draw: DayDraw) => { draws.push(draw) },
    manage: (start: () => ManagedWork<unknown>) => { const work = start(); return work.result.finally(work.teardown) },
    requests: requests.handle("day"),
    sessions: {
      spawn: async (input: { displayName: string }) => { spawned.push(input); return { id: `s-day-${spawned.length}` } },
      send: async () => {},
      revive: async () => {},
      await: async () => ({ kind: "session", state: "resting" }),
    },
    grants: { mint: async () => ({ id: "grant" }), revoke: async () => {}, calls: async () => ({ calls: [], next: null }) },
  } as unknown as Tend<DayDraw>
  return { tend, draws, spawned, requests }
}

const never = (): ManagedWork<void> => ({ result: new Promise<void>(() => {}), teardown: () => {} })

const dayWith = (seams: Partial<DaySeams> = {}) => createDayStation(createWorkflowProfile(EXAMPLE_WORKFLOW_SETTINGS, stationIoFixture().io), { ...SETTINGS, statePath: join(root, "day.json") }, { newId: testIds, newGoalId: testIds, ids: testIds, environment,
  now: () => NOW, names: { read: async () => NO_ITEMS }, workerFeed: async () => ({ status: "fresh", at: NOW, workers: [asking] }), sleep: never, assistant: true, ...seams,
})

const user = (sessions: SessionSummary[] = []) => ({ machine: "m", id: "day", title: "Day", sessions, requests: [], asked: [], caller: { kind: "user" } }) as never
const tick = (kit: ReturnType<typeof requestTestKit>) => ({ machine: "m", id: "day", title: "Day", sessions: [], ...kit.props("day") }) as never
const loop = (sessions: SessionSummary[] = []) => ({ machine: "m", id: "day", title: "Day", sessions, requests: [], asked: [] }) as never

describe("Needs you rides Day's draw", () => {
  test("the list, the one number the shell's badge reads, and a standing notice for each row", async () => {
    const { tend, draws } = harness()
    await dayWith().loop!.run(tend, loop())
    const drawn = draws.at(-1)!
    expect(drawn.needsYou!.total).toBe(1)
    expect(drawn.needsYou!.groups[0]!.station).toEqual({ id: "workers", title: "Workers", icon: "users" })
    const presented = presentDay({ draw: drawn } as never)
    expect(presented.count).toBe(1)
    expect(presented.subtitle).not.toContain("need")
    expect(presented.notices).toEqual([{ id: drawn.needsYou!.groups[0]!.rows[0]!.id, headline: "Workers · Rename the field · Asks", severity: "needs", opens: { sessionId: "s-a" } }])
  })

  test("pressing marks a row seen, and it stays; a worker who asks cannot be dismissed or snoozed", async () => {
    const { tend, draws } = harness()
    const day = dayWith()
    await day.loop!.run(tend, loop())
    const id = draws.at(-1)!.needsYou!.groups[0]!.rows[0]!.id
    await day.actions!.seeNeeds!.run(tend, { ids: [id] } as never, user())
    expect(draws.at(-1)!.needsYou).toMatchObject({ total: 1, newCount: 0 })
    await expect(day.actions!.dismissNeed!.run(tend, { id } as never, user())).rejects.toThrow("Someone waits on it")
    await expect(day.actions!.snoozeNeed!.run(tend, { id, until: "hour" } as never, user())).rejects.toThrow("Someone waits on it")
  })

  test("Dismiss and Snooze take a row nobody waits on off the list and the count, logged", async () => {
    const path = join(root, "day.json")
    await createDayStore(path).save({ ...EMPTY_STATE,
      blocks: [{ id: "b-1", name: { kind: "text", line: "Intake", isResolving: false }, start: at("11:00"), end: at("12:00"), reason: "", repository: "" }],
      starts: [{ state: "failed", requestId: "r-1", slot: "w", why: "no repository", block: "b-1", at: at("10:10") }, { state: "failed", requestId: "r-2", slot: "w", why: "no repository", block: "b-2", at: at("10:10") }] })
    const { tend, draws } = harness()
    const day = dayWith({ workerFeed: async () => ({ status: "fresh", at: NOW, workers: [] }) })
    await day.loop!.run(tend, loop())
    const row = draws.at(-1)!.needsYou!.groups[0]!.rows[0]!
    expect(row).toMatchObject({ word: "Start failed", canDismiss: true, canSnooze: true })
    await day.actions!.snoozeNeed!.run(tend, { id: row.id, until: "hour" } as never, user())
    expect(draws.at(-1)!.needsYou!.total).toBe(0)
    const log = (await createDayStore(path).load()).log.map((line) => line.what)
    expect(log).toContain("Snoozed · Intake · until 11:30")
  })

  test("Talk to Day opens the assistant — started if none stands — and answers the words its composer opens with; nothing is sent", async () => {
    const { tend, spawned } = harness()
    const answer = await dayWith().actions!.talkToDayAbout!.run(tend, { text: 'About "Intake": ' } as never, user())
    expect(answer).toEqual({ id: "s-day-1", text: 'About "Intake": ' })
    expect(spawned).toHaveLength(1)
    const standing: SessionSummary = { id: "s-day-7", displayName: "Day", alive: true, refs: [{ kind: ASSISTANT_REF_KIND, id: "day" }] }
    expect(await dayWith().actions!.talkToDayAbout!.run(tend, { text: "x" } as never, user([standing]))).toEqual({ id: "s-day-7", text: "x" })
  })
})

describe("every Take undoes", () => {
  test("undoing a spec Take asks Backlog to withdraw the ticket it filed, and Day forgets the spec once it has", async () => {
    const path = join(root, "day.json")
    await createDayStore(path).save({ ...EMPTY_STATE, assistantProposals: [{ id: "dp-1", kind: "spec", title: "Intake notes", notes: "", repository: "", reason: "Brian asked.", at: at("10:00"), cut: "" }] })
    const { tend, requests } = harness()
    const day = dayWith({ workerFeed: async () => ({ status: "fresh", at: NOW, workers: [] }) })
    await day.actions!.takeDayProposal!.run(tend, { id: "dp-1" } as never, user())
    const asked = requests.standing[0]!
    await requests.handle("backlog").settle({ id: asked.id, result: { item: { kind: "ticket", id: "t-9", key: "ONE-9", title: "Intake notes", isDone: false, url: "", repository: "" }, source: "Tracker · ONE", sessionId: "s-spec" } })
    await day.loop!.run(tend, tick(requests))
    expect((await createDayStore(path).load()).specs).toMatchObject([{ state: "speccing", key: "ONE-9" }])
    await day.actions!.undo!.run(tend, {} as never, user())
    const withdraw = requests.standing.find((request) => request.kind === WITHDRAW_TICKET)!
    expect(withdraw.input).toEqual({ key: "ONE-9" })
    expect((await createDayStore(path).load()).assistantProposals.map((proposal) => proposal.id)).toEqual(["dp-1"])
    await requests.handle("backlog").settle({ id: withdraw.id, result: { withdrawn: "ONE-9" } })
    await day.loop!.run(tend, tick(requests))
    const after = await createDayStore(path).load()
    expect(after.specs).toEqual([])
    expect(after.log.map((line) => line.what)).toContain("Backlog withdrew ONE-9 · Intake notes")
    await day.actions!.redo!.run(tend, {} as never, user())
    expect((await createDayStore(path).load()).undo.last).toMatchObject({ isRefused: true, reason: "A spec is not filed again by redo: take it again from Needs you." })
  })

  test("Remove the blocker asks Backlog to unblock the ticket; Day keeps Backlog's answer, undo asks it to put the blocker back, and a redo asks nothing again", async () => {
    const path = join(root, "day.json")
    await createDayStore(path).save(EMPTY_STATE)
    const { tend, requests } = harness()
    const day = dayWith({ workerFeed: async () => ({ status: "fresh", at: NOW, workers: [] }) })
    await day.actions!.removeBlocker!.run(tend, { id: "ONE-13", blockedBy: "ONE-11" } as never, user())
    const unblock = requests.standing.find((request) => request.kind === UNBLOCK)!
    expect(unblock.input).toEqual({ key: "ONE-13", blockedBy: "ONE-11" })
    await requests.handle("backlog").settle({ id: unblock.id, result: { unblocked: "ONE-13" } })
    await day.loop!.run(tend, tick(requests))
    expect((await createDayStore(path).load()).unblocks).toMatchObject([{ key: "ONE-13", blockedBy: "ONE-11", state: "unblocked" }])
    expect(requests.standing.some((request) => request.id === unblock.id)).toBe(false)
    await day.actions!.undo!.run(tend, {} as never, user())
    const reblock = requests.standing.find((request) => request.kind === REBLOCK)!
    expect(reblock.input).toEqual({ key: "ONE-13", blockedBy: "ONE-11" })
    await requests.handle("backlog").settle({ id: reblock.id, result: { reblocked: "ONE-13" } })
    await day.loop!.run(tend, tick(requests))
    const after = await createDayStore(path).load()
    expect(after.unblocks).toEqual([])
    expect(after.log.map((line) => line.what)).toContain("Backlog put back ONE-11 blocking ONE-13")
    await day.actions!.redo!.run(tend, {} as never, user())
    expect((await createDayStore(path).load()).undo.last).toMatchObject({ isRefused: true, reason: "A blocker is not removed again by redo: ask again from its row." })
  })

  test("the assistant proposes removing a blocker Backlog publishes; Brian's Take asks Backlog the same way", async () => {
    const path = join(root, "day.json")
    await createDayStore(path).save(EMPTY_STATE)
    const items = { source: "Tracker · ONE", publishedAt: NOW, items: [{ kind: "ticket" as const, id: "t-13", key: "ONE-13", title: "Split the log", isDone: false, url: "", repository: "tend", spec: "specced" as const, blockedBy: ["ONE-11"] }] }
    const { tend, requests } = harness()
    const day = dayWith({ names: { read: async () => items }, workerFeed: async () => ({ status: "fresh", at: NOW, workers: [] }) })
    const assistant = { ...(user() as object), caller: { kind: "agent", sessionId: "s-day-1" }, sessions: [{ id: "s-day-1", displayName: "Day", alive: true, refs: [{ kind: ASSISTANT_REF_KIND, id: "day" }] }] } as never
    await day.actions!.proposeUnblock!.run(tend, { key: "ONE-13", blockedBy: "ONE-11", reason: "ONE-11 only renames a field." } as never, assistant)
    const proposal = (await createDayStore(path).load()).assistantProposals[0]!
    expect(proposal).toMatchObject({ kind: "unblock", key: "ONE-13", blockedBy: "ONE-11" })
    await day.actions!.takeDayProposal!.run(tend, { id: proposal.id } as never, user())
    expect(requests.standing.filter((request) => request.kind === UNBLOCK).map((request) => request.input)).toEqual([{ key: "ONE-13", blockedBy: "ONE-11" }])
  })
})
