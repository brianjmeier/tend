import { beforeEach as resetIds } from "bun:test";
import { stationIoFixture } from "../../testing/station-io";
/**
 * DAY-06 at Day's boundary: the agents in Day's flows — the assistant, a
 * double, a meeting's reader, a Worker Day started for a block or a night
 * — note friction, attaching the facts Day holds
 * as evidence when they judge them relevant, and no other agent may; the
 * assistant alone proposes a retrospective, which waits in Needs you under
 * the station it is about; Brian's Take asks the Retrospective through a
 * `retrospect` request with the records in full; its answer is heard, logged
 * and forgotten, a refusal coming back as a row; what the Retrospective
 * found stands under the station's group with a hop to the finding.
 */

import { afterEach, beforeEach, expect, test } from "bun:test"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import type { ManagedWork, SessionSummary, Tend } from "tend"
import { requestTestKit } from "tend/testing"

import { ASSISTANT_REF_KIND } from "./assistant"
import { createDayStation, type DayDraw, type DaySeams } from "./station"
import { EXAMPLE_WORKFLOW_SETTINGS } from "./example-settings"
import { NO_RETROSPECTS, RETROSPECT, STOP_RETROSPECT, type Retrospects } from "./lib/friction"
import { asksPath, asksRecord } from "./lib/asks-record"
import { NO_ITEMS } from "./lib/published-items"
import { createWorkflowProfile } from "./lib/workflow-profile"
import { lineOf } from "./log"
import { EMPTY_STATE } from "./memory"
import { daySettingsOf } from "./settings"
import { createDayStore } from "./store"

let testIds = stationIoFixture().io.newId;
resetIds(() => { testIds = stationIoFixture().io.newId; });

const NOW = Date.parse("2026-10-01T17:00:00Z")
let root = ""
let environment: Readonly<Record<string, string>> = {}
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "day-friction-"))
  environment = { XDG_STATE_HOME: root }
})
afterEach(async () => {
  await rm(root, { recursive: true, force: true })
})

const ASSISTANT: SessionSummary = { id: "s-assistant", displayName: "Day assistant", alive: true, refs: [{ kind: ASSISTANT_REF_KIND, id: "day" }] }
const DOUBLE: SessionSummary = { id: "s-double", displayName: "Double · w-1", alive: true, refs: [{ kind: "double-for", id: "w-1" }] }
const SESSIONS = [ASSISTANT, DOUBLE]

const harness = () => {
  const draws: DayDraw[] = []
  const requests = requestTestKit({ stations: ["day", "backlog", "workers", "retrospective"] })
  const tend = {
    draw: async (draw: DayDraw) => { draws.push(draw) },
    manage: (start: () => ManagedWork<unknown>) => { const work = start(); return work.result.finally(work.teardown) },
    requests: requests.handle("day"),
    sessions: { spawn: async () => ({ id: "s-assistant" }), send: async () => {}, revive: async () => {}, await: async () => ({ kind: "session", state: "resting" }) },
    grants: { mint: async () => ({ id: "grant" }), revoke: async () => {}, calls: async () => ({ calls: [], next: null }) },
    stations: { actions: async () => [] },
  } as unknown as Tend<DayDraw>
  return { tend, draws, requests }
}

const never = (): ManagedWork<void> => ({ result: new Promise<void>(() => {}), teardown: () => {} })
const dayWith = (seams: Partial<DaySeams> = {}) => createDayStation(createWorkflowProfile(EXAMPLE_WORKFLOW_SETTINGS, stationIoFixture().io), { ...daySettingsOf({ zone: "Europe/Madrid" }, { XDG_STATE_HOME: "/nonexistent/tend-test-state" }), statePath: join(root, "day.json") }, { newId: testIds, newGoalId: testIds, ids: testIds, environment,
  now: () => NOW, names: { read: async () => NO_ITEMS }, workerFeed: async () => ({ status: "fresh", at: NOW, workers: [] }), sleep: never, assistant: true, seats: async () => [], ...seams,
})
const as = (caller: { kind: "user" } | { kind: "agent"; sessionId: string }) => ({ machine: "m", id: "day", title: "Day", sessions: SESSIONS, requests: [], asked: [], caller }) as never
const tick = (kit: ReturnType<typeof requestTestKit>) => ({ machine: "m", id: "day", title: "Day", sessions: SESSIONS, ...kit.props("day") }) as never
const rowsOf = (draw: DayDraw) => draw.needsYou!.groups.flatMap((group) => group.rows.map((row) => ({ ...row, group: group.station.title })))
const logOf = (draw: DayDraw) => draw.log.lines.map((line) => line.what)

