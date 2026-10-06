import { beforeEach as resetIds } from "bun:test";
import { stationIoFixture } from "../../testing/station-io";

import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import type { ManagedWork, SessionSummary, Tend } from "tend"
import { requestTestKit } from "tend/testing"

import { ASSISTANT_REF_KIND, PLAN_SUGGESTION } from "./assistant"
import { dayMailPolicy } from "./mail-policy"
import { DOUBLE_REF_KIND } from "./doubles/dispatch"
import { REVIEW_REF_KIND } from "./doubles/review-run"
import { createDayStation, type DayDraw, type DaySeams } from "./station"
import { EXAMPLE_WORKFLOW_SETTINGS } from "./example-settings"
import type { DayWorkerFeed, DayWorkerLifecycleFact } from "./lib/day-worker-feed"
import { NO_ITEMS } from "./lib/published-items"
import { createWorkflowProfile } from "./lib/workflow-profile"
import { createDayStore } from "./store"
import { daySettingsOf } from "./settings"

let testIds = stationIoFixture().io.newId;
resetIds(() => { testIds = stationIoFixture().io.newId; });

const SETTINGS = daySettingsOf({ zone: "Europe/Madrid" }, { XDG_STATE_HOME: "/nonexistent/tend-test-state" })
const NOW = Date.parse("2026-09-30T06:30:00Z")
const at = (time: string): number => Date.parse(`2026-09-30T${time}:00+02:00`)

let root = ""
let environment: Readonly<Record<string, string>> = {}
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "day-assistant-"))
  environment = { XDG_STATE_HOME: root }
})
afterEach(async () => {
  await rm(root, { recursive: true, force: true })
})

const fact = (sessionId: string): DayWorkerLifecycleFact => ({ slot: `slot-${sessionId}`, sessionId, title: `Worker ${sessionId}`, work: "working", ownNeeds: false, word: "", hand: "", at: null, lifecycle: "running", children: [] })

type Spawned = { displayName: string; refs?: { kind: string; id: string }[]; conversation?: { prompt?: string; skills?: Record<string, string> } }
type Minted = { sessionId: string; for: string; resources: string[]; operations: string[]; epoch: string; review?: string }

const harness = (waits: ReadonlySet<Promise<unknown>> = new Set()) => {
  const managed: Promise<unknown>[] = []
  const draws: DayDraw[] = []
  const spawned: Spawned[] = []
  const sent: { id: string; body: string; requestId?: string }[] = []
  const revived: string[] = []
  const minted: Minted[] = []
  const revoked: { sessionId: string; epoch: string }[] = []
  const requests = requestTestKit({ stations: ["day", "backlog"] })
  const tend = {
    draw: async (draw: DayDraw) => { draws.push(draw) },
    manage: (start: () => ManagedWork<unknown>) => {
      const work = start()
      if (!waits.has(work.result)) managed.push(work.result)
      return work.result.finally(work.teardown)
    },
    requests: requests.handle("day"),
    sessions: {
      spawn: async (input: Spawned) => { spawned.push(input); return { id: `s-${spawned.length}` } },
      send: async (input: { id: string; body: string; requestId?: string }) => { sent.push(input) },
      revive: async (id: string) => { revived.push(id) },
      await: async () => ({ kind: "session", state: "resting" }),
    },
    grants: {
      mint: async (input: Minted) => { minted.push(input); return { id: `grant-${minted.length}` } },
      revoke: async (input: { sessionId: string; epoch: string }) => { revoked.push(input) },
      calls: async () => ({ calls: [], next: null }),
    },
  } as unknown as Tend<DayDraw>
  return { tend, draws, spawned, sent, revived, minted, revoked, joinManaged: async () => { for (const result of managed) await result } }
}

const never = (): ManagedWork<void> => ({ result: new Promise<void>(() => {}), teardown: () => {} })

