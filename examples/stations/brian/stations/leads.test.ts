import { describe, expect, test } from "bun:test"
import { agentCaller } from "tend/testing"

import type { Lead, Subject } from "../lib/lead"
import { PR_FACTS, prsLead, prSubject } from "./prs/lead"
import { WORKER_FACTS, workersLead, workerSubject } from "./workers/lead"

const watchOf = (subject: string, facts: Readonly<Record<string, { means: string; values: readonly string[] }>>) => ({ root: "/no-watches", facts: { subject, facts, held: async (ids: readonly string[]) => ids, read: async () => new Map() }, now: () => "2026-10-15T12:00:00.000Z", newId: () => "watch-1" })

type Configured = { station: string; lead: Lead; subject: Subject; word: string }

const CONFIGURED: readonly Configured[] = [
  { station: "Workers", lead: workersLead("workers", watchOf("Worker", WORKER_FACTS)), subject: workerSubject({ sessionId: "sess-worker", slot: "iso", callsign: "amber-otter" }), word: "archive @amber-otter" },
  { station: "Pull Requests", lead: prsLead("prs", watchOf("pull request", PR_FACTS)), subject: prSubject({ number: 412, isAdr: false, callsigns: [] }), word: "push 412" },
]

const said = (text: string) => ({ item: { role: "user" as const, parts: [{ kind: "text" as const, text }] } })

for (const configured of CONFIGURED) describe(`the ${configured.station} lead is the Lead module, configured`, () => {
  const board = [{ id: "sess-lead", refs: configured.lead.refs() }, { id: "sess-worker" }]
  const tendHearing = (...words: string[]) => ({ sessions: { transcript: async () => ({ items: words.map(said) }) } }) as never
  const ctxOf = (caller: unknown) => ({ caller, sessions: board, checked: null }) as never
  const seen: unknown[] = []
  const press = configured.lead.press(async (_tend: unknown, _input: unknown, ctx: { caller: unknown }) => { seen.push(ctx.caller) }, () => [configured.subject])

  test("it has no message tool of its own: its skill sends Workers ordinary mail, which needs no word from Brian", () => {
    expect(configured.lead.spec.actions).not.toContain("messageWorker")
    expect(configured.lead.skill).toContain("`sessions.send`")
    expect(configured.lead.skill).toContain("it needs no word from Brian")
    expect(configured.lead.skill).toContain("`talk-back`")
  })

  test("it tells the lead how to find the other leads and mail them, and to wait for their talk-back", () => {
    expect(configured.lead.skill).toContain("## Talk to the other leads")
    expect(configured.lead.skill).toContain('`sessions.peers` `{kind: "station-leads", id: "lead"}`')
    expect(configured.lead.skill).toContain("which Worker has PR #3958?")
    expect(configured.lead.skill).toContain("When that lead next rests, Tend mails you its last message (tagged `talk-back`)")
    expect(configured.lead.skill).toContain("Tend carries that reply back to it, so never mail it an answer")
  })

  test("it waits by arming a watch on the facts its station publishes, never by polling, and holds the watch actions", () => {
    expect(configured.lead.skill).toContain("## Wait without polling")
    expect(configured.lead.skill).toContain("`actions." + configured.lead.spec.station + ".watch`")
    expect(configured.lead.skill).toContain("Never poll")
    expect(configured.lead.grants("sess-lead")[0]!.operations).toEqual(expect.arrayContaining(["watch", "unwatch"].map((action) => `actions.${configured.lead.spec.station}.${action}`)))
  })

  test("a press it makes acts with Brian's hand only on what he named", async () => {
    seen.length = 0
    await press(tendHearing(configured.word), {}, ctxOf(agentCaller("sess-lead")))
    expect(seen).toEqual([{ kind: "user" }])
    await expect(press(tendHearing("look at the board"), {}, ctxOf(agentCaller("sess-lead")))).rejects.toThrow("Brian has not named")
    expect(seen).toHaveLength(1)
  })
})
