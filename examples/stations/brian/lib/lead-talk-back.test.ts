import { MINUTE, testClock } from "tend/testing"
import { expect, test } from "bun:test"

import { createLeadTalkBack, standingLead } from "./lead-talk-back"
import type { RosterEntry } from "./roster-entry"
import type { WorkerSession, WorkerTend } from "./worker-tend"

const at = testClock({ startsAt: Date.parse("2026-09-21T15:28:00.000Z") }).at
const isoAt = (offset: number) => new Date(at(offset)).toISOString()
const CLOCK = isoAt(0)
const LEAD_REF = "desk-lead"

const worker = (over: Partial<RosterEntry> = {}): RosterEntry => ({
  slot: "iso",
  role: "frontline",
  origin: { kind: "user" },
  supervisor: null,
  root: "iso",
  goal: "Fix the thing.",
  sessionId: "sess-worker",
  workspace: { mode: "conversation" },
  ...over,
})

const rosterHolding = (initial: RosterEntry[]) => {
  let entries = initial
  return {
    read: () => entries,
    roster: {
      entries: async () => entries,
      mutate: async (change: (current: RosterEntry[]) => { entries: RosterEntry[]; result: unknown }) => {
        const next = change(entries)
        entries = next.entries
        return next.result
      },
      patch: async (slot: string, change: (entry: RosterEntry) => RosterEntry) => {
        entries = entries.map((entry) => (entry.slot === slot ? change(entry) : entry))
      },
    },
  }
}

const lead: WorkerSession = { id: "sess-lead", displayName: "Desk lead", alive: true, refs: [{ kind: LEAD_REF, id: "lead" }] } as WorkerSession
const resting: WorkerSession = { id: "sess-worker", displayName: "worker:iso · Fix the thing", alive: false }
const working: WorkerSession = { id: "sess-worker", displayName: "worker:iso · Fix the thing", alive: true }
const seen = (...sessions: WorkerSession[]) => new Map(sessions.map((session) => [session.id, session]))

type Row = { role: "agent" | "user"; text: string }
type Transcript = { revision: number; rows: Row[] }

const RELAYED_AT = 3
const AFTER_THE_TURN: Transcript = { revision: 5, rows: [{ role: "agent", text: "Opened draft PR #12" }] }
const relayedAt = (revision: number) => ({ id: "sess-worker", revision })

const tendShowing = (shown: () => Transcript, send: (input: { id: string; body: string; tags?: string[] }) => Promise<void>) => ({
  sessions: {
    transcript: async () => {
      const { revision, rows } = shown()
      return { revision, items: rows.map(({ role, text }) => ({ item: { role, parts: [{ kind: "text", text }] } })), status: "idle" }
    },
    send,
  },
}) as unknown as WorkerTend

const world = (entries: RosterEntry[], leadRef: string | null = LEAD_REF) => {
  const { roster, read } = rosterHolding(entries)
  const sent: { id: string; body: string; tags?: string[] }[] = []
  const talkBack = createLeadTalkBack({ roster: roster as never, now: () => CLOCK, leadRef })
  let shown = AFTER_THE_TURN
  const tend = tendShowing(() => shown, async (input) => { sent.push(input) })
  const pass = (...sessions: WorkerSession[]) => talkBack.pass(tend, { sessions }, seen(...sessions), read())
  return { talkBack, read, sent, pass, show: (transcript: Transcript) => { shown = transcript } }
}

test("the standing lead is the session wearing its ref", () => {
  expect(standingLead(LEAD_REF, [resting, lead])).toBe("sess-lead")
  expect(standingLead(LEAD_REF, [resting])).toBeNull()
})

test("a Worker the lead spoke to mails its last message to the lead once, when it rests", async () => {
  const w = world([worker()])
  await w.talkBack.note(relayedAt(RELAYED_AT))
  await w.pass(lead, working)
  expect(w.sent).toEqual([])
  await w.pass(lead, resting)
  await w.pass(lead, resting)
  expect(w.sent).toHaveLength(1)
  expect(w.sent[0]).toMatchObject({ id: "sess-lead", tags: ["lead-carry"] })
  expect(w.sent[0]!.body).toContain("Opened draft PR #12")
})

