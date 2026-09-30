import { expect, test } from "bun:test"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import type { WorkersProjection, WorkerSummary } from "./controller"
import { dayFactsOf, dayFoldersOf } from "./day-feed"
import { publishDayWorkerFeed, readDayWorkerFeed } from "./lib/day-worker-feed"
import { projectWorkers } from "./lib/worker-projection"
import type { RosterEntry } from "./lib/worker-roster"
import type { ScreenSession } from "./view-model"

const NOW = Date.parse("2026-09-21T13:12:00Z")

test("Day reads Workers' own ask and child rules without counting a child's need twice", () => {
  const worker = (slot: string, sessionId: string, supervisor: string | null, depth: number): WorkerSummary => ({
    slot, sessionId, role: depth === 0 ? "frontline" : "background", origin: { kind: "user" }, supervisor, root: "w-parent", depth,
    goal: slot, state: "running", createdAt: "2026-09-21T13:00:00Z",
  })
  const parent = worker("w-parent", "s-parent", null, 0)
  const child = worker("w-child", "s-child", "s-parent", 1)
  const projection: WorkersProjection = {
    summary: { live: 2, resting: 0, returned: 0, pending: 0, failed: 0, departed: 0, archived: 0, migratedConversations: 0 },
    groups: [{ head: { kind: "frontline", slot: parent.slot, sessionId: parent.sessionId, goal: parent.goal }, members: [parent, child].map((one) => ({ slot: one.slot, sessionId: one.sessionId, role: one.role, depth: one.depth, status: one.state, goal: one.goal })) }],
    workers: [parent, child], ungrouped: [], cleanupFailures: [],
  }
  const sessions: ScreenSession[] = [
    { id: "s-parent", displayName: "Plan the day", conversation: { status: "running" }, lastActiveAt: "2026-09-21T13:00:00Z" },
    { id: "s-child", displayName: "Check the layout", conversation: { status: "waiting", question: "Which layout?", pendingRequests: 1, ask: { requestId: "q-1", kind: "text" } }, lastActiveAt: "2026-09-21T13:10:00Z" },
  ]
  const [row] = dayFactsOf(projection, sessions, [], NOW)
  expect(row).toMatchObject({ slot: "w-parent", sessionId: "s-parent", title: "Plan the day", work: "needs", ownNeeds: false })
  expect(row!.children).toMatchObject([{ slot: "w-child", sessionId: "s-child", title: "Check the layout", work: "needs", ownNeeds: true }])
})

const entry = (changes: Partial<RosterEntry> = {}): RosterEntry => ({
  slot: "w-1", role: "frontline", origin: { kind: "user" }, supervisor: null,
  root: "w-1", goal: "Review the plan", createdAt: "2026-09-21T13:00:00Z", ...changes,
})
const session = (status: "running" | "waiting" | "idle", revision = 1) => ({
  id: "s-1", displayName: "Review the plan", alive: true,
  conversation: { program: "pi", status, revision, epoch: 1, pendingRequests: status === "waiting" ? 1 : 0 },
  lastActiveAt: "2026-09-21T13:10:00Z",
})
const facts = (entries: RosterEntry[], sessions: ReturnType<typeof session>[] = []) =>
  dayFactsOf(projectWorkers(entries, sessions), sessions as ScreenSession[], [], NOW)

test("a pending slot with no session and a launch failure both reach Day", () => {
  expect(facts([entry()])).toMatchObject([{
    slot: "w-1", sessionId: null, lifecycle: "pending", goal: "Review the plan",
    createdAt: "2026-09-21T13:00:00Z",
  }])
  expect(facts([entry()])[0]?.retirement).toBeUndefined()
  expect(facts([entry({ launchFailure: { at: "2026-09-21T13:01:00Z", message: "clone failed" } })])).toMatchObject([{
    slot: "w-1", sessionId: null, lifecycle: "failed", failure: { at: "2026-09-21T13:01:00Z", message: "clone failed" },
  }])
})