const withLog = async () => {
  await createDayStore(join(root, "day.json")).save({ ...EMPTY_STATE, log: [lineOf(NOW - 3_600_000, "Workers refused · Tidy · no folder Later"), lineOf(NOW - 3 * 86_400_000, "An old line")] })
}

test("the agents in Day's flows note friction, attaching the facts Day offers when they judge them relevant; Brian may too; any other agent is refused", async () => {
  await withLog()
  const { tend, draws } = harness()
  const day = dayWith()
  const read = await day.actions!.frictionFacts!.run(tend, {} as never, as({ kind: "agent", sessionId: "s-assistant" })) as { facts: string[] }
  expect(read.facts).toHaveLength(1)
  expect(read.facts[0]).toContain("Workers refused · Tidy · no folder Later")
  const ref = read.facts[0]!.split(" · ")[0]!
  const noted = await day.actions!.noteFriction!.run(tend, { station: "workers", flow: "Tidy", step: "file", what: "Filing into a new folder took two tidies", why: "Workers refused a folder I had just proposed making", evidence: [ref] } as never, as({ kind: "agent", sessionId: "s-assistant" })) as { noted: string }
  expect(noted.noted).toMatch(/^fr-/)
  await day.actions!.noteFriction!.run(tend, { flow: "A double's answer", what: "The question came twice", why: "The worker asked again after my answer" } as never, as({ kind: "agent", sessionId: "s-double" }))
  await day.actions!.noteFriction!.run(tend, { flow: "Morning plan", what: "The cut ignored my meeting", why: "Brian's own note" } as never, as({ kind: "user" }))
  await expect(day.actions!.noteFriction!.run(tend, { flow: "x", what: "y", why: "z" } as never, as({ kind: "agent", sessionId: "s-stranger" }))).rejects.toThrow("Only an agent in one of Day's flows notes friction here")
  await expect(day.actions!.noteFriction!.run(tend, { flow: "x", what: "y", why: "z", evidence: ["fact:none"] } as never, as({ kind: "agent", sessionId: "s-assistant" }))).rejects.toThrow("Day holds no fact fact:none")
  await day.loop!.run(tend, tick(harness().requests))
  expect(logOf(draws.at(-1)!)).toEqual(expect.arrayContaining(["Friction noted · Workers · Tidy · Filing into a new folder took two tidies", "Friction noted · Day · A double's answer · The question came twice"]))
  const again = await day.actions!.frictionFacts!.run(tend, {} as never, as({ kind: "agent", sessionId: "s-double" })) as { noted: string[] }
  expect(again.noted).toHaveLength(3)
})

test("a Worker Day started for a block or for the night is in Day's flow too: it notes friction and reads the facts; a Worker whose start failed is not", async () => {
  await createDayStore(join(root, "day.json")).save({ ...EMPTY_STATE, starts: [
    { state: "started", requestId: "start-block", slot: "w-block", sessionId: "s-block", via: "delegate", block: "b-1", at: NOW },
    { state: "accepted", requestId: "night-e1:later:l-1", slot: "w-night", block: "b-2", at: NOW },
    { state: "failed", requestId: "start-failed", slot: "w-failed", why: "no repository", block: "b-3", at: NOW },
  ] })
  const { tend } = harness()
  const day = dayWith({ seats: async () => [
    { slot: "w-block", sessionId: "s-block", requestId: "start-block" },
    { slot: "w-night", sessionId: "s-night", requestId: "night-e1:later:l-1" },
    { slot: "w-failed", sessionId: "s-failed", requestId: "start-failed" },
  ] })
  const noted = await day.actions!.noteFriction!.run(tend, { flow: "Block", what: "The brief named the wrong repository", why: "I had to ask" } as never, as({ kind: "agent", sessionId: "s-block" })) as { noted: string }
  expect(noted.noted).toMatch(/^fr-/)
  await day.actions!.noteFriction!.run(tend, { flow: "Night", what: "The item's note was cut off", why: "I guessed the rest" } as never, as({ kind: "agent", sessionId: "s-night" }))
  const read = await day.actions!.frictionFacts!.run(tend, {} as never, as({ kind: "agent", sessionId: "s-night" })) as { noted: string[] }
  expect(read.noted).toHaveLength(2)
  await expect(day.actions!.noteFriction!.run(tend, { flow: "x", what: "y", why: "z" } as never, as({ kind: "agent", sessionId: "s-failed" }))).rejects.toThrow("Only an agent in one of Day's flows notes friction here")
  await expect(day.actions!.frictionFacts!.run(tend, {} as never, as({ kind: "agent", sessionId: "s-failed" }))).rejects.toThrow("Only an agent in one of Day's flows notes friction here")
})

