import { expect, test } from "bun:test"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import type { DayWorkerFeed, DayWorkerLifecycleFact } from "../lib/day-worker-feed"
import { claimSignals, decodeDoubleClaimBook, EMPTY_DOUBLE_CLAIMS, settleClaim } from "./claims"
import { assignDoubleAndSave, claimAndSave, dayDoubleRoot, readDoubleClaimBook, recordDoubleDecision } from "./store"

const openedAt = Date.parse("2026-09-21T12:00:00Z")
const window = { epoch: "afk-first", from: openedAt }
const worker = (lifecycle: DayWorkerLifecycleFact["lifecycle"], signalAt?: string, changes: Partial<DayWorkerLifecycleFact> = {}): DayWorkerLifecycleFact => ({
  slot: "w-1", sessionId: "s-1", title: "Review", work: "working", ownNeeds: false, word: "working", hand: "", at: null,
  lifecycle, ...(signalAt === undefined ? {} : { signalAt }), children: [], ...changes,
})
const feed = (status: DayWorkerFeed["status"], workers: DayWorkerLifecycleFact[]): DayWorkerFeed => ({ status, at: openedAt + 30_000, workers })

test("fresh rest claims once across repeated ticks and restart, then claims a later rest", async () => {
  const root = await mkdtemp(join(tmpdir(), "day-double-claims-"))
  const first = feed("fresh", [worker("resting", "2026-09-21T12:01:00Z")])
  try {
    const claimed = await claimAndSave(root, first, window)
    expect(claimed.added).toHaveLength(1)
    expect((await claimAndSave(root, first, window)).added).toEqual([])
    const reloaded = await readDoubleClaimBook(root)
    expect(reloaded.claims[0]!.mailBody).toBe(claimed.added[0]!.mailBody)
    expect(claimSignals(reloaded, feed("fresh", [worker("resting", "2026-09-21T12:02:00Z")]), window).added).toHaveLength(1)
  } finally { await rm(root, { recursive: true, force: true }) }
})

test("overlapping ticks serialize the durable claim", async () => {
  const root = await mkdtemp(join(tmpdir(), "day-double-race-"))
  try {
    const results = await Promise.all([
      claimAndSave(root, feed("fresh", [worker("resting", "2026-09-21T12:01:00Z")]), window),
      claimAndSave(root, feed("fresh", [worker("resting", "2026-09-21T12:01:00Z")]), window),
    ])
    expect(results.flatMap((result) => result.added)).toHaveLength(1)
    expect((await readDoubleClaimBook(root)).claims).toHaveLength(1)
  } finally { await rm(root, { recursive: true, force: true }) }
})

test("the assigned double identity survives a reload before a claim decision", async () => {
  const root = await mkdtemp(join(tmpdir(), "day-double-assignment-"))
  try {
    const first = await claimAndSave(root, feed("fresh", [worker("resting", "2026-09-21T12:01:00Z")]), window)
    await assignDoubleAndSave(root, first.added[0]!.sessionId, window.epoch, "double-one")
    const saved = await readDoubleClaimBook(root)
    expect(saved.doubleSessions).toEqual([{ workerId: "s-1", epoch: window.epoch, doubleId: "double-one" }])
    expect(saved.claims[0]?.doubleId).toBe("double-one")
  } finally { await rm(root, { recursive: true, force: true }) }
})

test("per-claim legacy double IDs migrate once per Worker epoch and conflicting identities are refused", () => {
  const first = claimSignals(EMPTY_DOUBLE_CLAIMS, feed("fresh", [worker("resting", "2026-09-21T12:01:00Z")]), window).book
  const second = claimSignals(first, feed("fresh", [worker("resting", "2026-09-21T12:02:00Z")]), window).book
  const legacy = { ...second, doubleSessions: undefined, claims: second.claims.map((claim) => ({ ...claim, doubleId: "double-one" })) }
  const decoded = decodeDoubleClaimBook(legacy)
  expect(decoded.doubleSessions).toEqual([{ workerId: "s-1", epoch: window.epoch, doubleId: "double-one" }])
  expect(decoded.claims.map((claim) => claim.doubleId)).toEqual(["double-one", "double-one"])
  expect(() => decodeDoubleClaimBook({ ...legacy, claims: [{ ...legacy.claims[0] }, { ...legacy.claims[1], doubleId: "double-two" }] })).toThrow("double claims are malformed")
  expect(() => decodeDoubleClaimBook({ ...legacy, doubleSessions: [{ workerId: "s-1", epoch: window.epoch, doubleId: "double-two" }] })).toThrow("double claims are malformed")
})

