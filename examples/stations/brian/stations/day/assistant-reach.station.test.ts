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
import { createDayContext, type DayDraw, type DaySeams } from "./context"
import { EXAMPLE_WORKFLOW_SETTINGS } from "./example-settings"
import { asksRecord } from "./lib/asks-record"
import { NO_ITEMS } from "./lib/published-items"
import { createWorkflowProfile } from "./lib/workflow-profile"
import { daySettingsOf } from "./settings"
import { createDayStore } from "./store"

const NOW = Date.parse("2026-10-01T08:30:00Z")
let root = ""
let previousState: string | undefined
beforeEach(async () => {
  previousState = process.env.XDG_STATE_HOME
  root = await mkdtemp(join(tmpdir(), "day-reach-"))
  process.env.XDG_STATE_HOME = root
})
afterEach(async () => {
  if (previousState === undefined) delete process.env.XDG_STATE_HOME
  else process.env.XDG_STATE_HOME = previousState
  await rm(root, { recursive: true, force: true })
})

const listing = (station: string, action: string, extra: Partial<StationActionListing> = {}): StationActionListing =>
  ({ station, stationTitle: station === "prs" ? "Pull Requests" : station, action, operation: `actions.${station}.${action}`, description: `${action} it.`, access: "user", delegable: true, ...extra })
const LISTINGS: StationActionListing[] = [
  listing("prs", "close", { title: "Close pull request", confirm: "confirmed", effect: "outside" }),
  listing("prs", "mute"),
  listing("workers", "replyToWorker", { grantResource: "workerId" }),
  listing("workers", "replaceContext", { access: "context" }),
]

type Minted = { sessionId: string; for: string; resources: string[]; operations: string[]; epoch: string; review?: string }

