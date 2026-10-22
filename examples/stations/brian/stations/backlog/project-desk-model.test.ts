import { expect, test } from "bun:test"

import { caughtUp, deskModelOf, readClosedTickets, readProjectDesk, readProjectThread, threadOf, withOlder, type DeskIo, type DeskMessage, type DeskPeer, type DeskTicket, type ThreadPage } from "./project-desk-model"
import type { PublishedPr } from "./lib/published-prs"

const DEADLINES = { id: "p1", name: "Deadlines" }
const PERSON = { kind: "user" } as const
const UNASKED = { kind: "unasked" } as const
const PROJECT_REF = { kind: "project", id: "p1", target: { station: "backlog", desk: "project:p1" } }

const ticket = (id: string, over: Partial<DeskTicket> = {}): DeskTicket => ({ id, title: `Ticket ${id}`, url: `https://linear.app/the/issue/${id}`, priority: "medium", status: "inProgress", state: "In Progress", cycle: 42, sortOrder: 0, ...over })

const peer = (id: string, ticketKey: string | null, over: Partial<DeskPeer> = {}): DeskPeer => ({
  id, callsign: `called-${id}`, displayName: `Build ${ticketKey ?? id}`, station: { id: "workers", name: "Workers" }, archived: false, glance: { status: "running", pendingRequests: 0, asks: { waiting: 0, open: 0 } },
  refs: ticketKey === null ? [PROJECT_REF] : [{ kind: "ticket", id: ticketKey, target: { station: "backlog", desk: ticketKey } }, PROJECT_REF],
  ...over,
})

const message = (id: string, at: string, to: string, revision: number, body = `Words ${id}`): DeskMessage => ({
  id, revision, at, from: { id: "w-a", callsign: "brave-heron" }, to: { id: to, callsign: `called-${to}` }, delivery: "steer", body,
})

const io = (over: Partial<DeskIo> = {}): DeskIo => ({
  projectWithId: async (id) => (id === "p1" ? DEADLINES : null),
  tickets: async () => [ticket("THE-1", { cycle: null, status: "prioritized", sortOrder: -40.5 }), ticket("THE-3", { priority: "high", sortOrder: -212020 })],
  peers: async () => [],
  prs: async () => ({ kind: "unpublished" }),
  thread: async () => ({ messages: [], older: null }),
  ...over,
})

test("a project's tickets stand in the order Brian drags them into in Linear (its sortOrder, lowest first), not the order Linear lists them in, each with Linear's status, priority and cycle as facts, and opens its desk only when the page lists it", async () => {
  const desk = deskModelOf(await readProjectDesk(io(), "p1", PERSON, "cached"), UNASKED, new Set(["THE-1"]))
  if (desk.kind !== "known" || desk.work.kind !== "byTicket") throw new Error("expected a read desk")
  expect(desk.project).toEqual(DEADLINES)
  expect(desk.work.tickets.map((row) => [row.key, row.facts, row.opens])).toEqual([
    ["THE-3", { status: "In progress", priority: "High", cycle: "Cycle 42" }, { kind: "linear", url: "https://linear.app/the/issue/THE-3" }],
    ["THE-1", { status: "Prioritized", priority: "Medium", cycle: null }, { kind: "desk" }],
  ])
})

test("the Workers and PR lanes on the project stand under the ticket each wears, with a state dot and word; archived ones are not work", async () => {
  const peers = [
    peer("w-build", "THE-1"),
    peer("p-review", "the-1", { station: { id: "prs", name: "Pull Requests" }, glance: { status: "waiting", pendingRequests: 0, asks: { waiting: 0, open: 0 } }, displayName: "Review #212" }),
    peer("w-old", "THE-1", { archived: true }),
    peer("w-other", "THE-3", { glance: { status: "idle", pendingRequests: 0, asks: { waiting: 0, open: 0 } } }),
  ]
  const desk = deskModelOf(await readProjectDesk(io({ peers: async () => peers }), "p1", PERSON, "cached"), UNASKED, new Set())
  if (desk.kind !== "known" || desk.work.kind !== "byTicket") throw new Error("expected a read desk")
  expect(desk.work.tickets.map((row) => [row.key, row.work.map((work) => [work.id, work.station, work.standing.dot, work.standing.word])])).toEqual([
    ["THE-3", [["w-other", "Workers", "settled", "settled"]]],
    ["THE-1", [["w-build", "Workers", "working", "working"], ["p-review", "Pull Requests", "needs", "needs you"]]],
  ])
  expect(desk.work.elsewhere).toEqual({ work: [], prs: [] })
  expect(desk.live).toBe(3)
})

