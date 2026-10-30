import { expect, test } from "bun:test"
import { finishedSpecConversations, SPEC_CONVERSATION_IDLE_MS } from "./conversation"

const NOW = Date.parse("2026-10-30T12:00:00.000Z")
const at = (ms: number) => new Date(NOW - ms).toISOString()
const spec = (id: string, ticket: string, change: { status?: string; alive?: boolean; lastActiveAt?: string } = {}) => ({
  id, alive: change.alive ?? true, refs: [{ kind: "spec-conversation", id: ticket }], conversation: { status: change.status ?? "idle", asks: { waiting: 0, open: 1 } }, lastActiveAt: change.lastActiveAt ?? at(60_000),
})
const finished = (tickets: string[]) => (ticket: string) => tickets.includes(ticket)

test("a resting spec conversation is archived once its ticket is finished; one mid-turn waits for its turn to end", () => {
  const sessions = [spec("idle", "THE-1"), spec("waiting", "THE-2", { status: "waiting" }), spec("exited", "THE-3", { alive: false }), spec("running", "THE-4", { status: "running" }), spec("compacting", "THE-5", { status: "compacting" })]
  expect(finishedSpecConversations(sessions, finished(["THE-1", "THE-2", "THE-3", "THE-4", "THE-5"]), NOW)).toEqual(["idle", "waiting", "exited"])
})

test("a resting spec conversation nobody came back to within the idle limit is archived, finished or not; a new-ticket conversation too", () => {
  const sessions = [
    spec("stale", "THE-1", { lastActiveAt: at(SPEC_CONVERSATION_IDLE_MS) }),
    spec("fresh", "THE-2", { lastActiveAt: at(SPEC_CONVERSATION_IDLE_MS - 1) }),
    spec("stale-new", "new:17", { lastActiveAt: at(SPEC_CONVERSATION_IDLE_MS) }),
    spec("stale-running", "THE-3", { status: "running", lastActiveAt: at(SPEC_CONVERSATION_IDLE_MS) }),
  ]
  expect(finishedSpecConversations(sessions, finished([]), NOW)).toEqual(["stale", "stale-new"])
})

test("only spec conversations are archived: another session, and a new-ticket conversation still fresh, stay", () => {
  const worker = { id: "worker", alive: false, refs: [{ kind: "ticket", id: "THE-1" }], lastActiveAt: at(SPEC_CONVERSATION_IDLE_MS) }
  expect(finishedSpecConversations([worker, spec("fresh-new", "new:18")], finished(["THE-1"]), NOW)).toEqual([])
})
