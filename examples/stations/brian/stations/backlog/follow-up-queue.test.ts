import { describe, expect, test } from "bun:test"
import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { loadDurableFileSync, saveDurableFile } from "./lib/durable-file"
import { buildShapeOf } from "./batching"
import { collectedIdsOf, skippedOf, decodeQueue, DECISIONS_FOR_BRIAN, EMPTY_QUEUE, FOLLOW_UP_BATCH_LABEL, FOLLOW_UP_QUEUE, followUpQueueOf, type Candidate, type FollowUpQueueSettings, type QueueState, type QueueWorld } from "./follow-up-queue"
import type { Patch, Ticket } from "./sources/contract"

const HOUR_MS = 3_600_000
const NOW = Date.parse("2026-11-05T12:00:00Z")
const CYCLE = 42

const ticketOf = (id: string, given: Partial<Ticket> = {}): Ticket => {
  const title = given.title ?? `[Follow-up from THE-1] Fix ${id}`
  const body = given.body ?? `Tighten ${id}.\n\nDone when: ${id} is tight.`
  return { id, title, body, text: `${title}\n\n${body}`, url: null, project: null, parent: null, priority: "none", status: "triage", state: "Triage", cycle: null, estimate: null, labels: [], sortOrder: 0, blockedBy: [], assignee: "me", updatedAt: "", isGone: false, duplicateOf: null, ...given }
}

/** Linear as the queue sees it: tickets by id, each write kept. */
const fakeLinear = (settings: FollowUpQueueSettings = FOLLOW_UP_QUEUE, initial: QueueState = EMPTY_QUEUE, path: string | null = null) => {
  let now = NOW
  let made = 9000
  const tickets = new Map<string, Ticket>()
  const comments: { id: string; text: string }[] = []
  const started: string[] = []
  const writes: { id: string; patch: Patch }[] = []
  const apply = (id: string, patch: Patch) => {
    const before = tickets.get(id) ?? ticketOf(id)
    const { duplicate, project: _project, ...rest } = patch
    tickets.set(id, { ...before, ...rest, ...(duplicate === undefined ? {} : { status: "done", state: "Duplicate", duplicateOf: { of: duplicate, said: null } }), ...(rest.status === "triage" ? { duplicateOf: null, state: "Triage" } : {}) })
  }
  const world: QueueWorld = {
    create: async (draft) => {
      made += 1
      const id = `THE-${made}`
      tickets.set(id, ticketOf(id, { title: draft.title, body: draft.body, labels: draft.labels, status: "backlog" }))
      return id
    },
    update: async (id, patch) => { writes.push({ id, patch }); apply(id, patch) },
    comment: async (id, text) => { comments.push({ id, text }); return `c-${comments.length}` },
    read: async (id) => tickets.get(id)!,
    currentCycle: async () => CYCLE,
    start: async (id) => { started.push(id); apply(id, { status: "inProgress" }) },
    save: async (state) => { if (path !== null) await saveDurableFile(path, state) },
    now: () => now,
  }
  const queue = followUpQueueOf(initial, world, settings)
  const file = async (...ids: string[]) => {
    for (const id of ids) if (!tickets.has(id)) tickets.set(id, ticketOf(id))
    await queue.pass(ids.map((id): Candidate => ({ ticket: tickets.get(id)!, hasProposal: false, isWorked: false })))
  }
  const followUps = (count: number, from = 100) => Array.from({ length: count }, (_, index) => `THE-${from + index}`)
  return { queue, tickets, comments, started, writes, file, followUps, pass: (candidates: Candidate[]) => queue.pass(candidates), later: (hours: number) => { now += hours * HOUR_MS } }
}

const QUIET: FollowUpQueueSettings = { startAt: 10, quietHours: 24, cap: 30 }