test("a peer reads as Workers reads it: a running turn with a question pending needs you, and one waiting for its machine's memory says so", async () => {
  const peers = [
    peer("w-asking", "THE-1", { glance: { status: "running", pendingRequests: 1, asks: { waiting: 0, open: 0 } } }),
    peer("w-held", "THE-1", { glance: { status: "idle", pendingRequests: 0, asks: { waiting: 0, open: 0 }, waitingForMemory: { since: "2026-10-16T00:00:00.000Z" } } }),
  ]
  const desk = deskModelOf(await readProjectDesk(io({ peers: async () => peers }), "p1", PERSON, "cached"), UNASKED, new Set())
  if (desk.kind !== "known" || desk.work.kind !== "byTicket") throw new Error("expected a read desk")
  expect(desk.work.tickets.find((row) => row.key === "THE-1")?.work.map((work) => [work.id, work.standing.dot, work.standing.word])).toEqual([
    ["w-asking", "needs", "needs you"],
    ["w-held", "queued", "waiting for memory"],
  ])
})

test("work on a ticket the project no longer lists stands apart, naming its ticket; a terminal on the project holds no conversation", async () => {
  const peers = [peer("w-done", "THE-9"), peer("t-shell", "THE-1", { glance: null })]
  const desk = deskModelOf(await readProjectDesk(io({ peers: async () => peers }), "p1", PERSON, "cached"), UNASKED, new Set())
  if (desk.kind !== "known" || desk.work.kind !== "byTicket") throw new Error("expected a read desk")
  expect(desk.work.elsewhere.work.map((work) => [work.id, work.ticket])).toEqual([["w-done", "THE-9"]])
  expect(desk.work.tickets.find((row) => row.key === "THE-1")?.work.map((work) => work.standing)).toEqual([{ dot: "idle", word: "terminal" }])
})

test("tickets Linear cannot read leave the work standing with its tickets named, and say why", async () => {
  const desk = deskModelOf(await readProjectDesk(io({ tickets: async () => { throw new Error("Linear is unreachable") }, peers: async () => [peer("w-build", "THE-1")] }), "p1", PERSON, "cached"), UNASKED, new Set())
  if (desk.kind !== "known") throw new Error("expected a known project")
  expect(desk.work).toEqual({ kind: "unread", why: "Linear is unreachable", sessions: [expect.objectContaining({ id: "w-build", ticket: "THE-1" })], prs: [] })
})

test("a desk for a project Backlog does not know says so, and reads nothing else", async () => {
  let read = 0
  const desk = deskModelOf(await readProjectDesk(io({ tickets: async () => { read += 1; return [] } }), "p-gone", PERSON, "cached"), UNASKED, new Set())
  expect(desk).toEqual({ kind: "unknown", project: "p-gone" })
  expect(read).toBe(0)
})

test("the desk reads the newest page of the thread among the project's sessions, by the project's ref", async () => {
  const asked: unknown[] = []
  const read = await readProjectDesk(io({ thread: async (ref, before) => { asked.push([ref, before]); return { messages: [message("m1", "2026-10-15T09:00:00Z", "w-b", 3)], older: "c1" } } }), "p1", PERSON, "cached")
  expect(asked).toEqual([[{ kind: "project", id: "p1" }, null]])
  expect(read.kind === "known" ? read.thread.older : null).toBe("c1")
})

