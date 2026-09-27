import { expect, test } from "bun:test"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import type { DayWorkerFeed, DayWorkerLifecycleFact } from "../lib/day-worker-feed"
import { claimSignals, EMPTY_DOUBLE_CLAIMS } from "./claims"
import { claimAndSave, dayDoubleRoot, readDoubleClaimBook } from "./store"

const epoch = Date.parse("2026-09-21T12:00:00Z")
const worker = (lifecycle: DayWorkerLifecycleFact["lifecycle"], signalAt?: string, changes: Partial<DayWorkerLifecycleFact> = {}): DayWorkerLifecycleFact => ({
  slot: "w-1", sessionId: "s-1", title: "Review", work: "working", ownNeeds: false, word: "working", hand: "", at: null,
  lifecycle, ...(signalAt === undefined ? {} : { signalAt }), children: [], ...changes,
})
const feed = (status: DayWorkerFeed["status"], workers: DayWorkerLifecycleFact[]): DayWorkerFeed => ({ status, at: epoch + 30_000, workers })

test("fresh rest claims once across repeated ticks and restart, then claims a later rest", async () => {
  const root = await mkdtemp(join(tmpdir(), "day-double-claims-"))
  const first = feed("fresh", [worker("resting", "2026-09-21T12:01:00Z")])
  try {
    expect((await claimAndSave(root, first, epoch)).added).toHaveLength(1)
    expect((await claimAndSave(root, first, epoch)).added).toEqual([])
    const reloaded = await readDoubleClaimBook(root)
    expect(claimSignals(reloaded, feed("fresh", [worker("resting", "2026-09-21T12:02:00Z")]), epoch).added).toHaveLength(1)
  } finally { await rm(root, { recursive: true, force: true }) }
})

test("overlapping ticks serialize the durable claim", async () => {
  const root = await mkdtemp(join(tmpdir(), "day-double-race-"))
  try {
    const results = await Promise.all([
      claimAndSave(root, feed("fresh", [worker("resting", "2026-09-21T12:01:00Z")]), epoch),
      claimAndSave(root, feed("fresh", [worker("resting", "2026-09-21T12:01:00Z")]), epoch),
    ])
    expect(results.flatMap((result) => result.added)).toHaveLength(1)
    expect((await readDoubleClaimBook(root)).claims).toHaveLength(1)
  } finally { await rm(root, { recursive: true, force: true }) }
})

test("dialog wait is claimable; stale and missing feeds never claim", () => {
  const dialog = feed("fresh", [worker("dialog-waiting", "2026-09-21T12:01:00Z")])
  expect(claimSignals(EMPTY_DOUBLE_CLAIMS, dialog, epoch).added[0]?.lifecycle).toBe("dialog-waiting")
  expect(claimSignals(EMPTY_DOUBLE_CLAIMS, { ...dialog, status: "stale" }, epoch).added).toEqual([])
  expect(claimSignals(EMPTY_DOUBLE_CLAIMS, { ...dialog, status: "missing", workers: [] }, epoch).added).toEqual([])
})

test("retirement tombstones the slot and prevents a later signal claim", () => {
  const active = claimSignals(EMPTY_DOUBLE_CLAIMS, feed("fresh", [worker("resting", "2026-09-21T12:01:00Z")]), epoch).book
  const retired = claimSignals(active, feed("fresh", [worker("retired", undefined, { retirement: { kind: "archived" } })]), epoch).book
  expect(retired.retiredSlots).toEqual(["w-1"])
  expect(claimSignals(retired, feed("fresh", [worker("resting", "2026-09-21T12:02:00Z")]), epoch).added).toEqual([])
})

test("a pre-window activity stamp and a session without a stamp are ignored", () => {
  expect(claimSignals(EMPTY_DOUBLE_CLAIMS, feed("fresh", [worker("resting", "2026-09-21T11:59:00Z"), worker("resting", undefined, { slot: "w-2", sessionId: "s-2" })]), epoch).added).toEqual([])
})

test("private store uses the doubles namespace", () => {
  expect(dayDoubleRoot({ XDG_STATE_HOME: "/tmp/state" })).toBe("/tmp/state/tend/day/doubles")
})
