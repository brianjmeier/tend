import { expect, test } from "bun:test"
import { createHash } from "node:crypto"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import type { GrantCallSummary } from "tend"

import { createGrantCallArchive } from "./grant-calls"
import { writePrivateJson } from "../lib/private-state"
import { planningClockOf } from "../time"

const clock = planningClockOf({ zone: "UTC" })

test("Day crosses 2,100 historic grant calls, then reads only the new tail on each draw and after reload", async () => {
  const root = await mkdtemp(join(tmpdir(), "day-grant-calls-"))
  const calls: GrantCallSummary[] = Array.from({ length: 2_101 }, (_, index) => ({
    id: `call-${index}`, grantId: "grant-one", epoch: index < 2_100 ? "old-epoch" : "current-epoch",
    sessionId: "double-one", operation: "actions.workers.answer", resource: "worker-one",
    at: index < 2_100 ? "2026-09-20T12:00:00Z" : "2026-09-21T12:00:00Z",
    outcome: "succeeded", inputHash: `hash-${index}`,
  }))
  const reads: string[] = []
  const read = async ({ after, limit }: { after?: string; limit?: number } = {}) => {
    reads.push(after ?? "start")
    const start = after === undefined ? 0 : calls.findIndex((call) => call.id === after) + 1
    if (start < 0) throw new Error("unknown cursor")
    const page = calls.slice(start, start + (limit ?? 100))
    return { calls: page, next: start + page.length < calls.length ? page.at(-1)!.id : null }
  }
  try {
    const archive = createGrantCallArchive(root, clock)
    await archive.sync(read)
    expect(archive.forEpoch("current-epoch").map((call) => call.id)).toEqual(["call-2100"])
    expect(archive.forDay("2026-09-21").map((call) => call.id)).toEqual(["call-2100"])
    expect(reads).toHaveLength(22)
    calls.push({ ...calls.at(-1)!, id: "call-2101" })
    reads.length = 0
    await archive.sync(read)
    expect(reads).toEqual(["call-2100"])
    expect(archive.forEpoch("current-epoch").map((call) => call.id)).toEqual(["call-2100", "call-2101"])

    const restarted = createGrantCallArchive(root, clock)
    calls.push({ ...calls.at(-1)!, id: "call-2102" })
    reads.length = 0
    await restarted.sync(read)
    expect(reads).toEqual(["call-2101"])
    expect(restarted.forEpoch("current-epoch").map((call) => call.id)).toEqual(["call-2100", "call-2101", "call-2102"])
    expect(restarted.dayCounts()).toEqual([{ day: "2026-09-20", count: 2_100 }, { day: "2026-09-21", count: 3 }])
  } finally { await rm(root, { recursive: true, force: true }) }
})

test("a call admitted on one draw becomes successful on the next draw and after restart", async () => {
  const root = await mkdtemp(join(tmpdir(), "day-grant-outcome-"))
  const calls: GrantCallSummary[] = [{ id: "call-one", grantId: "grant-one", epoch: "afk-one", sessionId: "double-one",
    operation: "actions.workers.answer", resource: "worker-one", at: "2026-09-21T12:00:00Z", outcome: "admitted", inputHash: "digest-one" }]
  const read = async ({ after, limit }: { after?: string; limit?: number } = {}) => {
    const from = after === undefined ? 0 : calls.findIndex((call) => call.id === after) + 1
    const page = calls.slice(from, from + (limit ?? 100))
    return { calls: page, next: from + page.length < calls.length ? page.at(-1)!.id : null }
  }
  try {
    const archive = createGrantCallArchive(root, clock)
    await archive.sync(read)
    expect(archive.forEpoch("afk-one")[0]?.outcome).toBe("admitted")
    calls[0] = { ...calls[0]!, outcome: "succeeded" }
    await archive.sync(read)
    expect(archive.forEpoch("afk-one")[0]?.outcome).toBe("succeeded")
    const restarted = createGrantCallArchive(root, clock)
    await restarted.sync(read)
    expect(restarted.forDay("2026-09-21")[0]?.outcome).toBe("succeeded")
  } finally { await rm(root, { recursive: true, force: true }) }
})

test("restart refreshes one old pending page while following a new tail", async () => {
  const root = await mkdtemp(join(tmpdir(), "day-grant-pending-page-"))
  const calls: GrantCallSummary[] = Array.from({ length: 201 }, (_, index) => ({
    id: `call-${index}`, grantId: "grant-one", epoch: index === 0 ? "old-epoch" : "new-epoch",
    sessionId: "double-one", operation: "actions.workers.answer", resource: "worker-one",
    at: "2026-09-21T12:00:00Z", outcome: index === 0 ? "admitted" : "succeeded", inputHash: `hash-${index}`,
  }))
  const reads: string[] = []
  const read = async ({ after, limit }: { after?: string; limit?: number } = {}) => {
    reads.push(after ?? "start")
    const from = after === undefined ? 0 : calls.findIndex((call) => call.id === after) + 1
    const page = calls.slice(from, from + (limit ?? 100))
    return { calls: page, next: from + page.length < calls.length ? page.at(-1)!.id : null }
  }
  try {
    await createGrantCallArchive(root, clock).sync(read)
    calls[0] = { ...calls[0]!, outcome: "unknown" }
    calls.push({ ...calls.at(-1)!, id: "call-201" })
    reads.length = 0
    const restarted = createGrantCallArchive(root, clock)
    await restarted.sync(read)
    expect(reads).toEqual(["start", "call-200"])
    expect(restarted.forEpoch("old-epoch")[0]?.outcome).toBe("unknown")
    expect(restarted.forEpoch("new-epoch").at(-1)?.id).toBe("call-201")
  } finally { await rm(root, { recursive: true, force: true }) }
})