test("the thread is every page read, each message once, oldest first; a row names its first line and the recipient's transcript place, and each end by its session's callsign", () => {
  const newest = { messages: [message("m2", "2026-10-15T09:05:00Z", "w-b", 4), message("m3", "2026-10-15T09:05:00Z", "w-a", 2, "\n\nFirst line\nsecond line")], older: "c1" }
  const older = { messages: [message("m1", "2026-10-15T09:00:00Z", "w-b", 3), message("m2", "2026-10-15T09:05:00Z", "w-b", 4)], older: null }
  const rows = threadOf(withOlder(newest, older).messages)
  expect(rows.map((row) => row.id)).toEqual(["m1", "m3", "m2"])
  expect(rows[1]).toEqual({ id: "m3", from: { id: "w-a", callsign: "brave-heron" }, to: { id: "w-a", callsign: "called-w-a" }, delivery: "steer", at: "2026-10-15T09:05:00Z", gist: "First line", body: "\n\nFirst line\nsecond line", place: { session: "w-a", revision: 2 } })
  expect(rows[0]!.to).toEqual({ id: "w-b", callsign: "called-w-b" })
})

test("an agent reads the desk and its older pages only for a project it is on, and the thread is never read for one it is not", async () => {
  let threads = 0
  const reads = io({ peers: async () => [peer("w-build", "THE-1")], thread: async () => { threads += 1; return { messages: [], older: null } } })
  expect((await readProjectDesk(reads, "p1", { kind: "agent", sessionId: "w-build" }, "cached")).kind).toBe("known")
  await expect(readProjectDesk(reads, "p1", { kind: "agent", sessionId: "w-stranger" }, "cached")).rejects.toThrow("not on it")
  await expect(readProjectThread(reads, "p1", "c1", { kind: "agent", sessionId: "w-stranger" })).rejects.toThrow("not on it")
  expect(threads).toBe(1)
})

test("the project's lead reads its desk and older pages as the peer it is, and stands in no work row nor counts as live work", async () => {
  const pages: unknown[] = []
  const lead = peer("lead-p1", null, { station: { id: "backlog", name: "Backlog" }, glance: { status: "idle", pendingRequests: 0, asks: { waiting: 0, open: 0 } }, displayName: "Lead · Deadlines", refs: [PROJECT_REF, { ...PROJECT_REF, kind: "project-lead" }] })
  const reads = io({ peers: async () => [peer("w-build", "THE-1"), lead], thread: async (_ref, before) => { pages.push(before); return { messages: [], older: null } } })
  const read = await readProjectDesk(reads, "p1", { kind: "agent", sessionId: "lead-p1" }, "cached")
  expect(read).toMatchObject({ kind: "known", peers: [{ id: "w-build" }, { id: "lead-p1" }] })
  expect(await readProjectThread(reads, "p1", "c1", { kind: "agent", sessionId: "lead-p1" })).toEqual({ messages: [], older: null })
  expect(pages).toEqual([null, "c1"])
  const desk = deskModelOf(read, UNASKED, new Set())
  if (desk.kind !== "known" || desk.work.kind !== "byTicket") throw new Error("expected a read desk")
  expect([...desk.work.tickets.flatMap((row) => row.work), ...desk.work.elsewhere.work].map((work) => work.id)).toEqual(["w-build"])
  expect(desk.live).toBe(1)
})

test("work under a ticket does not name the ticket's title again, alone or as one part of its name; work elsewhere keeps its name", async () => {
  const peers = [peer("w-same", "THE-3", { displayName: "Ticket THE-3" }), peer("w-own", "THE-3", { displayName: "Review #212" }), peer("p-lane", "THE-3", { displayName: "#212 · Ticket THE-3" }), peer("w-gone", "THE-9", { displayName: "Ticket THE-9" })]
  const desk = deskModelOf(await readProjectDesk(io({ peers: async () => peers }), "p1", PERSON, "cached"), UNASKED, new Set())
  if (desk.kind !== "known" || desk.work.kind !== "byTicket") throw new Error("expected a read desk")
  expect(desk.work.tickets[0]!.work.map((work) => [work.id, work.name])).toEqual([["w-same", null], ["w-own", "Review #212"], ["p-lane", "#212"]])
  expect(desk.work.elsewhere.work.map((work) => [work.id, work.name])).toEqual([["w-gone", "Ticket THE-9"]])
})

