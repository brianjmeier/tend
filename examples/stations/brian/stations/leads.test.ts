import { describe, expect, test } from "bun:test"
import { agentCaller } from "tend/testing"

import { createLeadTalkBack } from "../lib/lead-talk-back"
import type { Lead, LeadRelays, Subject } from "../lib/lead"
import type { RosterEntry } from "../lib/roster-entry"
import type { WorkerSession, WorkerTend } from "../lib/worker-tend"
import { prsLead, prSubject } from "./prs/lead"
import { workersLead, workerSubject } from "./workers/lead"

const NOW = "2026-10-15T12:00:00.000Z"
const LAST_WORDS = "Rebased onto main; the suite is green."

type Configured = { station: string; leadOf: (relays: LeadRelays) => Lead; subject: Subject; word: string }

const CONFIGURED: readonly Configured[] = [
  { station: "Workers", leadOf: (relays) => workersLead("workers", relays), subject: workerSubject({ sessionId: "sess-worker", slot: "iso", callsign: "amber-otter" }), word: "tell @amber-otter to rebase" },
  { station: "Pull Requests", leadOf: (relays) => prsLead("prs", relays), subject: prSubject({ number: 412, isAdr: false, callsigns: [] }), word: "tell 412 to rebase" },
]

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

const WORKER: RosterEntry = { slot: "iso", role: "background", origin: { kind: "user" }, supervisor: null, root: "iso", goal: "Rebase it.", sessionId: "sess-worker", workspace: { mode: "conversation" } }

const standing = (configured: Configured, entries: RosterEntry[]) => {
  const { roster, read } = rosterHolding(entries)
  const sent: { id: string; body: string; delivery: string; tags?: string[] }[] = []
  const probe = configured.leadOf({ note: async () => {} })
  const talkBack = createLeadTalkBack({ roster: roster as never, now: () => NOW, leadRef: probe.spec.ref })
  const lead = configured.leadOf(talkBack)
  const leadSession = { id: "sess-lead", displayName: probe.spec.name, alive: true, refs: probe.refs() } as WorkerSession
  const sessions = {
    transcript: async ({ id }: { id: string }) => ({
      revision: 2,
      items: [{ item: id === "sess-lead" ? { role: "user", parts: [{ kind: "text", text: configured.word }] } : { role: "agent", parts: [{ kind: "text", text: LAST_WORDS }] } }],
    }),
    send: async (input: { id: string; body: string; delivery: "queue"; tags?: string[] }) => {
      sent.push(input)
      return { delivery: "queue" as const }
    },
  }
  const worker = (alive: boolean): WorkerSession => ({ id: "sess-worker", displayName: "worker:iso · Rebase it", alive })
  const rest = () => talkBack.pass({ sessions } as unknown as WorkerTend, { sessions: [leadSession, worker(false)] }, new Map([[leadSession.id, leadSession], ["sess-worker", worker(false)]]), read())
  const ctx = (caller: Parameters<Lead["message"]>[1]["caller"]) => ({ caller, sessions: [leadSession, worker(true)], checked: null })
  const toLead = () => sent.filter((mail) => mail.id === "sess-lead")
  return { lead, sessions, sent, read, rest, ctx, toLead }
}

for (const configured of CONFIGURED) describe(`the ${configured.station} lead is the Lead module, configured`, () => {
  test("on Brian's word it mails a Worker as itself, unmarked, and is told how the Worker's program took the words", async () => {
    const s = standing(configured, [WORKER])
    expect(await s.lead.message({ sessions: s.sessions } as never, s.ctx(agentCaller("sess-lead")), configured.subject, "sess-worker", "rebase onto main")).toEqual({ delivery: "queue" })
    expect(s.sent).toEqual([{ id: "sess-worker", body: "rebase onto main", delivery: "queue" }])
  })

  test("a Worker it spoke to talks back to it exactly once when it rests, even across a restart", async () => {
    const before = standing(configured, [WORKER])
    await before.lead.message({ sessions: before.sessions } as never, before.ctx(agentCaller("sess-lead")), configured.subject, "sess-worker", "rebase onto main")
    const after = standing(configured, before.read())
    await after.rest()
    await after.rest()
    expect(after.toLead()).toHaveLength(1)
    expect(after.toLead()[0]).toMatchObject({ tags: ["lead-carry"] })
    expect(after.toLead()[0]!.body).toContain(LAST_WORDS)
  })

  test("a Worker only the person spoke to sends the lead no mail when it rests", async () => {
    const s = standing(configured, [WORKER])
    await s.lead.message({ sessions: s.sessions } as never, s.ctx({ kind: "user" }), configured.subject, "sess-worker", "rebase onto main")
    await s.rest()
    expect(s.toLead()).toEqual([])
  })
})
