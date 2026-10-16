import { expect, test } from "bun:test"

import { decodeTicketNote } from "./ticket-note"

const NOTE = { ticket: "the-1", from: "brave-heron", body: "The schema moved." }

test("a note an agent opens is from that agent, whatever session its input names", () => {
  expect(decodeTicketNote({ ...NOTE, session: "sess-someone-else" }, { kind: "agent", sessionId: "sess-sender" })?.sender).toEqual({ kind: "session", sessionId: "sess-sender" })
})

test("a note a station opens for an agent's call is from the session its input names", () => {
  expect(decodeTicketNote({ ...NOTE, session: "sess-sender" }, { kind: "station", stationId: "backlog" })?.sender).toEqual({ kind: "session", sessionId: "sess-sender" })
  expect(decodeTicketNote(NOTE, { kind: "station", stationId: "backlog" })?.sender).toEqual({ kind: "unknown" })
})
