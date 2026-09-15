/**
 * What the Backlog does on its own as time passes, and what a press or a
 * worker's report leads to — over a Linear that answers tickets and takes
 * comments and filings, and workers that start, speak and report. Phrased
 * over the world, never over the lane store behind it.
 */

import { describe, expect, test } from "bun:test"

import type { Io } from "./lanes"
import type { Mode, Report, Session } from "./memory"
import type { Rank, Ticket } from "./sources/contract"
import { makeStore } from "./store"

const ME = "me"
const MINUTE_MS = 60_000

type Given = Partial<Ticket> & { id: string }
type Happened =
  | { kind: "started"; ticket: string; session: string; goal: string; branch: string }
  | { kind: "spoken"; session: string; words: string }
  | { kind: "stopped"; session: string }
  | { kind: "retired"; session: string }
  | { kind: "commented"; ticket: string; body: string }
  | { kind: "filed"; ticket: string; rank: Rank }

const ticket = (given: Given): Ticket => ({
  title: `Ticket ${given.id}`, body: "", url: null, project: null, size: null, blockedBy: [], assignee: ME, rank: null, updatedAt: "2026-09-14T10:00:00Z", isGone: false,
  ...given,
})

/** A Backlog standing over a fake Linear and fake workers, and every way to act on it. */
const standing = async (tickets: Given[], switches: Partial<Record<"grooming" | "starting", Mode>> = {}) => {
  let now = 0
  let listed = tickets.map(ticket)
  const happened: Happened[] = []
  const roster = new Map<string, Session>()
  const mailbox = new Map<string, Report[]>()
  let sessions = 0
  let file: string | null = null
  const io: Io = {
    settings: { me: ME, capacity: 10, statePath: "backlog.json", branch: "brian" },
    now: () => now,
    file: { read: async () => file, write: async (_path, text) => { file = text } },
    roster: async () => [...roster.values()],
    tickets: {
      name: "Linear · THE",
      list: async () => listed,
      file: async (id, rank) => {
        listed = listed.map((candidate) => (candidate.id === id ? { ...candidate, rank } : candidate))
        happened.push({ kind: "filed", ticket: id, rank })
      },
      comment: async (id, body) => { happened.push({ kind: "commented", ticket: id, body }) },
    },
    workers: {
      findOrCreate: async (remembered, input) => {
        if (remembered !== null && roster.has(remembered.id)) return { session: remembered, isNew: false }
        sessions += 1
        const session: Session = { id: `sess-${sessions}`, running: true, checkout: "", startedAt: now, lastActiveAt: now }
        roster.set(session.id, session)
        happened.push({ kind: "started", ticket: input.goal.match(/ticket (\S+):/)?.[1] ?? "?", session: session.id, goal: input.goal, branch: input.branch })
        return { session, isNew: true }
      },
      send: async (session, words) => { happened.push({ kind: "spoken", session: session.id, words }) },
      stop: async (session) => { roster.delete(session.id); happened.push({ kind: "stopped", session: session.id }) },
      retire: async (session) => { roster.delete(session.id); happened.push({ kind: "retired", session: session.id }) },
    },
    reports: { take: async (session) => mailbox.get(session.id)?.shift() ?? null },
  }
  const store = makeStore(io)
  for (const [name, mode] of Object.entries(switches)) await store.actions.setSwitch(name as "grooming" | "starting", mode)
  await store.refresh()
  return {
    store, happened, io,
    row: (id: string) => {
      const row = store.rows().find((candidate) => candidate.id === id)
      if (row === undefined) throw new Error(`${id} is not on the page.`)
      return row
    },
    report: (session: string, report: Report) => {
      mailbox.set(session, [...(mailbox.get(session) ?? []), report])
      const live = roster.get(session)
      if (live !== undefined) roster.set(session, { ...live, running: false })
    },
    linearNow: (next: Given[]) => { listed = next.map(ticket) },
    wait: (minutes: number) => { now += minutes * MINUTE_MS },
    tick: async (minutes = 2) => { now += minutes * MINUTE_MS; await store.tick() },
    persisted: () => file,
  }
}

const started = (happened: Happened[]) => happened.filter((event): event is Extract<Happened, { kind: "started" }> => event.kind === "started")
const commented = (happened: Happened[]) => happened.filter((event) => event.kind === "commented")

