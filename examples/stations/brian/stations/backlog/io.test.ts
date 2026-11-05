import { expect, test } from "bun:test"
import { FOLLOW_UP_QUEUE } from "./follow-up-queue"
import { DUE_DATES } from "./due-dates"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import type { StationProps } from "tend"

import { backlogIo, unarchivedOf, type Activation, type BacklogTend, type IoWorld } from "./io"
import { activationScopeOf } from "./lib/lane-session"
import type { WorkerDelegation, WorkerSummary } from "./lib/worker-delegation"
import { createProfileWorkers } from "./lib/profile-workers"
import { createWorkflowProfile } from "./lib/workflow-profile"
import { EXAMPLE_WORKFLOW_SETTINGS } from "./example-settings"
import { stationIoFixture } from "../../testing/station-io"

const NOW = Date.parse("2026-10-07T12:00:00Z")

const worker = (over: Partial<WorkerSummary>): WorkerSummary => ({
  slot: "spec", sessionId: "sess-spec", role: "background", origin: { kind: "station", stationId: "backlog", goal: "Spec ticket THE-1" },
  supervisor: null, root: "spec", depth: 0, goal: "Spec ticket THE-1", state: "resting", createdAt: "2026-10-07T11:00:00Z", tickets: [], ...over,
})

const rosterOf = async (workers: WorkerSummary[], conversation: Record<string, unknown> = {}) => {
  const dir = await mkdtemp(join(tmpdir(), "tend-backlog-io-"))
  try {
    const delegation = { reconcile: async () => ({ workers }) } as unknown as WorkerDelegation
    const ctx = { sessions: [{ id: "sess-spec", alive: true, lastActiveAt: "2026-10-07T11:10:00Z", conversation }] } as unknown as StationProps
    const world = {
      settings: { me: "me", capacity: 5, statePath: join(dir, "backlog.json"), branch: "brian", team: "THE", workspaceRepo: "monorepo", productChannel: "product", dueDates: DUE_DATES, followUpQueue: FOLLOW_UP_QUEUE },
      now: () => NOW,
      current: () => ({ tend: {} as BacklogTend, ctx }),
      builders: { roster: async () => [] },
      delegation,
    } as unknown as IoWorld
    return await backlogIo(world).roster()
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

test("a pass's reads carry the pass's own signal, and an action's carry its own, even while both run", async () => {
  const dir = await mkdtemp(join(tmpdir(), "tend-backlog-signals-"))
  try {
    const pass = new AbortController()
    const action = new AbortController()
    const heard: AbortSignal[] = []
    const passFirstRead = Promise.withResolvers<void>()
    const passMayGoOn = Promise.withResolvers<void>()
    const delegation = {
      reconcile: async (_tend: unknown, ctx: StationProps) => {
        heard.push(ctx.signal)
        if (heard.length === 1) { passFirstRead.resolve(); await passMayGoOn.promise }
        return { workers: [] }
      },
    } as unknown as WorkerDelegation
    const { within, current } = activationScopeOf<Activation>("Backlog")
    const world = {
      settings: { me: "me", capacity: 5, statePath: join(dir, "backlog.json"), branch: "brian", team: "THE", workspaceRepo: "monorepo", productChannel: "product", dueDates: DUE_DATES, followUpQueue: FOLLOW_UP_QUEUE },
      now: () => NOW,
      current,
      builders: { roster: async () => [] },
      delegation,
    } as unknown as IoWorld
    const io = backlogIo(world)
    const activation = (signal: AbortSignal): Activation => ({ tend: {} as BacklogTend, ctx: { signal, sessions: [] } as unknown as StationProps })
    const passing = within(activation(pass.signal), async () => {
      await io.roster()
      await io.roster()
    })
    await passFirstRead.promise
    await within(activation(action.signal), () => io.roster())
    passMayGoOn.resolve()
    await passing
    expect(heard.map((signal) => (signal === pass.signal ? "pass" : signal === action.signal ? "action" : "other"))).toEqual(["pass", "action", "pass"])
    expect(() => current()).toThrow("outside a pass or an action")
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test("a spec worker waiting on its sub-Worker stands as running and held by it; once the sub-Worker is gone it rests and is held by no one", async () => {
  const child = worker({ slot: "child", sessionId: "sess-child", supervisor: "sess-spec", root: "spec", depth: 1, goal: "Check the schema", state: "running" })
  expect(await rosterOf([worker({}), child])).toMatchObject([{ id: "sess-spec", running: true, heldBy: "sess-child" }, { id: "sess-child", heldBy: null }])
  expect(await rosterOf([worker({}), { ...child, state: "archived" }])).toMatchObject([{ id: "sess-spec", running: false, heldBy: null }])
})

test("a spec worker a usage limit holds or moved off its program reads limited, and held for an agent it stands as waiting; a daemon that names no move reads only the hold", async () => {
  expect((await rosterOf([worker({})]))[0]).not.toHaveProperty("limited")
  expect((await rosterOf([worker({})], { movedFor: { from: "claude-code", until: "2026-10-07T15:00:00Z" } }))[0]).toMatchObject({ limited: true })
  expect((await rosterOf([worker({})], { waitingForAgent: { until: null } }))[0]).toMatchObject({ limited: true, waitingForAgent: true })
})

test("a spec worker Backlog retires is marked leaving on the roster and archived by the drain, and one that is no Worker here is refused", async () => {
  const dir = await mkdtemp(join(tmpdir(), "tend-backlog-retire-"))
  try {
    const environment = { XDG_STATE_HOME: dir }
    const profile = createWorkflowProfile(EXAMPLE_WORKFLOW_SETTINGS, stationIoFixture().io)
    const { delegation, roster } = createProfileWorkers(profile, { namespace: "backlog", environment, now: () => NOW, idleClones: "leave", finishedPrs: "archive", checksRestedWork: false })
    await roster.mutate(() => ({ entries: [{ slot: "spec", sessionId: "sess-spec", role: "background", origin: { kind: "station", stationId: "backlog", goal: "Spec THE-1" }, supervisor: null, root: "spec", goal: "Spec THE-1", workspace: { mode: "conversation" }, createdAt: "2026-10-07T11:00:00Z" }], result: undefined }))
    const archived: string[] = []
    const drains: Promise<unknown>[] = []
    const ctx = { sessions: [{ id: "sess-spec", displayName: "worker:spec · Spec THE-1", alive: true }] } as unknown as StationProps
    const tend: BacklogTend = {
      sessions: {
        archive: async (id: string) => {
          archived.push(id)
          await delegation.remove(tend, { reason: "archive", session: { id, displayName: "worker:spec · Spec THE-1", alive: false } }, ctx)
        },
        messages: async () => ({ messages: [], nextRevision: 0 }),
      },
      manage: (start: () => { result: Promise<unknown> }) => { const { result } = start(); drains.push(result); return result },
    } as unknown as BacklogTend
    const world = {
      settings: { me: "me", capacity: 5, statePath: join(dir, "backlog.json"), branch: "brian", team: "THE", workspaceRepo: "monorepo", productChannel: "product", dueDates: DUE_DATES, followUpQueue: FOLLOW_UP_QUEUE },
      now: () => NOW,
      current: () => ({ tend, ctx }),
      builders: { roster: async () => [] },
      delegation,
    } as unknown as IoWorld
    const io = backlogIo(world)
    await io.workers.retire({ id: "sess-spec", running: false, heldBy: null, checkout: "", startedAt: 0, lastActiveAt: 0 })
    expect((await roster.entries())[0]?.leaving).toMatchObject({ reach: "worker", by: { kind: "user" } })
    await Promise.all(drains)
    expect(archived).toEqual(["sess-spec"])
    expect((await roster.entries())[0]).toMatchObject({ archived: true })
    await expect(io.workers.retire({ id: "sess-stranger", running: false, heldBy: null, checkout: "", startedAt: 0, lastActiveAt: 0 })).rejects.toThrow("not a Worker this station can archive")
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test("a spec worker left leaving by a failed archive names its ticket and why; one leaving cleanly or archived names nothing", () => {
  const failure = { at: "2026-10-07T12:00:00Z", message: "the clone was busy" }
  expect(unarchivedOf([
    worker({ slot: "a", launchTicket: "THE-1", state: "leaving", leavingFailure: failure }),
    worker({ slot: "b", launchTicket: "THE-2", state: "leaving" }),
    worker({ slot: "c", launchTicket: "THE-3", state: "archived" }),
    worker({ slot: "d", state: "leaving", leavingFailure: failure }),
  ])).toEqual(new Map([["THE-1", "the clone was busy"]]))
})