test("only the assistant proposes a retrospective; it waits under the station's group, never automatic; Take asks the Retrospective with the records in full; its answer is logged and forgotten", async () => {
  const { tend, draws, requests } = harness()
  const day = dayWith()
  const { noted } = await day.actions!.noteFriction!.run(tend, { station: "workers", flow: "Tidy", what: "Filing took two tidies", why: "A folder was refused" } as never, as({ kind: "agent", sessionId: "s-assistant" })) as { noted: string }
  await expect(day.actions!.proposeRetrospective!.run(tend, { station: "workers", records: [noted], why: "w" } as never, as({ kind: "agent", sessionId: "s-double" }))).rejects.toThrow("Only Day's assistant")
  await day.actions!.proposeRetrospective!.run(tend, { station: "workers", records: [noted], why: "Tidy refused a folder twice this week" } as never, as({ kind: "agent", sessionId: "s-assistant" }))
  await day.loop!.run(tend, tick(requests))
  expect(requests.props("retrospective").requests).toEqual([])
  const row = rowsOf(draws.at(-1)!).find((each) => each.id.startsWith("retro-proposal:"))!
  expect(row).toMatchObject({ group: "Workers", title: "Run a retrospective on Workers?", word: "Friction", headline: "1 record · Tidy refused a folder twice this week", lead: { action: "takeRetrospective", label: "Take" } })
  await day.actions![row.lead!.action]!.run(tend, { id: row.target } as never, as({ kind: "user" }))
  const [asked] = requests.props("retrospective").requests
  expect(asked).toMatchObject({ id: row.target, kind: RETROSPECT, input: { station: "workers", title: "Workers", why: "Tidy refused a folder twice this week", records: [{ id: noted, station: "workers", flow: "Tidy", by: "s-assistant" }] } })
  expect(rowsOf(draws.at(-1)!).find((each) => each.id.startsWith("retro-proposal:"))).toBeUndefined()
  await requests.handle("retrospective").settle({ id: asked!.id, result: { accepted: true, run: "friction-1" } })
  await day.loop!.run(tend, tick(requests))
  expect(logOf(draws.at(-1)!)).toEqual(expect.arrayContaining(["Day proposed a retrospective on Workers", "Asked the Retrospective about Workers's friction", "Retrospective started on Workers's friction · friction-1"]))
  expect(requests.props("day").asked).toEqual([])
})