const dayWith = (seams: Partial<DaySeams> = {}) => createDayStation(createWorkflowProfile(EXAMPLE_WORKFLOW_SETTINGS, stationIoFixture().io), { ...SETTINGS, statePath: join(root, "day.json") }, { newId: testIds, newGoalId: testIds, ids: testIds, environment,
  now: () => NOW, names: { read: async () => NO_ITEMS }, workerFeed: async () => ({ status: "fresh", at: NOW, workers: [] }), sleep: never, assistant: true, ...seams,
})

const assistantSession: SessionSummary = { id: "s-1", displayName: "Day assistant", alive: true, refs: [{ kind: ASSISTANT_REF_KIND, id: "day" }] }
const propsWith = (sessions: SessionSummary[], caller: { kind: "user" } | { kind: "agent"; sessionId: string } = { kind: "user" }) =>
  ({ machine: "m", id: "day", title: "Day", sessions, requests: [], asked: [], caller }) as never
const loopProps = (sessions: SessionSummary[]) => ({ machine: "m", id: "day", title: "Day", sessions, requests: [], asked: [] }) as never

describe("the one standing assistant", () => {
  test("a Day with an assistant runs where an agent can", () => {
    expect(dayWith().machine).toHaveProperty("agent")
  })

  test("Talk to Day spawns it once, briefed and wearing its ref; the next press finds it", async () => {
    const station = dayWith()
    const { tend, spawned } = harness()
    expect(await station.actions!.openAssistant!.run(tend, {} as never, propsWith([]))).toEqual({ id: "s-1", compose: PLAN_SUGGESTION })
    expect(spawned).toHaveLength(1)
    expect(spawned[0]).toMatchObject({ displayName: "Day assistant", refs: [{ kind: ASSISTANT_REF_KIND, id: "day" }] })
    expect(spawned[0]!.conversation).not.toHaveProperty("prompt")
    expect(spawned[0]!.conversation).not.toHaveProperty("program")
    expect(spawned[0]!.conversation?.skills).toEqual({ "day-assistant": expect.stringContaining("actions.day.recall") })
    expect(spawned[0]!.conversation?.skills?.["day-assistant"]).toStartWith("---\nname: day-assistant\ndescription: ")
    expect((await createDayStore(join(root, "day.json")).load()).assistant).toMatchObject({ sessionId: "s-1", spawnedAt: NOW })
    expect(await station.actions!.openAssistant!.run(tend, {} as never, propsWith([assistantSession]))).toEqual({ id: "s-1", compose: "" })
    expect(await station.actions!.openAssistant!.run(tend, {} as never, propsWith([]))).toEqual({ id: "s-1", compose: "" })
    expect(spawned).toHaveLength(1)
  })

  test("a resting one is revived; a gone one is spawned again", async () => {
    const { tend, spawned, revived } = harness()
    await dayWith().actions!.openAssistant!.run(tend, {} as never, propsWith([{ ...assistantSession, alive: false }]))
    expect(revived).toEqual(["s-1"])
    expect(spawned).toHaveLength(0)
    await createDayStore(join(root, "day.json")).load()
    const later = dayWith({ now: () => NOW + 2 * 60_000 })
    await createDayStore(join(root, "day.json")).save({ ...(await createDayStore(join(root, "day.json")).load()), assistant: { sessionId: "s-gone", spawnedAt: NOW, epochs: 0, grants: [] } })
    expect(await later.actions!.openAssistant!.run(tend, {} as never, propsWith([]))).toMatchObject({ id: "s-1" })
    expect(spawned).toHaveLength(1)
  })

  test("DAY-09: planning is the first words Talk to Day offers each day, never sent and never a press of its own", async () => {
    const { tend, sent } = harness()
    const station = dayWith()
    expect(PLAN_SUGGESTION).toBe("Re-cut the rest of today")
    expect(await station.actions!.openAssistant!.run(tend, {} as never, propsWith([assistantSession]))).toEqual({ id: "s-1", compose: PLAN_SUGGESTION })
    expect(await station.actions!.openAssistant!.run(tend, {} as never, propsWith([assistantSession]))).toEqual({ id: "s-1", compose: "" })
    expect(await dayWith({ now: () => NOW + 24 * 3_600_000 }).actions!.openAssistant!.run(tend, {} as never, propsWith([assistantSession]))).toEqual({ id: "s-1", compose: PLAN_SUGGESTION })
    expect(sent).toEqual([])
    expect(station.actions).not.toHaveProperty("planWithDay")
  })

  test("a Day without an assistant says so", async () => {
    const { tend } = harness()
    await expect(dayWith({ assistant: false }).actions!.openAssistant!.run(tend, {} as never, propsWith([]))).rejects.toThrow("no assistant")
  })
})