describe("follow-ups collect on one Backlog-held ticket", () => {
  test("three follow-ups filed open one collecting ticket; each is appended with its ask and Done when and closed as its duplicate with a comment naming it; filed again, nothing changes", async () => {
    const linear = fakeLinear()
    await linear.file("THE-101", "THE-102", "THE-103")
    const open = linear.queue.state().open!
    expect(open).toMatchObject({ id: "THE-9001", number: 1 })
    expect(open.collected.map((each) => each.id)).toEqual(["THE-101", "THE-102", "THE-103"])
    const batch = linear.tickets.get("THE-9001")!
    expect(batch).toMatchObject({ title: "Follow-ups batch 1", labels: [FOLLOW_UP_BATCH_LABEL] })
    expect(batch.body).toContain("## THE-102 · [Follow-up from THE-1] Fix THE-102\n\nTighten THE-102.\n\n**Done when:** THE-102 is tight.")
    expect(collectedIdsOf(batch.body)).toEqual(["THE-101", "THE-102", "THE-103"])
    expect(linear.tickets.get("THE-101")!.duplicateOf).toEqual({ of: "THE-9001", said: null })
    expect(linear.comments.filter((each) => each.id === "THE-101").map((each) => each.text)).toEqual([expect.stringContaining("Duplicate of THE-9001")])
    const writes = linear.writes.length
    await linear.queue.pass([{ ticket: ticketOf("THE-101"), hasProposal: false, isWorked: false }])
    expect(linear.writes.length).toBe(writes)
    expect(linear.queue.state().open!.collected).toHaveLength(3)
  })

  test("a follow-up that holds a decision for Brian, a proposal, or is already started stays its own ticket", async () => {
    const linear = fakeLinear()
    await linear.pass([
      { ticket: ticketOf("THE-201", { body: `${DECISIONS_FOR_BRIAN}: which default?` }), hasProposal: false, isWorked: false },
      { ticket: ticketOf("THE-202"), hasProposal: true, isWorked: false },
      { ticket: ticketOf("THE-203", { status: "inProgress" }), hasProposal: false, isWorked: false },
    ])
    expect(linear.queue.state().open).toBeNull()
    expect(linear.writes).toEqual([])
  })

  test("with startAt 10 the 10th follow-up starts the ticket: it joins the current cycle, a builder takes it, and the 11th opens the next collecting ticket", async () => {
    const linear = fakeLinear()
    for (const id of linear.followUps(10)) await linear.file(id)
    expect(linear.started).toEqual(["THE-9001"])
    expect(linear.tickets.get("THE-9001")!.cycle).toBe(CYCLE)
    expect(linear.queue.state().open).toBeNull()
    expect(linear.queue.state().started.map((each) => each.collected.length)).toEqual([10])
    await linear.file("THE-110")
    expect(linear.queue.state().open).toMatchObject({ id: "THE-9002", number: 2 })
    expect(linear.tickets.get("THE-9002")!.title).toBe("Follow-ups batch 2")
  })

  test("quiet: holding two, nothing starts at 23 hours with none added; at 24 hours it starts", async () => {
    const linear = fakeLinear(QUIET)
    await linear.file("THE-101", "THE-102")
    linear.later(23)
    await linear.pass([])
    expect(linear.started).toEqual([])
    linear.later(1)
    await linear.pass([])
    expect(linear.started).toEqual(["THE-9001"])
  })

  test("cap: a ticket never holds more than 30; at 30 it is full and starts, and the 31st follow-up opens the next collecting ticket", async () => {
    const linear = fakeLinear({ startAt: 100, quietHours: 24, cap: 30 })
    await linear.file(...linear.followUps(31))
    expect(linear.started).toEqual(["THE-9001"])
    expect(linear.queue.state().started[0]!.collected).toHaveLength(30)
    expect(linear.queue.state().open).toBeNull()
    await linear.file("THE-130")
    expect(linear.queue.state().open).toMatchObject({ id: "THE-9002" })
    expect(linear.queue.state().open!.collected.map((each) => each.id)).toEqual(["THE-130"])
  })

  test("the batch PR merges: its follow-ups are marked Done, except one the builder skipped, reopened with its decision, and one it left, re-collected into the next ticket", async () => {
    const linear = fakeLinear()
    await linear.file(...linear.followUps(10))
    await linear.queue.noteOutcome("THE-9001", [{ id: "THE-103", why: "Which label wins is Brian's call." }], ["THE-109"])
    linear.tickets.set("THE-9001", { ...linear.tickets.get("THE-9001")!, status: "done", state: "Done" })
    await linear.pass([])
    const statusOf = (id: string) => linear.tickets.get(id)!.status
    expect(linear.followUps(10).filter((id) => statusOf(id) === "done" && linear.writes.some((write) => write.id === id && write.patch.status === "done"))).toEqual(linear.followUps(10).filter((id) => id !== "THE-103" && id !== "THE-109"))
    expect(statusOf("THE-103")).toBe("triage")
    expect(linear.comments.some((each) => each.id === "THE-103" && each.text.startsWith(DECISIONS_FOR_BRIAN))).toBe(true)
    expect(linear.queue.state().open).toMatchObject({ id: "THE-9002" })
    expect(linear.queue.state().open!.collected.map((each) => each.id)).toEqual(["THE-109"])
    expect(linear.tickets.get("THE-109")!.duplicateOf).toEqual({ of: "THE-9002", said: null })
    expect(linear.queue.state().started).toEqual([])
    await linear.file("THE-103")
    expect(linear.queue.state().open!.collected.map((each) => each.id)).toEqual(["THE-109"])
  })

  test("first run: the open backlog folds in at most a ticket's worth each pass, each collecting ticket filled to cap", async () => {
    const linear = fakeLinear({ startAt: 100, quietHours: 24, cap: 30 })
    await linear.file(...linear.followUps(70))
    expect(linear.queue.state().started.map((batch) => batch.collected.length)).toEqual([30])
    await linear.pass(linear.followUps(70).map((id) => ({ ticket: linear.tickets.get(id)!, hasProposal: false, isWorked: false })))
    await linear.pass(linear.followUps(70).map((id) => ({ ticket: linear.tickets.get(id)!, hasProposal: false, isWorked: false })))
    expect(linear.queue.state().started.map((batch) => batch.collected.length)).toEqual([30, 30])
    expect(linear.queue.state().open!.collected.map((each) => each.id)).toEqual(linear.followUps(10, 160))
  })

  test("first run: twelve open follow-ups fold in oldest first", async () => {
    const linear = fakeLinear({ startAt: 100, quietHours: 24, cap: 30 })
    const ids = linear.followUps(12).reverse()
    await linear.file(...ids)
    expect(linear.queue.state().open!.collected.map((each) => each.id)).toEqual([...ids].reverse())
  })

  test("a follow-up from a batch's own review joins the next ticket and counts on the page as from a batch review", async () => {
    const linear = fakeLinear()
    await linear.file(...linear.followUps(10))
    linear.tickets.set("THE-300", ticketOf("THE-300", { title: "[Follow-up from THE-9001] Rename the flag" }))
    await linear.file("THE-300", "THE-301")
    expect(linear.queue.draw()).toMatchObject({ collecting: { id: "THE-9002", count: 2, startAt: 10, cap: 30 }, started: 1, fromBatch: 1, days: [{ day: "2026-11-05", collected: 12, fromBatch: 1 }] })
  })

  test("a reload keeps the collecting ticket and its count", async () => {
    const path = join(mkdtempSync(join(tmpdir(), "follow-ups-")), "backlog.follow-up-queue.json")
    const linear = fakeLinear(FOLLOW_UP_QUEUE, EMPTY_QUEUE, path)
    await linear.file("THE-101", "THE-102")
    const loaded = loadDurableFileSync(path, { decode: decodeQueue, missing: () => EMPTY_QUEUE })
    if (!loaded.ok) throw new Error(loaded.error)
    const again = fakeLinear(FOLLOW_UP_QUEUE, loaded.value)
    expect(again.queue.draw().collecting).toMatchObject({ id: "THE-9001", count: 2 })
    await again.file("THE-101")
    expect(again.queue.state().open!.collected).toHaveLength(2)
  })
})

describe("what a builder reports of a collecting ticket", () => {
  test("a skipped line names the follow-up and why; a line naming no follow-up is not one", () => {
    expect(skippedOf("the-7122: which label wins is Brian's call")).toEqual({ id: "THE-7122", why: "which label wins is Brian's call" })
    expect(skippedOf("it needs a decision")).toBeNull()
  })
})

describe("which build a ticket takes", () => {
  test("a follow-up no longer starts as its own batch: it goes to the queue; a collecting ticket builds on the batch path; a small ticket still batches", () => {
    expect(buildShapeOf(ticketOf("THE-1")).value).toBe("collect")
    expect(buildShapeOf(ticketOf("THE-2", { title: "Tidy", labels: ["Follow-up"], estimate: 2 })).value).toBe("collect")
    expect(buildShapeOf(ticketOf("THE-3", { title: "Follow-ups batch 1", labels: [FOLLOW_UP_BATCH_LABEL] })).value).toBe("queue")
    expect(buildShapeOf(ticketOf("THE-4", { title: "Trim the label", estimate: 1 })).value).toBe("batch")
    expect(buildShapeOf(ticketOf("THE-5", { title: "Rework", estimate: 3 })).value).toBe("own")
  })
})