test("a Take undoes, asking first: undo asks the Retrospective to stop the run's worker and archive the run, logged; redo asks nothing again", async () => {
  const { tend, draws, requests } = harness()
  const day = dayWith()
  const { noted } = await day.actions!.noteFriction!.run(tend, { station: "workers", flow: "Tidy", what: "Filing took two tidies", why: "A folder was refused" } as never, as({ kind: "agent", sessionId: "s-assistant" })) as { noted: string }
  const { proposed } = await day.actions!.proposeRetrospective!.run(tend, { station: "workers", records: [noted], why: "Tidy refused a folder twice" } as never, as({ kind: "agent", sessionId: "s-assistant" })) as { proposed: string }
  await day.actions!.takeRetrospective!.run(tend, { id: proposed } as never, as({ kind: "user" }))
  expect(draws.at(-1)!.corner).toMatchObject({ words: "Take · retrospective on Workers", press: { action: "undo" } })
  expect(draws.at(-1)!.undoAsks).toBe("Undo the retrospective on Workers? The Retrospective stops its worker and archives the run.")
  await expect(day.actions!.undo!.run(tend, {} as never, as({ kind: "user" }))).rejects.toThrow("Undoing this Take stops the Retrospective's run: confirm it.")
  await requests.handle("retrospective").settle({ id: proposed, result: { accepted: true, run: "friction-1" } })
  await day.loop!.run(tend, tick(requests))
  await day.actions!.undo!.run(tend, { confirmed: true } as never, as({ kind: "user" }))
  expect(requests.props("retrospective").requests).toEqual([expect.objectContaining({ id: `stop-${proposed}`, kind: STOP_RETROSPECT, input: { request: proposed } })])
  expect(logOf(draws.at(-1)!)).toEqual(expect.arrayContaining(["undone · Take · retrospective on Workers", "Asked the Retrospective to stop its run on Workers"]))
  expect(draws.at(-1)!.undoAsks).toBe("")
  await day.actions!.redo!.run(tend, {} as never, as({ kind: "user" }))
  expect(draws.at(-1)!.corner.reason).toBe("A retrospective is not asked again by redo: the assistant may propose it again.")
  expect(requests.props("retrospective").requests).toHaveLength(1)
  await requests.handle("retrospective").settle({ id: `stop-${proposed}`, result: { stopped: true, run: "friction-1", withdrawn: ["ask:a"], allowed: ["ask:b"] } })
  await day.loop!.run(tend, tick(requests))
  expect(logOf(draws.at(-1)!)).toContain("Retrospective on Workers's friction stopped · its run friction-1 archived · 1 staged change withdrawn · 1 allowed change kept · its friction is back in Needs you")
  expect(requests.props("day").asked).toEqual([])
  const back = rowsOf(draws.at(-1)!).filter((each) => each.id.startsWith("retro-"))
  expect(back).toEqual([expect.objectContaining({ group: "Workers", title: "Run a retrospective on Workers?", word: "Friction", headline: "1 record · Tidy refused a folder twice", lead: expect.objectContaining({ action: "takeRetrospective" }) })])
  expect(back[0]!.target).not.toBe(proposed)
  await day.actions!.takeRetrospective!.run(tend, { id: back[0]!.target } as never, as({ kind: "user" }))
  expect(requests.props("retrospective").requests.at(-1)).toMatchObject({ id: back[0]!.target, kind: RETROSPECT, input: { station: "workers", records: [{ id: noted }] } })
})

test("Brian's ruling 2026-10-01: undoing a run never discards the issues — the friction comes back to Needs you; the run's staged changes leave it, a change he allowed stays, another run's waits on", async () => {
  const { tend, draws, requests } = harness()
  let published: Retrospects = NO_RETROSPECTS
  const day = dayWith({ retrospects: async () => published })
  const { noted } = await day.actions!.noteFriction!.run(tend, { station: "workers", flow: "Tidy", what: "Filing took two tidies", why: "A folder was refused" } as never, as({ kind: "agent", sessionId: "s-assistant" })) as { noted: string }
  const { proposed } = await day.actions!.proposeRetrospective!.run(tend, { station: "workers", records: [noted], why: "Tidy refused a folder twice" } as never, as({ kind: "agent", sessionId: "s-assistant" })) as { proposed: string }
  await day.actions!.takeRetrospective!.run(tend, { id: proposed } as never, as({ kind: "user" }))
  await requests.handle("retrospective").settle({ id: proposed, result: { accepted: true, run: "friction-1" } })
  const run = (requestId: string, runId: string, session: string) => ({ requestId, run: runId, station: "workers", session, state: "working" as const, findings: [], improvements: [] })
  published = { publishedAt: NOW, runs: [run(proposed, "friction-1", "s-run-1"), run("rp-other", "friction-2", "s-run-2")] }
  const asks = asksRecord({ path: asksPath(environment), now: () => new Date(NOW).toISOString() })
  const stage = (id: string, from: string) => asks.open({ id, from: { kind: "session", id: from }, about: { kind: "station", id: "workers" }, to: { kind: "you" }, question: `Replace station workers: ${id}?`, kind: "confirm", options: [], askedAt: "2026-10-01T08:00:00.000Z" })
  stage("ask:waiting", "s-run-1")
  stage("ask:other-run", "s-run-2")
  await day.loop!.run(tend, tick(requests))
  expect(rowsOf(draws.at(-1)!).filter((each) => each.id.startsWith("replacement:")).map((each) => each.id).sort()).toEqual(["replacement:ask:other-run", "replacement:ask:waiting"])
  await day.actions!.undo!.run(tend, { confirmed: true } as never, as({ kind: "user" }))
  asks.settle("ask:waiting", { by: { kind: "you" }, value: null, confirmed: false })
  published = { publishedAt: NOW, runs: [run("rp-other", "friction-2", "s-run-2")] }
  await requests.handle("retrospective").settle({ id: `stop-${proposed}`, result: { stopped: true, run: "friction-1", withdrawn: ["ask:waiting"], allowed: [] } })
  await day.loop!.run(tend, tick(requests))
  const rows = rowsOf(draws.at(-1)!)
  expect(rows.filter((each) => each.id.startsWith("replacement:")).map((each) => each.id)).toEqual(["replacement:ask:other-run"])
  expect(rows.filter((each) => each.id.startsWith("retro-proposal:"))).toEqual([expect.objectContaining({ group: "Workers", headline: "1 record · Tidy refused a folder twice" })])
  expect(logOf(draws.at(-1)!)).toContain("Retrospective on Workers's friction stopped · its run friction-1 archived · 1 staged change withdrawn · 0 allowed changes kept · its friction is back in Needs you")
})