describe("verbs only the assistant calls", () => {
  const worker: SessionSummary = { id: "w-1", displayName: "worker", alive: true }

  test("its memory is its own: recall and remember refuse Brian and workers", async () => {
    const station = dayWith()
    const { tend } = harness()
    const asAssistant = propsWith([assistantSession], { kind: "agent", sessionId: "s-1" })
    expect(await station.actions!.recall!.run(tend, {} as never, asAssistant)).toEqual({ memory: "" })
    await station.actions!.remember!.run(tend, { text: "- Brian reviews first." } as never, asAssistant)
    expect(await station.actions!.recall!.run(tend, {} as never, asAssistant)).toEqual({ memory: "- Brian reviews first." })
    await expect(station.actions!.recall!.run(tend, {} as never, propsWith([assistantSession, worker], { kind: "agent", sessionId: "w-1" }))).rejects.toThrow("Only Day's assistant")
    await expect(station.actions!.remember!.run(tend, { text: "x" } as never, propsWith([assistantSession]))).rejects.toThrow("Only Day's assistant")
  })

  test("it reads the day as prose, Goals and Later with their ids; an outside agent still gets the instant alone", async () => {
    const station = dayWith()
    const { tend } = harness()
    const read = await station.actions!.read!.run(tend, {} as never, propsWith([assistantSession], { kind: "agent", sessionId: "s-1" })) as { day: string }
    expect(read.day).toContain("today is 2026-09-30")
    expect(read.day).toContain("Goals:")
    expect(await station.actions!.read!.run(tend, {} as never, propsWith([worker], { kind: "agent", sessionId: "w-1" }))).toEqual({ now: NOW })
  })

  test("it reads the workers one a line", async () => {
    const station = dayWith({ workerFeed: async () => ({ status: "fresh", at: NOW, workers: [fact("w-1")] }) })
    const { tend } = harness()
    expect(await station.actions!.workers!.run(tend, {} as never, propsWith([assistantSession], { kind: "agent", sessionId: "s-1" }))).toEqual({ workers: "1 workers.\nw-1 · Worker w-1 · running · no block" })
  })

  test("its block proposal draws on the plate; Brian's Take cuts it, and Undo takes it back", async () => {
    const station = dayWith()
    const { tend, draws } = harness()
    const proposal = { title: "Review the intake", start: at("10:00"), end: at("11:00"), reason: "Two workers wait on it." }
    await expect(station.actions!.proposeBlock!.run(tend, proposal as never, propsWith([assistantSession]))).rejects.toThrow("Only Day's assistant")
    const filed = await station.actions!.proposeBlock!.run(tend, proposal as never, propsWith([assistantSession], { kind: "agent", sessionId: "s-1" })) as { id: string; proposed: string }
    expect(filed.proposed).toContain("takes it or drops it")
    expect(draws.at(-1)!.assistant).toMatchObject({ isWired: true, proposals: [{ id: filed.id, title: "Review the intake", word: "block", spanLabel: "10:00 – 11:00" }] })
    await station.actions!.takeDayProposal!.run(tend, { id: filed.id } as never, propsWith([]))
    expect(draws.at(-1)!.blocks.map((block) => block.title)).toEqual(["Review the intake"])
    expect(draws.at(-1)!.assistant!.proposals).toEqual([])
    await station.actions!.undo!.run(tend, {} as never, propsWith([]))
    expect(draws.at(-1)!.blocks).toEqual([])
  })

  test("its cut is taken whole by Take all, and dropped rows leave the day alone", async () => {
    const station = dayWith()
    const { tend, draws } = harness()
    const asAssistant = propsWith([assistantSession], { kind: "agent", sessionId: "s-1" })
    await station.actions!.proposeCut!.run(tend, { blocks: [
      { title: "Review", start: at("10:00"), end: at("11:00"), reason: "First." },
      { title: "Build", start: at("11:00"), end: at("13:00"), reason: "Then." },
    ] } as never, asAssistant)
    const dropped = draws.at(-1)!.assistant!.proposals[0]!.id
    await station.actions!.dropDayProposal!.run(tend, { id: dropped } as never, propsWith([]))
    await station.actions!.takeAllDayProposals!.run(tend, {} as never, propsWith([]))
    expect(draws.at(-1)!.blocks.map((block) => block.title)).toEqual(["Build"])
  })

  test("its Goal goes through proposeGoal as a proposal of its own, not a worker's suggestion", async () => {
    const station = dayWith()
    const { tend, draws } = harness()
    await station.actions!.proposeGoal!.run(tend, { kind: "new", line: "Keep review clear", reason: "Three PRs wait." } as never, propsWith([assistantSession], { kind: "agent", sessionId: "s-1" }))
    expect(draws.at(-1)!.assistant!.proposals).toMatchObject([{ title: "Keep review clear", word: "Goal", headline: "new Goal · Three PRs wait." }])
    expect(draws.at(-1)!.goalProposals).toEqual([])
  })
})

