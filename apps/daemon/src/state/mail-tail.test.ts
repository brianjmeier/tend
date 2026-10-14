import { expect, test } from "bun:test"

import type { SessionMessage } from "../../../../packages/tend/src/index"
import { emptyStateDocument, type MailboxRecord, type SessionRecord, type StateDocument } from "./state-document"
import { MAIL_SETTLED_KEPT, MAIL_SETTLED_KEPT_BYTES, settledMailKept, withSettledMailKept } from "./mail-tail"

const message = (revision: number, body = `message ${revision}`): SessionMessage => ({
  id: `msg-${revision}`,
  revision,
  from: { kind: "user" },
  body,
  createdAt: "2026-10-14T12:00:00.000Z",
  meta: { delivery: "queue" },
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
  expect(settledMailKept(standing)).toBe(standing)
})

test("spoken mail keeps only its newest tail and the bytes count what is kept", () => {
  const kept = settledMailKept(mailbox(40, 36))
  expect(kept.messages.map((entry) => entry.revision)).toEqual([
    ...Array.from({ length: MAIL_SETTLED_KEPT }, (_, index) => 36 - MAIL_SETTLED_KEPT + 1 + index),
    37, 38, 39, 40,
  ])
  expect(kept.revision).toBe(40)
  expect(kept.spoken).toBe(36)
  expect(kept.bytes).toBe(kept.messages.reduce((sum, entry) => sum + Buffer.byteLength(entry.body), 0))
})

test("large spoken messages are kept by bytes, never fewer than the newest one", () => {
  const large = (revision: number) => `${revision}`.padEnd(15 * 1024, "x")
  const kept = settledMailKept(mailbox(10, 10, large))
  const expected = Math.max(1, Math.floor(MAIL_SETTLED_KEPT_BYTES / (15 * 1024)))
  expect(kept.messages.map((entry) => entry.revision)).toEqual(
    Array.from({ length: expected }, (_, index) => 10 - expected + 1 + index),
  )
})

test("a mailbox already within its tail is returned as it stands", () => {
  const standing = mailbox(MAIL_SETTLED_KEPT, MAIL_SETTLED_KEPT)
  expect(settledMailKept(standing)).toBe(standing)
})

const session = (id: string, mail: MailboxRecord | undefined, run: "conversation" | "terminal" = "conversation"): SessionRecord => ({
  id,
  callsign: `call-${id}`,
  displayName: id,
  alive: false,
  machine: "local",
  terminal: "zellij",
  card: { station: id, agent: "pi" },
  ...(mail === undefined ? {} : { mail }),
  ...(run === "conversation" ? { run: { kind: "conversation" } } : {}),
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
  expect(kept!.stations[0]!.sessions[0]!.mail!.messages).toHaveLength(MAIL_SETTLED_KEPT)
  expect(kept!.stations[0]!.sessions[1]).toBe(document.stations[0]!.sessions[1])
  expect(kept!.stations[0]!.sessions[2]).toBe(document.stations[0]!.sessions[2])
  expect(kept!.stations[0]!.sessions[3]).toBe(document.stations[0]!.sessions[3])
  expect(kept!.archived[0]!.session.mail!.messages).toHaveLength(MAIL_SETTLED_KEPT)
  expect(withSettledMailKept(kept!)).toBeUndefined()
})
