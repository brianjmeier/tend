/**
 * What the assistant may do (DAY-05, ADR 2026-10-01 one action seam): Brian
 * ticks station actions in Day's settings; a ticked one rides the assistant's
 * reviewed reach grant, Day's review letting it through while it stays
 * ticked; an unticked one is a proposal whose Take presses the owning
 * station's own action as Brian. The assistant works in the main checkout and
 * stages station changes behind Brian's Allow.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import type { ManagedWork, SessionSummary, StationActionListing, Tend } from "tend"
import { requestTestKit } from "tend/testing"

import { ASSISTANT_REF_KIND } from "./assistant"
import { createDayStation, type DayDraw, type DaySeams } from "./station"
import { EXAMPLE_WORKFLOW_SETTINGS } from "./example-settings"
import { asksPath, asksRecord } from "./lib/asks-record"
import { NO_ITEMS } from "./lib/published-items"
import { createWorkflowProfile } from "./lib/workflow-profile"
import { daySettingsOf } from "./settings"
import { createDayStore } from "./store"

const NOW = Date.parse("2026-10-01T08:30:00Z")
let root = ""
let environment: Readonly<Record<string, string>> = {}
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "day-reach-"))
  environment = { XDG_STATE_HOME: root }
})
afterEach(async () => {
  await rm(root, { recursive: true, force: true })
})

const listing = (station: string, action: string, extra: Partial<StationActionListing> = {}): StationActionListing =>
  ({ station, stationTitle: station === "prs" ? "Pull Requests" : station, action, operation: `actions.${station}.${action}`, description: `${action} it.`, access: "user", delegable: true, runsOn: "here", ...extra })
const LISTINGS: StationActionListing[] = [
  listing("prs", "close", { title: "Close pull request", confirm: "confirmed", effect: "outside" }),
  listing("prs", "mute"),
  listing("workers", "replyToWorker", { grantResource: "workerId" }),
  listing("workers", "replaceStation", { access: "station" }),
]

type Minted = { sessionId: string; for: string; resources: string[]; operations: string[]; epoch: string; review?: string }

const harness = () => {
  const draws: DayDraw[] = []
  const spawned: { conversation?: { prompt?: string; cwd?: string; skills?: { name: string; source: string }[] } }[] = []
  const minted: Minted[] = []
  const revoked: { sessionId: string; epoch: string }[] = []
  const requests = requestTestKit({ stations: ["day", "backlog"] })
  const tend = {
    requests: requests.handle("day"),
    draw: async (draw: DayDraw) => { draws.push(draw) },
    manage: (start: () => ManagedWork<unknown>) => { const work = start(); return work.result.finally(work.teardown) },
    sessions: {
      spawn: async (input: { conversation?: { prompt?: string; cwd?: string; skills?: { name: string; source: string }[] } }) => { spawned.push(input); return { id: "s-1" } },
      send: async () => {},
      revive: async () => {},
    },
    stations: { actions: async () => LISTINGS },
    grants: {
      mint: async (input: Minted) => { minted.push(input); return { id: `grant-${minted.length}` } },
      revoke: async (input: { sessionId: string; epoch: string }) => { revoked.push(input) },
      calls: async () => ({ calls: [], next: null }),
    },
  } as unknown as Tend<DayDraw>
  return { tend, draws, spawned, minted, revoked }
}

const never = (): ManagedWork<void> => ({ result: new Promise<void>(() => {}), teardown: () => {} })
const dayWith = (seams: Partial<DaySeams> = {}, settings: Record<string, string> = {}) => createDayStation(createWorkflowProfile(EXAMPLE_WORKFLOW_SETTINGS), { ...daySettingsOf({ zone: "Europe/Madrid", ...settings }, { XDG_STATE_HOME: "/nonexistent/tend-test-state" }), statePath: join(root, "day.json") }, { environment,
  now: () => NOW, names: { read: async () => NO_ITEMS }, workerFeed: async () => ({ status: "fresh", at: NOW, workers: [] }), sleep: never, assistant: true, ...seams,
})
const assistant: SessionSummary = { id: "s-1", displayName: "Day assistant", alive: true, refs: [{ kind: ASSISTANT_REF_KIND, id: "day" }] }
const props = (caller: { kind: "user" } | { kind: "agent"; sessionId: string } = { kind: "user" }) => ({ machine: "m", id: "day", title: "Day", sessions: [assistant], requests: [], asked: [], caller }) as never
const loopProps = () => ({ machine: "m", id: "day", title: "Day", sessions: [assistant], requests: [], asked: [] }) as never
const reachGrants = (minted: readonly Minted[]) => minted.filter((each) => each.epoch.startsWith("assistant-reach-"))
const review = (station: ReturnType<typeof dayWith>, tend: Tend<DayDraw>, epoch: string, operation: string) =>
  station.grantReview!.review(tend, { grant: { id: "g", epoch, resources: ["@action"], operations: [operation] }, call: { sessionId: "s-1", operation, resource: "@action", input: {} } }, loopProps())

describe("what the assistant may do", () => {
  test("the tick grants the assistant Workers' replacement verbs under a reviewed grant of its own, and Day draws what it can do and every listed action in the group Brian switches (DAY-08)", async () => {
    const station = dayWith()
    const { tend, draws, minted } = harness()
    await station.loop!.run(tend, loopProps())
    expect(reachGrants(minted)).toEqual([{ sessionId: "s-1", for: "user", resources: ["@action"], epoch: "assistant-reach-1", review: "issuer",
      operations: ["actions.workers.landReplacement", "actions.workers.replaceStation", "actions.workers.stationSource"] }])
    const reach = draws.at(-1)!.assistant!.reach!
    expect(reach.canDo[0]).toBe("Read your day, your Goals, Backlog and every worker's conversation")
    expect(reach.groups.map((group) => [group.title, group.held, group.on, group.operations, group.actions.map((action) => [action.title, action.isAllowed, action.held])])).toEqual([
      ["Act in other stations", "", 0, ["actions.prs.mute"], [["mute", false, ""], ["replyToWorker", false, "Granted by workers"]]],
      ["Reach outside Tend or delete", "", 0, ["actions.prs.close"], [["Close pull request", false, ""]]],
      ["Change a station's code", "Always", 1, [], [["replaceStation", true, "Always"]]],
    ])
    expect(JSON.stringify(reach)).not.toContain("workerId")
  })

  test("a tick lets the assistant call it under a fresh epoch, the old revoked; Day's review lets it through while it stays ticked", async () => {
    const station = dayWith()
    const { tend, minted, revoked } = harness()
    await station.loop!.run(tend, loopProps())
    expect(await station.actions!.allowAssistant!.run(tend, { operations: ["actions.prs.mute"], isAllowed: true } as never, props())).toEqual({ allowed: ["actions.prs.mute"] })
    expect(reachGrants(minted).at(-1)).toMatchObject({ epoch: "assistant-reach-2", operations: ["actions.prs.mute", "actions.workers.landReplacement", "actions.workers.replaceStation", "actions.workers.stationSource"] })
    expect(revoked).toEqual([{ sessionId: "s-1", epoch: "assistant-reach-1" }])
    expect(await review(station, tend, "assistant-reach-2", "actions.prs.mute")).toEqual({ allow: true })
    expect(await review(station, tend, "assistant-reach-2", "actions.workers.replaceStation")).toEqual({ allow: true })
    await station.actions!.allowAssistant!.run(tend, { operations: ["actions.prs.mute"], isAllowed: false } as never, props())
    expect(await review(station, tend, "assistant-reach-2", "actions.prs.mute")).not.toEqual({ allow: true })
    expect((await createDayStore(join(root, "day.json")).load()).log.map((line) => line.what)).toContain("The assistant proposes · actions.prs.mute")
  })

  test("a ticked act that reaches outside Tend or deletes still passes the assistant's standing checker; another ticked one is an if", async () => {
    const station = dayWith()
    const { tend } = harness()
    await station.loop!.run(tend, loopProps())
    await station.actions!.allowAssistant!.run(tend, { operations: ["actions.prs.close"], isAllowed: true } as never, props())
    await station.actions!.allowAssistant!.run(tend, { operations: ["actions.prs.mute"], isAllowed: true } as never, props())
    expect(await review(station, tend, "assistant-reach-3", "actions.prs.mute")).toEqual({ allow: true })
    const judged = await review(station, tend, "assistant-reach-3", "actions.prs.close")
    expect(judged).toMatchObject({ allow: false })
    expect((judged as { reason: string }).reason).toContain("The review could not finish")
  })

  test("a group's switch lets the assistant call every action in it at once, under one fresh epoch; switched off, they are proposals again", async () => {
    const station = dayWith()
    const { tend, draws, minted } = harness()
    await station.loop!.run(tend, loopProps())
    const outside = draws.at(-1)!.assistant!.reach!.groups.find((group) => group.title === "Act in other stations")!
    expect(await station.actions!.allowAssistant!.run(tend, { operations: outside.operations, isAllowed: true } as never, props())).toEqual({ allowed: ["actions.prs.mute"] })
    expect(reachGrants(minted).at(-1)).toMatchObject({ epoch: "assistant-reach-2" })
    expect(draws.at(-1)!.assistant!.reach!.groups.find((group) => group.title === "Act in other stations")!.on).toBe(1)
    expect(await station.actions!.allowAssistant!.run(tend, { operations: outside.operations, isAllowed: false } as never, props())).toEqual({ allowed: [] })
  })

  test("DAY-07: an action on another machine stands in its group saying where it runs, proposals only — never a switch, never callable, still the assistant's to propose", async () => {
    const station = dayWith()
    const { tend, draws } = harness()
    const remote = listing("shells", "openShell", { title: "Open a shell", stationTitle: "Shells", runsOn: { host: "dev-brian" } })
    LISTINGS.push(remote)
    try {
      await station.loop!.run(tend, loopProps())
      const group = draws.at(-1)!.assistant!.reach!.groups.find((each) => each.title === "Act in other stations")!
      expect(group.actions.find((action) => action.operation === "actions.shells.openShell")).toMatchObject({ isAllowed: false, held: "Runs on dev-brian — proposals only for now" })
      expect(group.operations).not.toContain("actions.shells.openShell")
      await expect(station.actions!.allowAssistant!.run(tend, { operations: ["actions.shells.openShell"], isAllowed: true } as never, props()))
        .rejects.toThrow("Open a shell: runs on dev-brian — proposals only for now.")
      await station.actions!.proposeAction!.run(tend, { station: "shells", action: "openShell", reason: "Brian asked for a shell there." } as never, props({ kind: "agent", sessionId: "s-1" }))
      expect(draws.at(-1)!.needsYou!.groups.flatMap((each) => each.rows).find((row) => row.title === "Open a shell")).toMatchObject({ word: "Action proposed", lead: { label: "Take", elsewhere: { station: "shells" } } })
    } finally {
      LISTINGS.pop()
    }
  })

  test("an action granted per resource, or one no station lists, is not ticked", async () => {
    const { tend } = harness()
    const station = dayWith()
    await expect(station.actions!.allowAssistant!.run(tend, { operations: ["actions.workers.replyToWorker"], isAllowed: true } as never, props())).rejects.toThrow("replyToWorker: granted by workers, not here.")
    await expect(station.actions!.allowAssistant!.run(tend, { operations: ["actions.prs.nothing"], isAllowed: true } as never, props())).rejects.toThrow("No running station lists actions.prs.nothing.")
  })

  test("an unticked action is the assistant's proposal: its Take presses the owning station's action as Brian, asking its confirmation, then Day takes it off", async () => {
    const station = dayWith()
    const { tend, draws } = harness()
    await expect(station.actions!.proposeAction!.run(tend, { station: "prs", action: "close", input: JSON.stringify({ pr: 7, confirmed: true }), reason: "Superseded." } as never, props({ kind: "agent", sessionId: "s-1" })))
      .rejects.toThrow("Leave confirmed out")
    await station.actions!.proposeAction!.run(tend, { station: "prs", action: "close", input: JSON.stringify({ pr: 7 }), reason: "Superseded by #9." } as never, props({ kind: "agent", sessionId: "s-1" }))
    const row = draws.at(-1)!.needsYou!.groups.flatMap((group) => group.rows).find((each) => each.title === "Close pull request")!
    expect(row).toMatchObject({ word: "Action proposed", input: { pr: 7 },
      lead: { action: "close", label: "Take", elsewhere: { station: "prs", after: "tookAction", confirm: { field: "confirmed", question: "Pull Requests: Close pull request?" } } } })
    await expect(station.actions!.takeDayProposal!.run(tend, { id: row.target } as never, props())).rejects.toThrow("take it on the Day page")
    await station.actions!.tookAction!.run(tend, { id: row.target } as never, props())
    const state = await createDayStore(join(root, "day.json")).load()
    expect(state.assistantProposals).toEqual([])
    expect(state.log.at(-1)!.what).toBe("Took · Pull Requests · Close pull request")
  })

  test("Brian's reach picker is his own: no agent may change what an agent holds", () => {
    const station = dayWith()
    expect(station.actions!.allowAssistant).toMatchObject({ access: "user" })
    expect(station.actions!.allowAssistant).not.toHaveProperty("delegable")
  })

  test("the assistant starts in the checkout Day's settings name", async () => {
    const { tend, spawned } = harness()
    await dayWith({}, { assistantCheckout: "/Users/brian/dev/tend" }).actions!.openAssistant!.run(tend, {} as never, { ...(props() as object), sessions: [] } as never)
    expect(spawned[0]!.conversation).toMatchObject({ cwd: "/Users/brian/dev/tend" })
    expect(spawned[0]!.conversation!.skills?.[0]?.source).toContain("never run a shell command that acts outside Tend")
  })

  test("a station change the assistant staged waits in Needs you on Brian's Allow, Workers' own answer pressed as him", async () => {
    const station = dayWith()
    const { tend, draws } = harness()
    await station.actions!.openAssistant!.run(tend, {} as never, props())
    asksRecord({ path: asksPath(environment), now: () => new Date(NOW).toISOString() }).open({ id: "ask:1", from: { kind: "session", id: "s-1" }, about: { kind: "station", id: "prs" }, to: { kind: "you" }, question: "Replace station prs: Mute quieter?\n\nbody", kind: "confirm", options: [], askedAt: "2026-10-01T08:00:00.000Z" })
    await station.loop!.run(tend, loopProps())
    const row = draws.at(-1)!.needsYou!.groups.flatMap((group) => group.rows).find((each) => each.id === "replacement:ask:1")!
    expect(row).toMatchObject({ title: "Replace station prs: Mute quieter?", isBlocked: true, input: { sessionId: "s-1", requestId: "ask:1", confirmed: true },
      station: { id: "prs", title: "Pull Requests" }, headline: "Day's assistant · lands only on your Allow",
      lead: { action: "answer", label: "Allow", elsewhere: { station: "workers" } } })
    expect(row.menu).toEqual([{ label: "Refuse", action: "answer", danger: true, elsewhere: { station: "workers", input: { sessionId: "s-1", requestId: "ask:1", confirmed: false } } }])
  })

  test("DAY-06: a change a double or the Retrospective's friction run staged waits the same way, under the group of the station it changes; a change from any other session is not Day's to show", async () => {
    const retrospects = { publishedAt: NOW, runs: [{ requestId: "rp-1", run: "friction-rp-1", station: "workers", session: "s-retro", state: "reported" as const, findings: [], improvements: [] }] }
    const station = dayWith({ retrospects: async () => retrospects })
    const { tend, draws } = harness()
    const double: SessionSummary = { id: "s-double", displayName: "Double · w-1", alive: true, refs: [{ kind: "double-for", id: "w-1" }] }
    const ask = (id: string, from: string, station: string) => asksRecord({ path: asksPath(environment), now: () => new Date(NOW).toISOString() }).open({ id, from: { kind: "session", id: from }, about: { kind: "station", id: station }, to: { kind: "you" }, question: `Replace station ${station}: ${id}?`, kind: "confirm", options: [], askedAt: "2026-10-01T08:00:00.000Z" })
    ask("ask:d", "s-double", "day")
    ask("ask:r", "s-retro", "workers")
    ask("ask:x", "s-stranger", "workers")
    await station.loop!.run(tend, { ...(loopProps() as object), sessions: [assistant, double] } as never)
    const rows = draws.at(-1)!.needsYou!.groups.flatMap((group) => group.rows.map((row) => ({ ...row, group: group.station.title })))
    expect(rows.find((row) => row.id === "replacement:ask:d")).toMatchObject({ group: "Day", headline: "A double · lands only on your Allow", hop: { lead: { label: "Talk to the double", to: { kind: "session", sessionId: "s-double" } } } })
    expect(rows.find((row) => row.id === "replacement:ask:r")).toMatchObject({ group: "Workers", headline: "The Retrospective · lands only on your Allow", input: { sessionId: "s-retro", requestId: "ask:r", confirmed: true } })
    expect(rows.find((row) => row.id === "replacement:ask:x")).toBeUndefined()
  })
})