test("one slot moves from running to dialog-waiting to resting without losing its identity", () => {
  const roster = [entry({ sessionId: "s-1" })]
  expect(facts(roster, [session("running")])[0]).toMatchObject({ slot: "w-1", sessionId: "s-1", lifecycle: "running" })
  expect(facts(roster, [session("waiting")])[0]).toMatchObject({ slot: "w-1", sessionId: "s-1", lifecycle: "dialog-waiting", signalAt: "2026-09-21T13:10:00Z" })
  expect(facts(roster, [session("idle")])[0]).toMatchObject({ slot: "w-1", sessionId: "s-1", lifecycle: "resting", signalAt: "2026-09-21T13:10:00Z" })
})

test("returned and explicitly retired workers publish, but a temporarily absent session is unknown", () => {
  const background = entry({ role: "background", origin: { kind: "session", sessionId: "supervisor" }, supervisor: "supervisor", sessionId: "s-1" })
  expect(facts([background], [session("idle")])[0]).toMatchObject({ lifecycle: "returned", sessionId: "s-1" })
  expect(facts([entry({ sessionId: "s-1" })])[0]).toMatchObject({ lifecycle: "unknown" })
  expect(facts([entry({ sessionId: "s-1" })])[0]?.retirement).toBeUndefined()
  expect(facts([entry({ sessionId: "s-1", archived: true })])[0]).toMatchObject({ lifecycle: "retired", retirement: { kind: "archived" } })
  expect(facts([entry({ sessionId: "s-1", departed: true })])[0]).toMatchObject({ lifecycle: "retired", retirement: { kind: "departed" } })
})

test("a launch failure and an archive tombstone survive the Workers-to-Day file", async () => {
  const root = await mkdtemp(join(tmpdir(), "day-worker-lifecycle-"))
  const rows = facts([
    entry({ slot: "failed", root: "failed", launchFailure: { at: "2026-09-21T13:01:00Z", message: "clone failed" } }),
    entry({ slot: "retired", root: "retired", sessionId: "s-1", archived: true }),
  ])
  try {
    await publishDayWorkerFeed(root, rows, NOW)
    expect((await readDayWorkerFeed(root, NOW + 1)).workers).toMatchObject([
      { slot: "failed", lifecycle: "failed", failure: { message: "clone failed" } },
      { slot: "retired", lifecycle: "retired", retirement: { kind: "archived" } },
    ])
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test("Day can see when a Worker received newer input after a double's signal", async () => {
  const root = await mkdtemp(join(tmpdir(), "day-worker-input-"))
  const roster = [entry({ sessionId: "s-1" })]
  const before = dayFactsOf(projectWorkers(roster, [session("idle")]), [{ ...session("idle"), inputRevision: 3 }], [], NOW)
  const after = dayFactsOf(projectWorkers(roster, [session("idle")]), [{ ...session("idle"), inputRevision: 4 }], [], NOW)
  try {
    await publishDayWorkerFeed(root, before, NOW)
    expect((await readDayWorkerFeed(root, NOW + 1)).workers[0]?.inputRevision).toBe(3)
    await publishDayWorkerFeed(root, after, NOW + 2)
    expect((await readDayWorkerFeed(root, NOW + 3)).workers[0]?.inputRevision).toBe(4)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test("each filed Worker carries its folder's name, and the folders publish with the slots they hold", () => {
  const record = {
    folders: [{ id: "f-1", label: "Reviews" }, { id: "f-2", label: "Chores" }],
    filed: { "w-2": { folder: "f-1", place: 1, lastSeen: "" }, "w-1": { folder: "f-1", place: 0, lastSeen: "" }, "w-gone": { folder: "f-9", place: 0, lastSeen: "" } },
    sort: {},
  }
  const roster = [entry({ sessionId: "s-1" }), entry({ slot: "w-2", root: "w-2", goal: "Chase CI" })]
  const rows = dayFactsOf(projectWorkers(roster, [session("running")]), [session("running")] as ScreenSession[], [], NOW, [], record)
  expect(rows.find((row) => row.slot === "w-1")?.folder).toBe("Reviews")
  expect(rows.find((row) => row.slot === "w-2")?.folder).toBe("Reviews")
  expect(dayFactsOf(projectWorkers(roster, []), [], [], NOW).every((row) => row.folder === undefined)).toBe(true)
  expect(dayFoldersOf(record)).toEqual([{ id: "f-1", name: "Reviews", workers: ["w-1", "w-2"] }, { id: "f-2", name: "Chores", workers: [] }])
})