test("restart preserves daemon admission order across equal-time pages", async () => {
  const root = await mkdtemp(join(tmpdir(), "day-grant-order-"))
  const calls: GrantCallSummary[] = Array.from({ length: 250 }, (_, index) => ({
    id: `same-time-${index}`, grantId: "grant-one", epoch: "afk-one", sessionId: "double-one",
    operation: "actions.workers.answer", resource: "worker-one", at: "2026-09-21T12:00:00Z",
    outcome: "succeeded", inputHash: `hash-${index}`,
  }))
  const read = async ({ after, limit }: { after?: string; limit?: number } = {}) => {
    const from = after === undefined ? 0 : calls.findIndex((call) => call.id === after) + 1
    const page = calls.slice(from, from + (limit ?? 100))
    return { calls: page, next: from + page.length < calls.length ? page.at(-1)!.id : null }
  }
  try {
    await createGrantCallArchive(root, clock).sync(read)
    const restarted = createGrantCallArchive(root, clock)
    await restarted.sync(read)
    expect(restarted.forEpoch("afk-one").map((call) => call.id)).toEqual(calls.map((call) => call.id))
    expect(restarted.forDay("2026-09-21").map((call) => call.id)).toEqual(calls.map((call) => call.id))
  } finally { await rm(root, { recursive: true, force: true }) }
})

const crashCalls: GrantCallSummary[] = Array.from({ length: 150 }, (_, index) => ({
  id: `crash-${index}`, grantId: "grant-one", epoch: "afk-one", sessionId: "double-one",
  operation: "actions.workers.answer", resource: "worker-one", at: "2026-09-21T12:00:00Z",
  outcome: "succeeded", inputHash: `hash-${index}`,
}))
const crashRead = async ({ after, limit }: { after?: string; limit?: number } = {}) => {
  const from = after === undefined ? 0 : crashCalls.findIndex((call) => call.id === after) + 1
  const page = crashCalls.slice(from, from + (limit ?? 100))
  return { calls: page, next: from + page.length < crashCalls.length ? page.at(-1)!.id : null }
}

test("a fault after page durability but before cursor write replays without omission or duplication", async () => {
  const root = await mkdtemp(join(tmpdir(), "day-grant-crash-page-"))
  try {
    const interrupted = createGrantCallArchive(root, clock, { afterPageSync: () => { throw new Error("injected crash") } })
    await expect(interrupted.sync(crashRead)).rejects.toThrow("injected crash")
    const restarted = createGrantCallArchive(root, clock)
    await restarted.sync(crashRead)
    expect(restarted.forEpoch("afk-one").map((call) => call.id)).toEqual(crashCalls.map((call) => call.id))
    expect(new Set(restarted.forDay("2026-09-21").map((call) => call.id)).size).toBe(crashCalls.length)
  } finally { await rm(root, { recursive: true, force: true }) }
})

test("a fault after cursor rename but before its directory sync recovers with either cursor outcome", async () => {
  for (const cursorLost of [false, true]) {
    const root = await mkdtemp(join(tmpdir(), "day-grant-crash-cursor-"))
    try {
      const interrupted = createGrantCallArchive(root, clock, { afterCursorWrite: () => { throw new Error("injected crash") } })
      await expect(interrupted.sync(crashRead)).rejects.toThrow("injected crash")
      if (cursorLost) await rm(join(root, "cursor.json"))
      const restarted = createGrantCallArchive(root, clock)
      await restarted.sync(crashRead)
      expect(restarted.forEpoch("afk-one").map((call) => call.id)).toEqual(crashCalls.map((call) => call.id))
      expect(new Set(restarted.forDay("2026-09-21").map((call) => call.id)).size).toBe(crashCalls.length)
    } finally { await rm(root, { recursive: true, force: true }) }
  }
})

const pageName = (id: string): string => `page-${createHash("sha256").update(id).digest("hex")}.json`

test("restart rejects a disconnected page, a fork and duplicate call IDs", async () => {
  for (const damage of ["disconnected", "fork", "duplicate"] as const) {
    const root = await mkdtemp(join(tmpdir(), `day-grant-${damage}-`))
    try {
      await createGrantCallArchive(root, clock).sync(crashRead)
      if (damage === "disconnected") {
        const orphan = { ...crashCalls[0]!, id: "orphan" }
        await writePrivateJson(root, pageName(orphan.id), { version: 2, after: "missing-predecessor", calls: [orphan] })
      } else if (damage === "fork") {
        const fork = { ...crashCalls[0]!, id: "fork" }
        await writePrivateJson(root, pageName(fork.id), { version: 2, after: null, calls: [fork] })
      } else {
        const second = crashCalls.slice(100).map((call, index) => index === 1 ? { ...call, id: crashCalls[0]!.id } : call)
        await writePrivateJson(root, pageName(second[0]!.id), { version: 2, after: crashCalls[99]!.id, calls: second })
      }
      await expect(createGrantCallArchive(root, clock).sync(crashRead)).rejects.toThrow("archive is malformed")
    } finally { await rm(root, { recursive: true, force: true }) }
  }
})
