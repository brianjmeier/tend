import { expect, test } from "bun:test"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import type { StationProps } from "tend"

import { backlogIo, type BacklogTend, type IoWorld } from "./io"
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

test("a spec worker waiting on its sub-Worker stands as running and held by it; once the sub-Worker is gone it rests and is held by no one", async () => {
  const child = worker({ slot: "child", sessionId: "sess-child", supervisor: "sess-spec", root: "spec", depth: 1, goal: "Check the schema", state: "running" })
  expect(await rosterOf([worker({}), child])).toMatchObject([{ id: "sess-spec", running: true, heldBy: "sess-child" }, { id: "sess-child", heldBy: null }])
  expect(await rosterOf([worker({}), { ...child, state: "archived" }])).toMatchObject([{ id: "sess-spec", running: false, heldBy: null }])
})