describe("what a row says", () => {
  test("a new ticket waits for Groom; a groomed one waits for Brian to file it; a ticket in Now assigned to Brian waits for Start", async () => {
    const tend = await standing([
      { id: "THE-1", size: "3 pts", project: "Notifications" },
      { id: "THE-2", rank: "now" },
      { id: "THE-3", rank: "now", blockedBy: ["THE-2"] },
      { id: "THE-4", rank: "now", assignee: "someone-else" },
      { id: "THE-5", rank: "next" },
    ])
    expect(tend.row("THE-1")).toMatchObject({ plate: "new", press: "groom", headline: "new · 3 pts · Notifications" })
    expect(tend.row("THE-2")).toMatchObject({ plate: "now", press: "start", headline: "ready · " })
    expect(tend.row("THE-3")).toMatchObject({ plate: "now", press: null, headline: "blocked by THE-2", headlineTone: "warn" })
    expect(tend.row("THE-4")).toMatchObject({ plate: "now", press: null, headline: "not yours" })
    expect(tend.row("THE-5")).toMatchObject({ plate: "next", press: null, headline: "not in Now", whyNot: { start: ["not in Now"] } })
  })

  test("Not now is a mute: the ticket stays in Linear and leaves the ranked plates until unmuted", async () => {
    const tend = await standing([{ id: "THE-1", rank: "later" }])
    await tend.store.actions.notNow("THE-1")
    expect(tend.row("THE-1")).toMatchObject({ plate: "notNow", press: "unmute", headline: "not now" })
    await tend.store.actions.unmute("THE-1")
    expect(tend.row("THE-1")).toMatchObject({ plate: "later", press: null })
    expect(tend.happened).toEqual([])
  })
})

describe("grooming", () => {
  test("under off, nothing starts by itself; a press starts the groom worker with the ticket's brief", async () => {
    const tend = await standing([{ id: "THE-1", title: "Accept net-new Deadline notifications" }])
    await tend.tick()
    expect(started(tend.happened)).toEqual([])
    await tend.store.actions.groom("THE-1")
    expect(tend.row("THE-1")).toMatchObject({ press: "stop", headline: "Pending", pending: "groom" })
    await tend.tick()
    expect(started(tend.happened)).toMatchObject([{ ticket: "THE-1", session: "sess-1", branch: "brian/the-1" }])
    expect(started(tend.happened)[0]!.goal).toContain("Groom ticket THE-1: Accept net-new Deadline notifications.")
    expect(started(tend.happened)[0]!.goal).toContain("waits for Brian as a draft")
    expect(tend.row("THE-1")).toMatchObject({ plate: "new", press: "stop", headline: "grooming" })
  })

  test("under ask, the worker starts on its own and its brief waits as a draft; Post puts it on the ticket and the ticket reads groomed", async () => {
    const tend = await standing([{ id: "THE-1" }], { grooming: "ask" })
    await tend.tick()
    expect(started(tend.happened)).toMatchObject([{ ticket: "THE-1", session: "sess-1" }])
    tend.report("sess-1", { kind: "brief", stamp: "", body: "What: …\nWhere: …", findings: ["duplicate of THE-9?"] })
    await tend.tick()
    expect(commented(tend.happened)).toEqual([])
    expect(tend.row("THE-1")).toMatchObject({ plate: "new", press: "post", headline: "brief drafted · 1 findings", headlineTone: "warn" })
    await tend.store.actions.post("THE-1")
    expect(commented(tend.happened)).toEqual([{ kind: "commented", ticket: "THE-1", body: "What: …\nWhere: …" }])
    expect(tend.row("THE-1")).toMatchObject({ plate: "new", press: null, headline: "groomed · " })
    await tend.tick()
    expect(started(tend.happened)).toHaveLength(1)
  })

  test("under auto, the brief goes straight onto the ticket", async () => {
    const tend = await standing([{ id: "THE-1" }], { grooming: "auto" })
    await tend.tick()
    tend.report("sess-1", { kind: "brief", stamp: "", body: "the brief", findings: [] })
    await tend.tick()
    expect(commented(tend.happened)).toEqual([{ kind: "commented", ticket: "THE-1", body: "the brief" }])
    expect(tend.row("THE-1")).toMatchObject({ press: null, headline: "groomed · " })
  })

  test("a ticket edited under a drafted brief is groomed again rather than posted stale", async () => {
    const tend = await standing([{ id: "THE-1" }], { grooming: "ask" })
    await tend.tick()
    tend.report("sess-1", { kind: "brief", stamp: "", body: "old", findings: [] })
    await tend.tick()
    tend.linearNow([{ id: "THE-1", updatedAt: "2026-09-14T12:00:00Z" }])
    await tend.tick(5)
    await tend.store.actions.post("THE-1")
    expect(commented(tend.happened)).toEqual([])
    expect(tend.row("THE-1")).toMatchObject({ press: "stop", headline: "Pending", pending: "groom" })
  })

  test("filing a groomed ticket into Now ends its grooming and, under starting auto, the groom worker still on the board is woken with the work", async () => {
    const tend = await standing([{ id: "THE-1" }], { grooming: "auto", starting: "auto" })
    await tend.tick()
    tend.report("sess-1", { kind: "brief", stamp: "", body: "the brief", findings: [] })
    await tend.tick()
    await tend.store.actions.file("THE-1", "now")
    expect(tend.happened.filter((event) => event.kind === "filed")).toEqual([{ kind: "filed", ticket: "THE-1", rank: "now" }])
    expect(tend.row("THE-1")).toMatchObject({ plate: "now", press: "start" })
    await tend.tick()
    expect(started(tend.happened)).toHaveLength(1)
    expect(tend.happened.filter((event) => event.kind === "spoken")).toEqual([{ kind: "spoken", session: "sess-1", words: expect.stringContaining("Work ticket THE-1") }])
    expect(tend.row("THE-1")).toMatchObject({ plate: "now", headline: "working", press: "stop" })
  })
})

