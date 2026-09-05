import { describe, expect, test } from "bun:test"

import { backfillSessionClocks } from "./session-clocks"
import { emptyStateDocument, type SessionRecord, type StateDocument } from "../state/state-document"

const session = (id: string, extra: Partial<SessionRecord> = {}): SessionRecord => ({
  id,
  displayName: id,
  alive: true,
  machine: "local",
  terminal: "pi",
  terminalSessionId: null,
  token: `tok-${id}`,
  launch: { executable: "pi" },
  card: { context: null, agent: null },
  ...extra,
})

const documentOf = (sessions: SessionRecord[]): StateDocument => ({
  ...emptyStateDocument(),
  contexts: [
    { id: "workers", title: "Workers", updatedRevision: 0, draw: null, view: null, pendingVersion: null, conditions: [], sessions },
  ],
})

describe("the session clocks (ledger 18 a)", () => {
  test("a record from before the clocks is stamped with its first sighting; a stamped one is left alone", () => {
    const now = Date.parse("2026-09-03T12:00:00Z")
    const stamped = session("new", { createdAt: "2026-09-03T10:00:00Z", lastActiveAt: "2026-09-03T11:00:00Z" })
    const next = backfillSessionClocks(documentOf([session("old"), stamped]), now)!
    const [old, kept] = next.contexts[0]!.sessions
    expect(old).toMatchObject({ createdAt: "2026-09-03T12:00:00.000Z", lastActiveAt: "2026-09-03T12:00:00.000Z" })
    expect(kept).toBe(stamped)
    expect(backfillSessionClocks(next, now + 1000)).toBeUndefined()
  })

  test("a record with a creation but no activity takes its creation as its last move", () => {
    const next = backfillSessionClocks(documentOf([session("half", { createdAt: "2026-09-03T10:00:00Z" })]), 0)!
    expect(next.contexts[0]!.sessions[0]).toMatchObject({ createdAt: "2026-09-03T10:00:00Z", lastActiveAt: "2026-09-03T10:00:00Z" })
  })

  test("the archive is stamped too, so a restored record prints an age", () => {
    const document = { ...documentOf([]), archived: [{ contextId: "workers", session: session("shelved") }] }
    const next = backfillSessionClocks(document, Date.parse("2026-09-03T12:00:00Z"))!
    expect(next.archived[0]!.session).toMatchObject({ createdAt: "2026-09-03T12:00:00.000Z", lastActiveAt: "2026-09-03T12:00:00.000Z" })
  })
})