test("a refusal comes back as a row Brian takes again; Drop takes a proposal away", async () => {
  const { tend, draws, requests } = harness()
  const day = dayWith()
  const { noted } = await day.actions!.noteFriction!.run(tend, { flow: "Night", what: "Two starts refused", why: "No repository" } as never, as({ kind: "agent", sessionId: "s-assistant" })) as { noted: string }
  const { proposed } = await day.actions!.proposeRetrospective!.run(tend, { station: "day", records: [noted], why: "Night refused twice" } as never, as({ kind: "agent", sessionId: "s-assistant" })) as { proposed: string }
  await day.actions!.takeRetrospective!.run(tend, { id: proposed } as never, as({ kind: "user" }))
  await requests.handle("retrospective").settle({ id: proposed, refusal: "Retrospective has no program." })
  await day.loop!.run(tend, tick(requests))
  const refused = rowsOf(draws.at(-1)!).find((each) => each.id.startsWith("retro-refused:"))!
  expect(refused).toMatchObject({ group: "Day", word: "Refused", headline: "Retrospective has no program.", lead: { action: "takeRetrospective" } })
  await day.actions!.dropRetrospective!.run(tend, { id: proposed } as never, as({ kind: "user" }))
  expect(rowsOf(draws.at(-1)!).filter((each) => each.id.startsWith("retro-"))).toEqual([])
})

test("what the Retrospective found on a station's friction stands under that station's group, the hop the finding's desk", async () => {
  const retrospects: Retrospects = { publishedAt: NOW, runs: [{ requestId: "rp-1", run: "friction-rp-1", station: "workers", session: "s-retro", state: "reported",
    findings: [{ id: "friction-rp-1:f0", severity: "high", subject: "Tidy · file", what: "A new folder cannot be filed into in one tidy" }], improvements: [] }] }
  const { tend, draws, requests } = harness()
  await dayWith({ retrospects: async () => retrospects }).loop!.run(tend, tick(requests))
  expect(rowsOf(draws.at(-1)!).find((each) => each.id === "retro-finding:friction-rp-1:f0")).toMatchObject({
    group: "Workers", title: "A new folder cannot be filed into in one tidy", word: "Finding", headline: "High · Tidy · file",
    hop: { lead: { label: "Open in Retrospective", to: { kind: "desk", station: "retrospective", desk: "friction-rp-1:f0" } } },
  })
  const { draws: none } = harness()
  await dayWith({ retrospects: async () => NO_RETROSPECTS }).loop!.run({ ...tend, draw: async (draw: DayDraw) => { none.push(draw) } } as never, tick(requests))
  expect(rowsOf(none.at(-1)!).filter((each) => each.id.startsWith("retro-"))).toEqual([])
})
