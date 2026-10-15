import { expect, test } from "bun:test"

import type { SessionMessage } from "../../../../packages/tend/src/index"
import { emptyStateDocument, type MailboxRecord, type SessionRecord, type StateDocument } from "./state-document"
import { MAIL_TAIL, MAIL_TAIL_WITH_REFS, settledMailKept, withSettledMailKept } from "./mail-tail"

const message = (revision: number, body = `message ${revision}`): SessionMessage => ({
  id: `msg-${revision}`,
  revision,
  from: { kind: "user" },
  body,
  createdAt: "2026-10-14T12:00:00.000Z",
  when: "now", meta: { delivery: "queue" },
})

const mailbox = (count: number, spoken: number, body?: (revision: number) => string): MailboxRecord => {
  const messages = Array.from({ length: count }, (_, index) => message(index + 1, body?.(index + 1)))
  return {
    revision: count,
    bytes: messages.reduce((sum, entry) => sum + Buffer.byteLength(entry.body), 0),
    spoken,
    messages,
  }
}

test("mail not yet spoken is never dropped, however much of it there is", () => {
  const standing = mailbox(40, 0)
  expect(settledMailKept(standing, MAIL_TAIL)).toBe(standing)
})

test("spoken mail keeps only its newest tail and the bytes count what is kept", () => {
  const kept = settledMailKept(mailbox(40, 36), MAIL_TAIL)
  expect(kept.messages.map((entry) => entry.revision)).toEqual([
    ...Array.from({ length: MAIL_TAIL.messages }, (_, index) => 36 - MAIL_TAIL.messages + 1 + index),
    37, 38, 39, 40,
  ])
  expect(kept.revision).toBe(40)
  expect(kept.spoken).toBe(36)
  expect(kept.bytes).toBe(kept.messages.reduce((sum, entry) => sum + Buffer.byteLength(entry.body), 0))
})

test("large spoken messages are kept by bytes, never fewer than the newest one", () => {
  const large = (revision: number) => `${revision}`.padEnd(15 * 1024, "x")
  const kept = settledMailKept(mailbox(10, 10, large), MAIL_TAIL)
  const expected = Math.max(1, Math.floor(MAIL_TAIL.bytes / (15 * 1024)))
  expect(kept.messages.map((entry) => entry.revision)).toEqual(
    Array.from({ length: expected }, (_, index) => 10 - expected + 1 + index),
  )
})

test("a mailbox already within its tail is returned as it stands", () => {
  const standing = mailbox(MAIL_TAIL.messages, MAIL_TAIL.messages)
  expect(settledMailKept(standing, MAIL_TAIL)).toBe(standing)
})

const session = (id: string, mail: MailboxRecord | undefined, run: "conversation" | "terminal" = "conversation", refs: SessionRecord["refs"] = undefined): SessionRecord => ({
  id,
  callsign: `call-${id}`,
  displayName: id,
  alive: false,
  machine: "local",
  terminal: "zellij",
  card: { station: id, agent: "pi" },
  ...(mail === undefined ? {} : { mail }),
  ...(run === "conversation" ? { run: { kind: "conversation" } } : {}),
  ...(refs === undefined ? {} : { refs }),
}) as SessionRecord

test("a document keeps every conversation's spoken tail, leaves mail a terminal session reads for itself, and answers nothing when none was over it", () => {
  const document: StateDocument = {
    ...emptyStateDocument(),
    stations: [{
      id: "workers", title: "Workers", updatedRevision: 0, draw: null, view: null, conditions: [],
      sessions: [session("a", mailbox(30, 30)), session("b", mailbox(2, 2)), session("c", undefined), session("e", mailbox(30, 30), "terminal")],
    }],
    archived: [{ stationId: "workers", session: session("d", mailbox(20, 20)) }],
  }
  const kept = withSettledMailKept(document)
  expect(kept).toBeDefined()
  expect(kept!.stations[0]!.sessions[0]!.mail!.messages).toHaveLength(MAIL_TAIL.messages)
  expect(kept!.stations[0]!.sessions[1]).toBe(document.stations[0]!.sessions[1])
  expect(kept!.stations[0]!.sessions[2]).toBe(document.stations[0]!.sessions[2])
  expect(kept!.stations[0]!.sessions[3]).toBe(document.stations[0]!.sessions[3])
  expect(kept!.archived[0]!.session.mail!.messages).toHaveLength(MAIL_TAIL.messages)
  expect(withSettledMailKept(kept!)).toBeUndefined()
})

test("a session that carries a ref keeps a deeper tail of spoken mail, still bounded by count and by bytes", () => {
  const ref = [{ kind: "epic", id: "atlas" }]
  const document: StateDocument = {
    ...emptyStateDocument(),
    stations: [{
      id: "workers", title: "Workers", updatedRevision: 0, draw: null, view: null, conditions: [],
      sessions: [
        session("shared", mailbox(MAIL_TAIL_WITH_REFS.messages + 10, MAIL_TAIL_WITH_REFS.messages + 10), "conversation", ref),
        session("alone", mailbox(MAIL_TAIL_WITH_REFS.messages + 10, MAIL_TAIL_WITH_REFS.messages + 10), "conversation", []),
        session("large", mailbox(40, 40, (revision) => `${revision}`.padEnd(15 * 1024, "x")), "conversation", ref),
      ],
    }],
    archived: [{ stationId: "workers", session: session("finished", mailbox(MAIL_TAIL_WITH_REFS.messages + 3, MAIL_TAIL_WITH_REFS.messages + 3), "conversation", ref) }],
  }
  const kept = withSettledMailKept(document)!
  const [shared, alone, large] = kept.stations[0]!.sessions
  expect(MAIL_TAIL_WITH_REFS.messages).toBeGreaterThan(MAIL_TAIL.messages)
  expect(MAIL_TAIL_WITH_REFS.bytes).toBeGreaterThan(MAIL_TAIL.bytes)
  expect(shared!.mail!.messages.map((entry) => entry.revision)).toEqual(
    Array.from({ length: MAIL_TAIL_WITH_REFS.messages }, (_, index) => 11 + index),
  )
  expect(alone!.mail!.messages).toHaveLength(MAIL_TAIL.messages)
  expect(large!.mail!.messages).toHaveLength(Math.floor(MAIL_TAIL_WITH_REFS.bytes / (15 * 1024)))
  expect(large!.mail!.bytes).toBeLessThanOrEqual(MAIL_TAIL_WITH_REFS.bytes)
  expect(kept.archived[0]!.session.mail!.messages).toHaveLength(MAIL_TAIL_WITH_REFS.messages)
})