const harness = () => {
  const draws: DayDraw[] = []
  const spawned: { conversation?: { prompt?: string; cwd?: string } }[] = []
  const minted: Minted[] = []
  const revoked: { sessionId: string; epoch: string }[] = []
  const requests = requestTestKit({ contexts: ["day", "backlog"] })
  const tend = {
    requests: requests.handle("day"),
    draw: async (draw: DayDraw) => { draws.push(draw) },
    manage: (start: () => ManagedWork<unknown>) => { const work = start(); return work.result.finally(work.teardown) },
    sessions: {
      spawn: async (input: { conversation?: { prompt?: string; cwd?: string } }) => { spawned.push(input); return { id: "s-1" } },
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
const dayWith = (seams: DaySeams = {}, settings: Record<string, string> = {}) => createDayContext(createWorkflowProfile(EXAMPLE_WORKFLOW_SETTINGS), { ...daySettingsOf({ zone: "Europe/Madrid", ...settings }, {}), statePath: join(root, "day.json") }, {
  now: () => NOW, names: { read: async () => NO_ITEMS }, workerFeed: async () => ({ status: "fresh", at: NOW, workers: [] }), sleep: never, assistant: true, ...seams,
})
const assistant: SessionSummary = { id: "s-1", displayName: "Day assistant", alive: true, refs: [{ kind: ASSISTANT_REF_KIND, id: "day" }] }
const props = (caller: { kind: "user" } | { kind: "agent"; sessionId: string } = { kind: "user" }) => ({ machine: "m", id: "day", title: "Day", sessions: [assistant], requests: [], asked: [], caller }) as never
const loopProps = () => ({ machine: "m", id: "day", title: "Day", sessions: [assistant], requests: [], asked: [] }) as never
const reachGrants = (minted: readonly Minted[]) => minted.filter((each) => each.epoch.startsWith("assistant-reach-"))
const review = (station: ReturnType<typeof dayWith>, tend: Tend<DayDraw>, epoch: string, operation: string) =>
  station.grantReview!.review(tend, { grant: { id: "g", epoch, resources: ["@action"], operations: [operation] }, call: { sessionId: "s-1", operation, resource: "@action", input: {} } }, loopProps())

describe("what the assistant may do", () => {
  test("the tick grants the assistant Workers' replacement verbs under a reviewed grant of its own, and Day draws every listed action to tick", async () => {
    const station = dayWith()
    const { tend, draws, minted } = harness()
    await station.loop!.run(tend, loopProps())
    expect(reachGrants(minted)).toEqual([{ sessionId: "s-1", for: "user", resources: ["@action"], epoch: "assistant-reach-1", review: "issuer",
      operations: ["actions.workers.contextSource", "actions.workers.landReplacement", "actions.workers.replaceContext"] }])
    expect(draws.at(-1)!.assistant!.reach!.stations.map((each) => [each.station, each.actions.map((action) => [action.title, action.isAllowed, action.reason !== undefined])])).toEqual([
      ["prs", [["Close pull request", false, false], ["mute", false, false]]],
      ["workers", [["replyToWorker", false, false], ["replaceContext", true, true]]],
    ])
    expect(draws.at(-1)!.assistant!.reach!.stations[1]!.actions[0]!.unoffered).toBe("Granted per workerId, to nobody yet: each station decides later which of these it offers its agents.")
  })

  test("a tick lets the assistant call it under a fresh epoch, the old revoked; Day's review lets it through while it stays ticked", async () => {
    const station = dayWith()
    const { tend, minted, revoked } = harness()
    await station.loop!.run(tend, loopProps())
    expect(await station.actions!.allowAssistant!.run(tend, { operation: "actions.prs.mute", isAllowed: true } as never, props())).toEqual({ allowed: ["actions.prs.mute"] })
    expect(reachGrants(minted).at(-1)).toMatchObject({ epoch: "assistant-reach-2", operations: ["actions.prs.mute", "actions.workers.contextSource", "actions.workers.landReplacement", "actions.workers.replaceContext"] })
    expect(revoked).toEqual([{ sessionId: "s-1", epoch: "assistant-reach-1" }])
    expect(await review(station, tend, "assistant-reach-2", "actions.prs.mute")).toEqual({ allow: true })
    expect(await review(station, tend, "assistant-reach-2", "actions.workers.replaceContext")).toEqual({ allow: true })
    await station.actions!.allowAssistant!.run(tend, { operation: "actions.prs.mute", isAllowed: false } as never, props())
    expect(await review(station, tend, "assistant-reach-2", "actions.prs.mute")).not.toEqual({ allow: true })
    expect((await createDayStore(join(root, "day.json")).load()).log.map((line) => line.what)).toContain("The assistant proposes · actions.prs.mute")
  })

  test("a ticked act that reaches outside Tend or deletes still passes the assistant's standing checker; another ticked one is an if", async () => {
    const station = dayWith()
    const { tend } = harness()
    await station.loop!.run(tend, loopProps())
    await station.actions!.allowAssistant!.run(tend, { operation: "actions.prs.close", isAllowed: true } as never, props())
    await station.actions!.allowAssistant!.run(tend, { operation: "actions.prs.mute", isAllowed: true } as never, props())
    expect(await review(station, tend, "assistant-reach-3", "actions.prs.mute")).toEqual({ allow: true })
    const judged = await review(station, tend, "assistant-reach-3", "actions.prs.close")
    expect(judged).toMatchObject({ allow: false })
    expect((judged as { reason: string }).reason).toContain("The review could not finish")
  })

  test("an action granted per resource, or one no station lists, is not ticked", async () => {
    const { tend } = harness()
    const station = dayWith()
    await expect(station.actions!.allowAssistant!.run(tend, { operation: "actions.workers.replyToWorker", isAllowed: true } as never, props())).rejects.toThrow("Granted per workerId")
    await expect(station.actions!.allowAssistant!.run(tend, { operation: "actions.prs.nothing", isAllowed: true } as never, props())).rejects.toThrow("No running station lists actions.prs.nothing.")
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
    expect(spawned[0]!.conversation!.prompt).toContain("never run a shell command that acts outside Tend")
  })

  test("a station change the assistant staged waits in Needs you on Brian's Allow, Workers' own answer pressed as him", async () => {
    const station = dayWith()
    const { tend, draws } = harness()
    await station.actions!.openAssistant!.run(tend, {} as never, props())
    asksRecord().open({ id: "ask:1", from: { kind: "session", id: "s-1" }, about: { kind: "context", id: "prs" }, to: { kind: "you" }, question: "Replace context prs: Mute quieter?\n\nbody", kind: "confirm", options: [], askedAt: "2026-10-01T08:00:00.000Z" })
    await station.loop!.run(tend, loopProps())
    const row = draws.at(-1)!.needsYou!.groups.flatMap((group) => group.rows).find((each) => each.id === "replacement:ask:1")!
    expect(row).toMatchObject({ title: "Replace context prs: Mute quieter?", isBlocked: true, input: { sessionId: "s-1", requestId: "ask:1", confirmed: true },
      lead: { action: "answer", label: "Allow", elsewhere: { station: "workers" } } })
    expect(row.menu).toEqual([{ label: "Refuse", action: "answer", danger: true, elsewhere: { station: "workers", input: { sessionId: "s-1", requestId: "ask:1", confirmed: false } } }])
  })
})