const workerGrants = <T extends { epoch: string }>(all: readonly T[]) => (): T[] => all.filter((each) => !each.epoch.startsWith("assistant-reach-"))

describe("the grants over every worker (ruling 15)", () => {
  test("the tick mints a user grant to read each worker's transcript, and a changed set takes a fresh epoch, revoking the old", async () => {
    let feed: DayWorkerFeed = { status: "fresh", at: NOW, workers: [fact("w-1")] }
    const station = dayWith({ workerFeed: async () => feed })
    const harnessed = harness()
    const { tend } = harnessed
    const minted = workerGrants(harnessed.minted)
    const revoked = workerGrants(harnessed.revoked)
    await station.loop!.run(tend, loopProps([assistantSession]))
    expect(minted()).toEqual([{ sessionId: "s-1", for: "user", resources: ["w-1"], operations: ["actions.workers.readWorkerTranscript", "sessions.send"], epoch: "assistant-1", review: "issuer" }])
    await station.loop!.run(tend, loopProps([assistantSession]))
    expect(minted()).toHaveLength(1)
    feed = { ...feed, workers: [fact("w-1"), fact("w-2")] }
    await station.loop!.run(tend, loopProps([assistantSession]))
    expect(revoked()).toEqual([{ sessionId: "s-1", epoch: "assistant-1" }])
    expect(minted().at(-1)).toMatchObject({ resources: ["w-1", "w-2"], epoch: "assistant-2" })
  })

  test("past 128 workers every one is read, across a grant per chunk; nothing is said to be left out", async () => {
    const many = Array.from({ length: 130 }, (_, index) => fact(`w-${String(index).padStart(3, "0")}`))
    const station = dayWith({ workerFeed: async () => ({ status: "fresh", at: NOW, workers: many }) })
    const harnessed = harness()
    const { tend } = harnessed
    const minted = workerGrants(harnessed.minted)()
    await station.loop!.run(tend, loopProps([assistantSession]))
    expect(workerGrants(harnessed.minted)().map((each) => [each.epoch, each.resources.length])).toEqual([["assistant-1", 128], ["assistant-2", 2]])
    const read = await station.actions!.workers!.run(tend, {} as never, propsWith([assistantSession], { kind: "agent", sessionId: "s-1" })) as { workers: string }
    expect(read.workers.split("\n")).toHaveLength(131)
    expect(read.workers).not.toContain("not in your grant")
    expect(minted).toEqual([])
    expect(workerGrants(harnessed.minted)().map((each) => each.operations)).toEqual([["actions.workers.readWorkerTranscript", "sessions.send"], ["actions.workers.readWorkerTranscript", "sessions.send"]])
  })

  test("with no assistant standing, every grant is revoked", async () => {
    const station = dayWith({ workerFeed: async () => ({ status: "fresh", at: NOW, workers: [fact("w-1")] }), now: () => NOW })
    const harnessed = harness()
    const { tend } = harnessed
    await station.loop!.run(tend, loopProps([assistantSession]))
    await station.loop!.run(tend, loopProps([]))
    expect(workerGrants(harnessed.revoked)().map((each) => each.epoch)).toEqual(["assistant-1"])
    expect(harnessed.revoked.map((each) => each.epoch)).toContain("assistant-reach-1")
  })

  test("answer 2: its mail to workers rides its reviewed grants, never a capability; a double declares only noting friction (DAY-06), every other session nothing", async () => {
    const station = dayWith({ workerFeed: async () => ({ status: "fresh", at: NOW, workers: [fact("w-1")] }) })
    const scopes = await station.sessionCapabilities!.forSession(assistantSession, {} as never)
    expect(scopes.flatMap((scope) => scope.operations)).not.toContain("sessions.send")
    expect(scopes.flatMap((scope) => scope.operations)).toEqual(expect.arrayContaining(["actions.day.noteFriction", "actions.day.frictionFacts", "actions.day.proposeRetrospective"]))
    expect(await station.sessionCapabilities!.forSession({ id: "d-1", displayName: "Double", alive: true, refs: [{ kind: "double-for", id: "w-1" }] }, {} as never)).toEqual([{ operations: ["actions.day.noteFriction", "actions.day.frictionFacts"], resources: ["@action"] }])
    expect(await station.sessionCapabilities!.forSession({ id: "c-1", displayName: "Check", alive: true, refs: [{ kind: "double-review", id: "d-1" }] }, {} as never)).toEqual([])
  })

  test("Day's existing assistant, double and checker refs keep grant-only mail while unrelated sessions keep base mail", () => {
    const station = dayWith()
    const mail = station.sessionCapabilities!.mail!
    expect(mail(assistantSession, {} as never)).toBe("granted")
    expect(mail({ id: "d-1", displayName: "Double", alive: true, refs: [{ kind: DOUBLE_REF_KIND, id: "w-1" }] }, {} as never)).toBe("granted")
    expect(mail({ id: "c-1", displayName: "Check", alive: true, refs: [{ kind: REVIEW_REF_KIND, id: "d-1" }] }, {} as never)).toBe("granted")
    expect(mail({ id: "named", displayName: "Day assistant", alive: true, refs: [{ kind: "worker", id: "w-1" }] }, {} as never)).toBe("base")
    expect(mail({ id: "plain", displayName: "Plain", alive: true }, {} as never)).toBe("base")
    expect(station.sessionCapabilities!.mail).toBe(dayMailPolicy)
  })
})

describe("the morning planner (Q4)", () => {
  test("once the 08:00 report stands, the assistant is asked once to plan today", async () => {
    const waits = new Set<Promise<unknown>>()
    const station = dayWith({
      sweep: { run: async () => ({ sessionId: "report-1", recap: "Two workers landed.", changes: [] }) },
      sleep: () => {
        const result = new Promise<void>(() => {})
        waits.add(result)
        return { result, teardown: () => {} }
      },
    })
    const { tend, sent, spawned, joinManaged } = harness(waits)
    await station.loop!.run(tend, loopProps([]))
    await joinManaged()
    expect(spawned).toHaveLength(1)
    expect(sent).toMatchObject([{ id: "s-1", requestId: "day-assistant-plan-2026-09-30" }])
    expect(sent[0]!.body).toContain("proposeCut")
    expect((await createDayStore(join(root, "day.json")).load()).ran["assistant-plan"]).toBe("2026-09-30")
    await station.loop!.run(tend, loopProps([assistantSession]))
    await joinManaged()
    expect(sent).toHaveLength(1)
  })
})
