import { expect, test } from "bun:test"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import type { StationProps } from "tend"

import { backlogIo, type Activation, type BacklogTend, type IoWorld } from "./io"
import { activationScopeOf } from "./lib/lane-session"
import type { WorkerDelegation, WorkerSummary } from "./lib/worker-delegation"

const NOW = Date.parse("2026-10-07T12:00:00Z")

const worker = (over: Partial<WorkerSummary>): WorkerSummary => ({
  slot: "spec", sessionId: "sess-spec", role: "background", origin: { kind: "station", stationId: "backlog", goal: "Spec ticket THE-1" },
  supervisor: null, root: "spec", depth: 0, goal: "Spec ticket THE-1", state: "resting", createdAt: "2026-10-07T11:00:00Z", ...over,
})

const rosterOf = async (workers: WorkerSummary[]) => {
  const dir = await mkdtemp(join(tmpdir(), "tend-backlog-io-"))
  try {
    const delegation = { reconcile: async () => ({ workers }) } as unknown as WorkerDelegation
    const ctx = { sessions: [{ id: "sess-spec", alive: true, lastActiveAt: "2026-10-07T11:10:00Z" }] } as unknown as StationProps
    const world = {
      settings: { me: "me", capacity: 5, statePath: join(dir, "backlog.json"), branch: "brian", team: "THE", workspaceRepo: "monorepo", productChannel: "product" },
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
      settings: { me: "me", capacity: 5, statePath: join(dir, "backlog.json"), branch: "brian", team: "THE", workspaceRepo: "monorepo", productChannel: "product" },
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

test("a spec worker Backlog retires leaves through the batch archive, as the person's, and a refusal is not swallowed", async () => {
  const dir = await mkdtemp(join(tmpdir(), "tend-backlog-retire-"))
  try {
    const asked: unknown[] = []
    let refusing = false
    const delegation = {
      archiveMany: async (_tend: unknown, _ctx: unknown, input: unknown, by: unknown) => {
        asked.push({ input, by })
        return refusing ? { accepted: [], refused: [{ workerId: "sess-spec", reason: "That session is not a Worker this station can archive." }] } : { accepted: [{ slot: "spec", sessionId: "sess-spec", role: "background", reach: "worker" }], refused: [] }
      },
    } as unknown as WorkerDelegation
    const ctx = { sessions: [] } as unknown as StationProps
    const world = {
      settings: { me: "me", capacity: 5, statePath: join(dir, "backlog.json"), branch: "brian", team: "THE", workspaceRepo: "monorepo", productChannel: "product" },
      now: () => NOW,
      current: () => ({ tend: {} as BacklogTend, ctx }),
      builders: { roster: async () => [] },
      delegation,
    } as unknown as IoWorld
    const session = { id: "sess-spec", running: false, heldBy: null, checkout: "", startedAt: 0, lastActiveAt: 0 }
    await backlogIo(world).workers.retire(session)
    expect(asked).toEqual([{ input: { workers: [{ by: "sessionId", id: "sess-spec", reach: "worker" }] }, by: { kind: "user" } }])
    refusing = true
    await expect(backlogIo(world).workers.retire(session)).rejects.toThrow("not a Worker this station can archive")
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})