describe("starting", () => {
  test("a worker's question puts the ticket to Brian; his answer reaches the worker and the row goes back to working", async () => {
    const tend = await standing([{ id: "THE-1", rank: "now" }], { starting: "ask" })
    await tend.tick()
    tend.report("sess-1", { kind: "question", question: "emit only, or emit + deliver?" })
    await tend.tick()
    expect(tend.row("THE-1")).toMatchObject({ plate: "now", press: "answer", headline: "asks you · emit only, or emit + deliver?" })
    await tend.store.actions.answer("THE-1", "emit only")
    await tend.tick()
    expect(tend.happened.filter((event) => event.kind === "spoken")).toEqual([{ kind: "spoken", session: "sess-1", words: expect.stringContaining("Brian says: emit only") }])
    expect(started(tend.happened)).toHaveLength(1)
  })

  test("a ticket that leaves Linear while a worker is on it stays until the worker is retired", async () => {
    const tend = await standing([{ id: "THE-1", rank: "now" }], { starting: "auto" })
    await tend.tick()
    tend.linearNow([])
    await tend.tick(5)
    expect(tend.happened.filter((event) => event.kind === "retired")).toEqual([{ kind: "retired", session: "sess-1" }])
    expect(tend.store.rows()).toEqual([])
  })

  test("a worker that quits twice at the same edit gives the ticket back to Brian; his press re-arms one try", async () => {
    const tend = await standing([{ id: "THE-1", rank: "now" }], { starting: "auto" })
    await tend.tick()
    tend.report("sess-1", { kind: "failed", reason: "no tests" })
    await tend.tick()
    expect(started(tend.happened)).toHaveLength(1)
    expect(tend.row("THE-1")).toMatchObject({ press: "stop", headline: "working" })
    tend.report("sess-1", { kind: "failed", reason: "still no tests" })
    await tend.tick()
    expect(tend.row("THE-1")).toMatchObject({ press: "start", headline: "failed twice at this ticket", headlineTone: "bad" })
    await tend.tick()
    expect(tend.happened.filter((event) => event.kind === "spoken")).toHaveLength(1)
    await tend.store.actions.start("THE-1")
    await tend.tick()
    expect(tend.happened.filter((event) => event.kind === "spoken")).toHaveLength(2)
  })
})

describe("what is remembered", () => {
  test("the switches and each ticket's memory survive a restart; the tickets themselves do not", async () => {
    const tend = await standing([{ id: "THE-1" }], { grooming: "ask" })
    await tend.tick()
    tend.report("sess-1", { kind: "brief", stamp: "", body: "the brief", findings: ["one"] })
    await tend.tick()
    const saved = JSON.parse(tend.persisted()!) as { version: number; switches: unknown; memories: Record<string, { draft: unknown }> }
    expect(saved.version).toBe(1)
    expect(saved.switches).toEqual({ grooming: "ask", starting: "off" })
    expect(saved.memories["THE-1"]!.draft).toMatchObject({ body: "the brief" })
    expect(Object.keys(saved)).toEqual(["version", "switches", "memories"])
    const again = makeStore(tend.io)
    await again.load()
    expect(again.read().switches).toEqual({ grooming: "ask", starting: "off" })
    expect(again.read().subjects).toEqual([])
  })
})