test("the desk reads only the project's open tickets; its closed ones, done or canceled, are read when asked for, stand apart in Linear's order named by their own state, and work still on one files under it", async () => {
  const asked: string[] = []
  const tickets = { open: [ticket("THE-3", { sortOrder: 2 })], closed: [ticket("THE-5", { status: "done", state: "Canceled", sortOrder: 9 }), ticket("THE-4", { status: "done", state: "Done", priority: "high", sortOrder: -1 })] }
  const reads = io({ tickets: async (_project, standing) => { asked.push(standing); return tickets[standing] }, peers: async () => [peer("p-merged", "THE-4", { station: { id: "prs", name: "Pull Requests" } })] })
  const read = await readProjectDesk(reads, "p1", PERSON, "cached")
  expect(asked).toEqual(["open"])
  const folded = deskModelOf(read, UNASKED, new Set())
  if (folded.kind !== "known" || folded.work.kind !== "byTicket") throw new Error("expected a read desk")
  expect(folded.work.closed).toEqual({ kind: "unasked" })
  expect(folded.work.elsewhere.work.map((work) => work.id)).toEqual(["p-merged"])
  const closed = await readClosedTickets(reads, "p1", PERSON, "cached")
  expect(asked).toEqual(["open", "closed"])
  const desk = deskModelOf(read, closed, new Set())
  if (desk.kind !== "known" || desk.work.kind !== "byTicket" || desk.work.closed.kind !== "read") throw new Error("expected the closed tickets read")
  expect(desk.work.tickets.map((row) => row.key)).toEqual(["THE-3"])
  expect(desk.work.closed.rows.map((row) => [row.key, row.facts.status, row.facts.priority, row.work.map((work) => work.id)])).toEqual([
    ["THE-4", "Done", "High", ["p-merged"]],
    ["THE-5", "Canceled", "Medium", []],
  ])
  expect(desk.work.elsewhere).toEqual({ work: [], prs: [] })
})

const pr = (number: number, ticketKey: string | null, over: Partial<PublishedPr> = {}): PublishedPr => ({ number, title: `PR ${number}`, url: `https://github.com/acme/repo/pull/${number}`, ticket: ticketKey, project: "p1", state: "needs", word: "Needs you", ...over })
const READ_AT = "2026-10-16T09:00:00.000Z"
const published = (prs: PublishedPr[]) => async () => ({ kind: "published" as const, published: { station: "prs-brian", readAt: READ_AT, prs } })

test("a pull request no session works stands under its ticket with PRs' state dot and word, one on a ticket the desk does not list stands with the other tickets, and one a lane works shows once, as that lane", async () => {
  const lane = peer("p-review", "THE-3", { station: { id: "prs", name: "Pull Requests" }, refs: [{ kind: "ticket", id: "THE-3" }, { kind: "pr", id: "#212" }, PROJECT_REF] })
  const prs = [pr(212, "THE-3"), pr(213, "THE-3", { state: "working", word: "Working" }), pr(214, "THE-9", { state: "settled", word: "Yours" })]
  const desk = deskModelOf(await readProjectDesk(io({ peers: async () => [lane], prs: published(prs) }), "p1", PERSON, "cached"), UNASKED, new Set())
  if (desk.kind !== "known" || desk.work.kind !== "byTicket") throw new Error("expected a read desk")
  const digest = desk.work.tickets.find((row) => row.key === "THE-3")!
  expect(digest.work.map((work) => work.id)).toEqual(["p-review"])
  expect(digest.prs).toEqual([{ number: 213, title: "PR 213", url: "https://github.com/acme/repo/pull/213", ticket: "THE-3", standing: { dot: "working", word: "Working" }, desk: { station: "prs-brian", desk: "213" } }])
  expect(desk.work.elsewhere.prs.map((row) => [row.number, row.ticket, row.standing.word])).toEqual([[214, "THE-9", "Yours"]])
  expect(desk.live).toBe(1)
  expect(desk.prsReadAt).toBe(READ_AT)
})

test("with nothing PRs published, the desk shows no pull request and no time PRs read them", async () => {
  const desk = deskModelOf(await readProjectDesk(io(), "p1", PERSON, "cached"), UNASKED, new Set())
  if (desk.kind !== "known" || desk.work.kind !== "byTicket") throw new Error("expected a read desk")
  expect(desk.prsReadAt).toBeNull()
  expect(desk.work.tickets.flatMap((row) => row.prs)).toEqual([])
})