test("dialog wait is claimable; stale and missing feeds never claim", () => {
  const dialog = feed("fresh", [worker("dialog-waiting", "2026-09-21T12:01:00Z")])
  expect(claimSignals(EMPTY_DOUBLE_CLAIMS, dialog, window).added[0]?.lifecycle).toBe("dialog-waiting")
  expect(claimSignals(EMPTY_DOUBLE_CLAIMS, { ...dialog, status: "stale" }, window).added).toEqual([])
  expect(claimSignals(EMPTY_DOUBLE_CLAIMS, { ...dialog, status: "missing", workers: [] }, window).added).toEqual([])
})

test("retirement tombstones the slot and prevents a later signal claim", () => {
  const active = claimSignals(EMPTY_DOUBLE_CLAIMS, feed("fresh", [worker("resting", "2026-09-21T12:01:00Z")]), window).book
  const retired = claimSignals(active, feed("fresh", [worker("retired", undefined, { retirement: { kind: "archived" } })]), window).book
  expect(retired.retiredSlots).toEqual(["w-1"])
  expect(claimSignals(retired, feed("fresh", [worker("resting", "2026-09-21T12:02:00Z")]), window).added).toEqual([])
})

test("a pre-window activity stamp and a session without a stamp are ignored", () => {
  expect(claimSignals(EMPTY_DOUBLE_CLAIMS, feed("fresh", [worker("resting", "2026-09-21T11:59:00Z"), worker("resting", undefined, { slot: "w-2", sessionId: "s-2" })]), window).added).toEqual([])
})

test("two authority epochs at the same instant can each claim a new rest", () => {
  const resting = feed("fresh", [worker("resting", "2026-09-21T12:01:00Z")])
  const first = claimSignals(EMPTY_DOUBLE_CLAIMS, resting, window)
  const second = claimSignals(first.book, resting, { epoch: "afk-second", from: openedAt })
  expect(second.added).toMatchObject([{ epoch: "afk-second", sessionId: "s-1" }])
})

test("private store uses the doubles namespace", () => {
  expect(dayDoubleRoot({ XDG_STATE_HOME: "/tmp/state" })).toBe("/tmp/state/tend/day/doubles")
})

test("one claimed signal gets one attributable decision, including an idempotent retry", () => {
  const claimed = claimSignals(EMPTY_DOUBLE_CLAIMS, feed("fresh", [worker("resting", "2026-09-21T12:01:00Z")]), window)
  const signal = claimed.added[0]!
  const input = { claimId: signal.id, workerId: signal.sessionId, outcome: "held" as const,
    question: "Which API name?", options: ["old", "new"], answer: "", reason: "Both names change the public API.", undo: "", reach: "product" as const }
  const settled = settleClaim(claimed.book, input, "double-one", "2026-09-21T12:02:00Z")
  expect(settled.decisions).toMatchObject([{ ...input, doubleId: "double-one" }])
  expect(settleClaim(settled, input, "double-one", "2026-09-21T12:02:01Z")).toBe(settled)
  expect(() => settleClaim(settled, { ...input, outcome: "answered", answer: "old", performedOperation: "actions.workers.answer", performedInputJson: "{}" }, "double-one", "2026-09-21T12:02:01Z")).toThrow("already has a different decision")
})

test("a loop claim and a double decision share the durable book turn", async () => {
  const root = await mkdtemp(join(tmpdir(), "day-double-decision-race-"))
  try {
    const first = await claimAndSave(root, feed("fresh", [worker("resting", "2026-09-21T12:01:00Z")]), window)
    const input = { claimId: first.added[0]!.id, workerId: "s-1", outcome: "nothing needed" as const,
      question: "", options: [], answer: "", reason: "The Worker had no open question.", undo: "", reach: "local" as const }
    await Promise.all([
      claimAndSave(root, feed("fresh", [worker("resting", "2026-09-21T12:02:00Z")]), window),
      recordDoubleDecision(root, input, "double-one", "2026-09-21T12:03:00Z"),
    ])
    const saved = await readDoubleClaimBook(root)
    expect(saved.claims).toHaveLength(2)
    expect(saved.decisions).toMatchObject([{ claimId: input.claimId, doubleId: "double-one" }])
  } finally { await rm(root, { recursive: true, force: true }) }
})

test("the double's account is optional: an answer settles without naming its call, and a book from before the gate still reads", () => {
  const { book, added } = claimSignals(EMPTY_DOUBLE_CLAIMS, feed("fresh", [worker("resting", "2026-09-21T12:01:00Z")]), window)
  const answered = settleClaim(book, { claimId: added[0]!.id, workerId: "s-1", outcome: "answered", question: "Keep it?", options: [], answer: "Keep it.", reason: "The Goal.", undo: "", reach: "local" }, "double-one", "2026-09-21T12:02:00Z")
  expect(answered.decisions).toHaveLength(1)
  const legacy = { ...JSON.parse(JSON.stringify(answered)), checks: [{ claimId: added[0]!.id, sessionId: "checker-one", verdict: "waits", reason: "Old advice." }] }
  expect(decodeDoubleClaimBook(legacy)).toEqual(answered)
})
