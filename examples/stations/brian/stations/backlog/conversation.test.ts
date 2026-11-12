import { expect, test } from "bun:test"
import { conversationGrants, heldSpecConversations } from "./conversation"
import { createSessionRetirement, RETIREMENT_IDLE_MS } from "./lib/session-retirement"

const NOW = Date.parse("2026-10-30T12:00:00.000Z")
const at = (ms: number) => new Date(NOW - ms).toISOString()
const spec = (id: string, ticket: string, change: { status?: string; alive?: boolean; lastActiveAt?: string; pendingRequests?: number } = {}) => ({
  id, callsign: `called-${id}`, alive: change.alive ?? false, refs: [{ kind: "spec-conversation", id: ticket }], conversation: { status: change.status ?? "exited", pendingRequests: change.pendingRequests ?? 0, asks: { waiting: 0, open: 1 } }, lastActiveAt: change.lastActiveAt ?? at(60_000),
})
const finished = (tickets: string[]) => (ticket: string) => tickets.includes(ticket)
const archivedOf = async (sessions: Parameters<typeof heldSpecConversations>[0], isFinished: (ticket: string) => boolean) => {
  const archived: string[] = []
  const tend = { sessions: { archive: async (id: string) => { archived.push(id) }, transcript: async () => ({ items: [] }) }, board: { read: async () => ({ boards: {} }), patch: async () => ({}) } }
  const runner = { run: async () => { throw new Error("A spec conversation has no clone to read.") } }
  const retirement = createSessionRetirement({ station: "backlog", now: () => NOW, warn: () => {}, roster: { entries: async () => [] }, commandsOf: () => runner, isLead: () => false })
  await retirement.pass(tend as never, sessions, { know: () => ({ isSettled: false, about: "", heads: [] }), also: heldSpecConversations(sessions, isFinished), signal: new AbortController().signal })
  return archived
}

test("a spec conversation whose program stopped is archived once its ticket is finished; one alive, or waiting on an answer, stays", async () => {
  const sessions = [spec("stopped", "THE-1"), spec("asking", "THE-2", { pendingRequests: 1 }), spec("idle", "THE-3", { alive: true, status: "idle" }), spec("running", "THE-4", { alive: true, status: "running" })]
  expect(await archivedOf(sessions, finished(["THE-1", "THE-2", "THE-3", "THE-4"]))).toEqual(["stopped"])
})

test("a stopped spec conversation nobody came back to within the idle limit is archived, finished or not; a new-ticket conversation too", async () => {
  const sessions = [
    spec("stale", "THE-1", { lastActiveAt: at(RETIREMENT_IDLE_MS) }),
    spec("fresh", "THE-2", { lastActiveAt: at(RETIREMENT_IDLE_MS - 1) }),
    spec("stale-new", "new:17", { lastActiveAt: at(RETIREMENT_IDLE_MS) }),
    spec("stale-running", "THE-3", { alive: true, status: "running", lastActiveAt: at(RETIREMENT_IDLE_MS) }),
  ]
  expect(await archivedOf(sessions, finished([]))).toEqual(["stale", "stale-new"])
})

test("only spec conversations are held: another session, and a new-ticket conversation still fresh, stay", async () => {
  const worker = { id: "worker", callsign: "called-worker", alive: false, refs: [{ kind: "ticket", id: "THE-1" }], lastActiveAt: at(RETIREMENT_IDLE_MS) }
  expect(await archivedOf([worker, spec("fresh-new", "new:18")], finished(["THE-1"]))).toEqual([])
})

test("a Backlog conversation holds the scheduled-send verbs on Workers", () => {
  const operations = conversationGrants("sess-spec", "backlog")[0]!.operations
  for (const verb of ["scheduleSend", "listScheduledSends", "editScheduledSend", "cancelScheduledSend", "markScheduledSent"]) expect(operations).toContain(`actions.workers.${verb}`)
})