test("an archived lane leaves its pull request bare on the desk; with Linear unread the bare pull requests stand with the sessions", async () => {
  const lane = peer("p-old", "THE-3", { archived: true, refs: [{ kind: "ticket", id: "THE-3" }, { kind: "pr", id: "#212" }, PROJECT_REF] })
  const desk = deskModelOf(await readProjectDesk(io({ tickets: async () => { throw new Error("Linear is unreachable") }, peers: async () => [lane], prs: published([pr(212, "THE-3")]) }), "p1", PERSON, "cached"), UNASKED, new Set())
  if (desk.kind !== "known" || desk.work.kind !== "unread") throw new Error("expected an unread desk")
  expect(desk.work.prs.map((row) => row.number)).toEqual([212])
})

test("an agent off the project is refused its closed tickets, and they are not read", async () => {
  const asked: string[] = []
  const reads = io({ tickets: async (_project, standing) => { asked.push(standing); return [] }, peers: async () => [peer("w-build", "THE-1")] })
  await expect(readClosedTickets(reads, "p1", { kind: "agent", sessionId: "w-stranger" }, "cached")).rejects.toThrow("not on it")
  expect(asked).toEqual([])
})

const at = (minute: number) => `2026-10-15T09:${String(minute).padStart(2, "0")}:00Z`
const run = (from: number, to: number): DeskMessage[] => Array.from({ length: to - from + 1 }, (_, index) => message(`m${from + index}`, at(from + index), "w-b", from + index))
const pagesBefore = (pages: Readonly<Record<string, ThreadPage>>) => {
  const asked: string[] = []
  return {
    asked,
    read: async (before: string): Promise<ThreadPage> => {
      asked.push(before)
      const page = pages[before]
      if (page === undefined) throw new Error(`no page before ${before}`)
      return page
    },
  }
}

test("a fresh newest page that skips past the thread held reads back page by page until it meets it, so no message held or missed drops out", async () => {
  const held = withOlder({ messages: run(3, 4), older: "c3" }, { messages: run(1, 2), older: null })
  const pages = pagesBefore({ c9: { messages: run(7, 8), older: "c7" }, c7: { messages: run(4, 6), older: "c4" } })
  const thread = await caughtUp(held, { messages: run(9, 10), older: "c9" }, pages.read, 5)
  expect(pages.asked).toEqual(["c9", "c7"])
  expect(threadOf(thread.messages).map((row) => row.id)).toEqual(run(1, 10).map((message) => message.id))
  expect(thread.older).toBeNull()
})

test("reading back stops at the bound: then the thread begins again from what it read, with the cursor where it stopped", async () => {
  const held = { messages: run(1, 2), older: "c1" }
  const pages = pagesBefore({ c9: { messages: run(7, 8), older: "c7" }, c7: { messages: run(5, 6), older: "c5" } })
  const thread = await caughtUp(held, { messages: run(9, 10), older: "c9" }, pages.read, 2)
  expect(pages.asked).toEqual(["c9", "c7"])
  expect(thread).toEqual({ messages: run(5, 10), older: "c5" })
})

test("reading back that reaches the oldest message without meeting the thread held keeps every message read, and nothing older is left", async () => {
  const held = { messages: [message("gone", at(0), "w-b", 1)], older: "c0" }
  const pages = pagesBefore({ c9: { messages: run(7, 8), older: null } })
  expect(await caughtUp(held, { messages: run(9, 10), older: "c9" }, pages.read, 5)).toEqual({ messages: run(7, 10), older: null })
})

test("a newest page that meets the thread held, or holds the whole thread, reads nothing more", async () => {
  const held = { messages: run(3, 4), older: "c3" }
  const pages = pagesBefore({})
  expect(await caughtUp(held, { messages: run(4, 5), older: "c4" }, pages.read, 5)).toEqual({ messages: run(3, 5), older: "c3" })
  expect(await caughtUp(held, { messages: run(1, 5), older: null }, pages.read, 5)).toEqual({ messages: run(1, 5), older: null })
  expect(await caughtUp(null, { messages: run(4, 5), older: "c4" }, pages.read, 5)).toEqual({ messages: run(4, 5), older: "c4" })
  expect(pages.asked).toEqual([])
})
