import { expect, test } from "bun:test"
import { mkdtemp, readFile, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { publishDayWorkerFeed, publishDayWorkers, readDayWorkerFeed, readDayWorkers, type DayWorkerFact, type DayWorkerLifecycleFact } from "./day-worker-feed"

test("Workers' private Day readout is atomic and expires when Workers has stopped publishing", async () => {
  const root = await mkdtemp(join(tmpdir(), "day-workers-"))
  const fact: DayWorkerFact = { slot: "w-1", sessionId: "s-1", title: "Review the plan", work: "needs", ownNeeds: true, word: "needs you", hand: "Which way?", at: "2026-09-21T13:00:00Z", children: [] }
  try {
    await publishDayWorkers(root, [fact], 1_000_000)
    expect(await readDayWorkers(root, 1_000_001)).toEqual([fact])
    expect(await readDayWorkers(root, 1_100_001)).toEqual([])
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test("a v2 feed survives a reader restart and distinguishes fresh empty, stale, and missing", async () => {
  const root = await mkdtemp(join(tmpdir(), "day-workers-v2-"))
  try {
    expect(await readDayWorkerFeed(root, 1_000_000)).toEqual({ status: "missing", at: null, workers: [] })
    await publishDayWorkerFeed(root, [], 1_000_000)
    expect(await readDayWorkerFeed(root, 1_000_001)).toEqual({ status: "fresh", at: 1_000_000, workers: [] })
    expect(await readDayWorkerFeed(root, 1_100_001)).toEqual({ status: "stale", at: 1_000_000, workers: [] })
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test("stale v2 facts remain visible as unknown evidence, never an implicit retirement", async () => {
  const root = await mkdtemp(join(tmpdir(), "day-workers-v2-"))
  const fact: DayWorkerLifecycleFact = {
    slot: "w-1", sessionId: "s-1", title: "Review the plan", work: "working", ownNeeds: false,
    word: "working", hand: "", at: null, children: [], lifecycle: "running",
    role: "frontline", supervisor: null, root: "w-1", depth: 0, goal: "Review the plan",
  }
  try {
    await publishDayWorkerFeed(root, [fact], 1_000_000)
    expect(await readDayWorkerFeed(root, 1_100_001)).toEqual({ status: "stale", at: 1_000_000, workers: [fact] })
    expect(await readDayWorkers(root, 1_100_001)).toEqual([])
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test("v2 publication keeps the v1 file live and a newer v1 writer can take over", async () => {
  const root = await mkdtemp(join(tmpdir(), "day-workers-rollout-"))
  const fact: DayWorkerLifecycleFact = {
    slot: "w-1", sessionId: null, title: "Review the plan", work: "working", ownNeeds: false,
    word: "queued", hand: "", at: null, lifecycle: "pending", children: [],
  }
  try {
    await publishDayWorkerFeed(root, [fact], 1_000_000)
    expect(JSON.parse(await readFile(join(root, "day-workers.json"), "utf8"))).toMatchObject({ version: 1, at: 1_000_000, workers: [{ slot: "w-1" }] })
    expect(JSON.parse(await readFile(join(root, "day-workers-v2.json"), "utf8"))).toMatchObject({ version: 2, at: 1_000_000, workers: [{ slot: "w-1", lifecycle: "pending" }] })
    expect((await readDayWorkerFeed(root, 1_000_001)).workers[0]?.lifecycle).toBe("pending")
    await publishDayWorkers(root, [], 1_000_002)
    expect(await readDayWorkerFeed(root, 1_000_003)).toEqual({ status: "fresh", at: 1_000_002, workers: [] })
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test("a legacy v1 feed reads with unknown lifecycle instead of inventing a retirement", async () => {
  const root = await mkdtemp(join(tmpdir(), "day-workers-v1-"))
  const fact: DayWorkerFact = { slot: "w-1", sessionId: "s-1", title: "Review the plan", work: "done", ownNeeds: false, word: "settled", hand: "", at: null, children: [] }
  try {
    await publishDayWorkers(root, [fact], 1_000_000)
    expect(await readDayWorkers(root, 1_000_001)).toEqual([fact])
    expect(await readDayWorkerFeed(root, 1_000_001)).toEqual({ status: "fresh", at: 1_000_000, workers: [{ ...fact, children: [], lifecycle: "unknown" }] })
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test("the tidy proposals Workers holds for a Worker ride its fact: a fresh session, an archive or a clone's deletion, pending or dismissed", async () => {
  const root = await mkdtemp(join(tmpdir(), "day-workers-tidy-"))
  const fact: DayWorkerLifecycleFact = {
    slot: "w-1", sessionId: "s-1", title: "Review the plan", work: "working", ownNeeds: false,
    word: "working", hand: "", at: null, children: [], lifecycle: "running",
    tidy: [{ id: "t-1", kind: "fresh", state: "pending" }, { id: "t-2", kind: "archive", state: "dismissed" }],
  }
  try {
    await publishDayWorkerFeed(root, [fact], 1_000_000)
    expect((await readDayWorkerFeed(root, 1_000_001)).workers[0]?.tidy).toEqual(fact.tidy!)
    await publishDayWorkerFeed(root, [{ ...fact, tidy: [{ id: "t-1", kind: "stop" as never, state: "pending" }] }], 1_000_002)
    await expect(readDayWorkerFeed(root, 1_000_003)).rejects.toThrow()
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test("Workers publishes its folders and each filed worker's folder name; a feed without them reads as folders unknown", async () => {
  const root = await mkdtemp(join(tmpdir(), "day-workers-folders-"))
  const filed: DayWorkerLifecycleFact = {
    slot: "w-1", sessionId: "s-1", title: "Review the plan", work: "working", ownNeeds: false,
    word: "working", hand: "", at: null, children: [], lifecycle: "running", folder: "Reviews",
  }
  const folders = [{ id: "f-1", name: "Reviews", workers: ["w-1"] }, { id: "f-2", name: "Chores", workers: [] }]
  try {
    await publishDayWorkerFeed(root, [filed], 1_000_000)
    expect((await readDayWorkerFeed(root, 1_000_001)).folders).toBeUndefined()
    await publishDayWorkerFeed(root, [filed], 1_000_002, folders)
    const feed = await readDayWorkerFeed(root, 1_000_003)
    expect(feed.folders).toEqual(folders)
    expect(feed.workers[0]?.folder).toBe("Reviews")
    expect(JSON.parse(await readFile(join(root, "day-workers.json"), "utf8")).workers[0].folder).toBeUndefined()
    await publishDayWorkerFeed(root, [filed], 1_000_004, [{ id: "f-1", name: 3 as never, workers: [] }])
    await expect(readDayWorkerFeed(root, 1_000_005)).rejects.toThrow()
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
