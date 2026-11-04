import { expect, test } from "bun:test"
import type { MessageAuthor, SessionPeer, StationRequest } from "tend"

import type { RequestPass } from "./lib/request-pass"
import type { NoteHearings } from "./note-hearings"
import type { Ticket } from "./sources/contract"
import { createNoteTaker, TICKET_NOTE, type NoteWorld } from "./ticket-note"

const NOTE = { ticket: "the-1", from: "brave-heron", body: "The schema moved." }

const TICKET: Ticket = { id: "THE-1", title: "Emit events", body: "", text: "", url: null, project: null, parent: null, priority: "none", status: "backlog", state: "Backlog", cycle: null, estimate: null, labels: [], sortOrder: 0, blockedBy: [], assignee: null, updatedAt: "2026-10-16T00:00:00Z", comments: [], isGone: false, duplicateOf: null }

const NO_HEARINGS: NoteHearings = {
  of: async () => ({ sent: new Set(), heard: new Set() }),
  sent: async () => {}, heard: async () => {}, withdrawn: async () => {}, keep: async () => {},
}

const holder = (id: string, over: Partial<SessionPeer> = {}): SessionPeer => ({
  id, callsign: `called-${id}`, displayName: id, subtitle: null, refs: [{ kind: "ticket", id: "THE-1" }], station: { id: "workers", name: "Workers" }, archived: false,
  glance: { program: "pi", status: "running", revision: 1, epoch: 1, pendingRequests: 0, asks: { waiting: 0, open: 0 } },
  ...over,
})

const noteWorld = (over: Partial<NoteWorld> = {}) => {
  const comments: string[] = []
  const mailed: string[] = []
  const world: NoteWorld = {
    source: "Linear · THE",
    holders: async () => [],
    callsignOf: async (sessionId) => (sessionId === "sess-sender" ? "brave-heron" : null),
    projectOf: async () => null,
    read: async () => TICKET,
    comment: async (_ticket, text) => { comments.push(text); return "c1" },
    mail: async (to) => { mailed.push(to.id); return "sent" },
    hearing: async () => "absent",
    hearings: NO_HEARINGS,
    senderStands: async () => true,
    withdraw: async () => {},
    tell: async () => {},
    ...over,
  }
  return { world, comments, mailed }
}

const passWith = (from: MessageAuthor, input: unknown): { pass: RequestPass; outcome: () => unknown } => {
  let request: StationRequest = { id: "note-1", from, to: "backlog", kind: TICKET_NOTE, input, openedAt: "2026-10-16T00:00:00Z", outcome: { state: "pending" } }
  const pass = {
    tend: { requests: {
      list: async () => ({ requests: [request] }),
      settle: async (answer: { result?: unknown; refusal?: string }) => {
        request = { ...request, outcome: answer.refusal === undefined ? { state: "settled", result: answer.result, at: "now" } : { state: "refused", refusal: answer.refusal, at: "now" } }
      },
      forget: async () => {},
      open: async () => ({ id: "note-1" }),
    } },
    ctx: { id: "backlog", requests: [], asked: [] },
  } as unknown as RequestPass
  return { pass, outcome: () => request.outcome }
}

test("a raw note an agent opens is signed with that agent's own callsign, whatever its input names", async () => {
  const { world, comments } = noteWorld()
  const { pass, outcome } = passWith({ kind: "agent", sessionId: "sess-sender" }, { ...NOTE, from: "someone-else", session: "sess-someone-else" })
  await createNoteTaker().now(pass, "note-1", world)
  expect(outcome()).toMatchObject({ state: "settled", result: { outcome: "commented", ticket: "THE-1" } })
  expect(comments).toEqual([expect.stringContaining("— brave-heron, through Tend")])
  expect(comments.join("")).not.toContain("someone-else")
})

test("a raw note from an agent Backlog cannot name is refused, pointing at the press that names it", async () => {
  const { world, comments } = noteWorld()
  const { pass, outcome } = passWith({ kind: "agent", sessionId: "sess-stranger" }, NOTE)
  await createNoteTaker().now(pass, "note-1", world)
  expect(outcome()).toMatchObject({ state: "refused", refusal: "Backlog cannot name the session that opened this note; leave it with Backlog's ticketNote action, which names you." })
  expect(comments).toEqual([])
})

test("a note another station opens is signed with that station, never with the callsign its input names", async () => {
  const { world, comments } = noteWorld()
  const { pass } = passWith({ kind: "station", stationId: "asker" }, { ...NOTE, session: "sess-sender" })
  await createNoteTaker().now(pass, "note-1", world)
  expect(comments).toEqual([expect.stringContaining("— asker, through Tend")])
})

test("a note Backlog's own action opens is signed with the caller it verified", async () => {
  const { world, comments } = noteWorld()
  const { pass } = passWith({ kind: "station", stationId: "backlog" }, { ...NOTE, session: "sess-sender" })
  await createNoteTaker().now(pass, "note-1", world)
  expect(comments).toEqual([expect.stringContaining("— brave-heron, through Tend")])
})

test("a note mailed to a holder names its verified sender", async () => {
  const bodies: string[] = []
  const { world } = noteWorld({ holders: async () => [holder("w-builder")], mail: async (_to, body) => { bodies.push(body); return "sent" } })
  const { pass } = passWith({ kind: "agent", sessionId: "sess-sender" }, { ...NOTE, from: "someone-else" })
  await createNoteTaker().now(pass, "note-1", world)
  expect(bodies).toEqual([expect.stringContaining("brave-heron left a note on THE-1, which you hold")])
})

test("a running holder whose program cannot be steered is no holder the note can reach: alone, the note becomes the comment; beside another, it is sent to the other", async () => {
  const alone = noteWorld({ holders: async () => [holder("w-claude")], mail: async () => "unsteerable" })
  const lone = passWith({ kind: "agent", sessionId: "sess-sender" }, NOTE)
  await createNoteTaker().now(lone.pass, "note-1", alone.world)
  expect(lone.outcome()).toMatchObject({ state: "settled", result: { outcome: "commented", ticket: "THE-1" } })
  expect(alone.comments).toHaveLength(1)
  const sent: string[] = []
  const beside = noteWorld({ holders: async () => [holder("w-claude"), holder("w-pi")], mail: async (to) => { if (to.id === "w-claude") return "unsteerable"; sent.push(to.id); return "sent" } })
  const both = passWith({ kind: "agent", sessionId: "sess-sender" }, NOTE)
  expect(await createNoteTaker().now(both.pass, "note-1", beside.world)).toEqual({ kind: "sent", to: ["called-w-pi"], for: [], awaiting: [] })
  expect(sent).toEqual(["w-pi"])
  expect(beside.comments).toEqual([])
})