test("a Worker the lead spoke to that is archived before a pass sees it rest still mails the lead once", async () => {
  const w = world([worker()])
  await w.talkBack.note(relayedAt(RELAYED_AT))
  await w.pass(lead, working)
  const entries = w.read().map((entry) => ({ ...entry, archived: true }))
  const after = world(entries)
  await after.pass(lead)
  await after.pass(lead)
  expect(after.sent).toHaveLength(1)
  expect(after.sent[0]).toMatchObject({ id: "sess-lead", tags: ["lead-carry"] })
  expect(after.sent[0]!.body).toContain("Opened draft PR #12")
})

test("a Worker the lead never spoke to mails nothing when it rests", async () => {
  const w = world([worker()])
  await w.pass(lead, resting)
  expect(w.sent).toEqual([])
})

test("the relay is on the roster, so a talk-back made before a restart still comes back after it", async () => {
  const before = world([worker()])
  await before.talkBack.note({ id: "iso", revision: RELAYED_AT })
  const after = world(before.read())
  await after.pass(lead, resting)
  expect(after.sent).toHaveLength(1)
})

test("a station that stands no lead, or a lead not standing, carries nothing and keeps the relay", async () => {
  const none = world([worker({ leadRelay: { at: isoAt(-MINUTE), revision: RELAYED_AT } })], null)
  await none.pass(lead, resting)
  expect(none.sent).toEqual([])
  const absent = world([worker({ leadRelay: { at: isoAt(-MINUTE), revision: RELAYED_AT } })])
  await absent.pass(resting)
  expect(absent.sent).toEqual([])
  expect(absent.read()[0]!.leadCarriedAt).toBeUndefined()
})

test("a talk-back the lead could not take is reported and carried again on the next pass", async () => {
  const { roster, read } = rosterHolding([worker({ leadRelay: { at: isoAt(-MINUTE), revision: RELAYED_AT } })])
  const talkBack = createLeadTalkBack({ roster: roster as never, now: () => CLOCK, leadRef: LEAD_REF })
  let refusing = true
  const sent: string[] = []
  const tend = tendShowing(() => AFTER_THE_TURN, async (input) => {
    if (refusing) throw new Error("The lead is gone.")
    sent.push(input.id)
  })
  expect(await talkBack.pass(tend, { sessions: [lead, resting] }, seen(lead, resting), read())).toEqual([{ slot: "iso", message: "The lead is gone." }])
  expect(read()[0]!.leadCarriedAt).toBeUndefined()
  refusing = false
  await talkBack.pass(tend, { sessions: [lead, resting] }, seen(lead, resting), read())
  expect(sent).toEqual(["sess-lead"])
})

test("a pass between the relay and the Worker's turn carries nothing old, and the reply that turn writes is carried once", async () => {
  const w = world([worker()])
  w.show({ revision: RELAYED_AT, rows: [{ role: "agent", text: "An older reply" }] })
  await w.talkBack.note(relayedAt(RELAYED_AT))
  await w.pass(lead, resting)
  w.show({ revision: RELAYED_AT + 1, rows: [{ role: "agent", text: "An older reply" }, { role: "user", text: "[tend mail]\nfrom session called-lead\n\nrebase onto main" }] })
  await w.pass(lead, resting)
  expect(w.sent).toEqual([])
  w.show({ revision: RELAYED_AT + 4, rows: [{ role: "agent", text: "An older reply" }, { role: "user", text: "[tend mail]\nrebase onto main" }, { role: "agent", text: "Rebased onto main." }] })
  await w.pass(lead, resting)
  await w.pass(lead, resting)
  expect(w.sent).toHaveLength(1)
  expect(w.sent[0]!.body).toContain("Rebased onto main.")
  expect(w.sent[0]!.body).not.toContain("An older reply")
})

test("a Worker archived before it answered still tells the lead, without carrying its older reply", async () => {
  const w = world([worker({ archived: true })])
  w.show({ revision: RELAYED_AT, rows: [{ role: "agent", text: "An older reply" }] })
  await w.talkBack.note(relayedAt(RELAYED_AT))
  await w.pass(lead)
  expect(w.sent).toHaveLength(1)
  expect(w.sent[0]!.body).toContain("was archived after your relay, with no last message to read")
})
