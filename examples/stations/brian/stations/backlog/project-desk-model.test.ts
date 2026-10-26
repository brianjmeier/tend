import { expect, test } from "bun:test"

import { peerStanding, readClosedTickets, readProjectDesk, readProjectThread, type DeskIo, type DeskMessage, type DeskPeer, type DeskTicket } from "./project-desk-model"

const DEADLINES = { id: "p1", name: "Deadlines" }
const PERSON = { kind: "user" } as const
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

test("a peer reads as Workers reads it: a running turn with a question pending needs you, one waiting for its machine's memory says so, and a terminal holds no conversation", () => {
  expect(peerStanding(peer("w-asking", "THE-1", { glance: { status: "running", pendingRequests: 1, asks: { waiting: 0, open: 0 } } }))).toEqual({ dot: "needs", word: "needs you" })
  expect(peerStanding(peer("w-held", "THE-1", { glance: { status: "idle", pendingRequests: 0, asks: { waiting: 0, open: 0 }, waitingForMemory: { since: "2026-10-16T00:00:00.000Z" } } }))).toEqual({ dot: "queued", word: "waiting for memory" })
  expect(peerStanding(peer("t-shell", "THE-1", { glance: null }))).toEqual({ dot: "idle", word: "terminal" })
})

test("a desk for a project Backlog does not know says so, and reads nothing else", async () => {
  let read = 0
  expect(await readProjectDesk(io({ tickets: async () => { read += 1; return [] } }), "p-gone", PERSON, "cached")).toEqual({ kind: "unknown", project: "p-gone" })
  expect(read).toBe(0)
})

test("the desk reads the newest page of the thread among the project's sessions, by the project's ref", async () => {
  const asked: unknown[] = []
  const read = await readProjectDesk(io({ thread: async (ref, before) => { asked.push([ref, before]); return { messages: [message("m1", "2026-10-15T09:00:00Z", "w-b", 3)], older: "c1" } } }), "p1", PERSON, "cached")
  expect(asked).toEqual([[{ kind: "project", id: "p1" }, null]])
  expect(read.kind === "known" ? read.thread.older : null).toBe("c1")
})

test("an agent reads the desk and its older pages only for a project it is on, and the thread is never read for one it is not", async () => {
  let threads = 0
  const reads = io({ peers: async () => [peer("w-build", "THE-1")], thread: async () => { threads += 1; return { messages: [], older: null } } })
  expect((await readProjectDesk(reads, "p1", { kind: "agent", sessionId: "w-build" }, "cached")).kind).toBe("known")
  await expect(readProjectDesk(reads, "p1", { kind: "agent", sessionId: "w-stranger" }, "cached")).rejects.toThrow("not on it")
  await expect(readProjectThread(reads, "p1", "c1", { kind: "agent", sessionId: "w-stranger" })).rejects.toThrow("not on it")
  expect(threads).toBe(1)
})

test("the project's lead reads its desk and older pages as the peer it is", async () => {
  const pages: unknown[] = []
  const lead = peer("lead-p1", null, { station: { id: "backlog", name: "Backlog" }, glance: { status: "idle", pendingRequests: 0, asks: { waiting: 0, open: 0 } }, displayName: "Lead · Deadlines", refs: [PROJECT_REF, { ...PROJECT_REF, kind: "project-lead" }] })
  const reads = io({ peers: async () => [peer("w-build", "THE-1"), lead], thread: async (_ref, before) => { pages.push(before); return { messages: [], older: null } } })
  expect(await readProjectDesk(reads, "p1", { kind: "agent", sessionId: "lead-p1" }, "cached")).toMatchObject({ kind: "known", peers: [{ id: "w-build" }, { id: "lead-p1" }] })
  expect(await readProjectThread(reads, "p1", "c1", { kind: "agent", sessionId: "lead-p1" })).toEqual({ messages: [], older: null })
  expect(pages).toEqual([null, "c1"])
})

test("the desk reads only the project's open tickets; its closed ones are read when asked for", async () => {
  const asked: string[] = []
  const tickets = { open: [ticket("THE-3", { sortOrder: 2 })], closed: [ticket("THE-4", { status: "done", state: "Done", sortOrder: -1 })] }
  const reads = io({ tickets: async (_project, standing) => { asked.push(standing); return tickets[standing] } })
  expect(await readProjectDesk(reads, "p1", PERSON, "cached")).toMatchObject({ kind: "known", tickets: { kind: "read", tickets: [{ id: "THE-3" }] } })
  expect(asked).toEqual(["open"])
  expect(await readClosedTickets(reads, "p1", PERSON, "cached")).toMatchObject({ kind: "read", tickets: [{ id: "THE-4" }] })
  expect(asked).toEqual(["open", "closed"])
})

test("an agent off the project is refused its closed tickets, and they are not read", async () => {
  const asked: string[] = []
  const reads = io({ tickets: async (_project, standing) => { asked.push(standing); return [] }, peers: async () => [peer("w-build", "THE-1")] })
  await expect(readClosedTickets(reads, "p1", { kind: "agent", sessionId: "w-stranger" }, "cached")).rejects.toThrow("not on it")
  expect(asked).toEqual([])
})
