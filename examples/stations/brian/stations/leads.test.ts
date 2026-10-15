import { describe, expect, test } from "bun:test"
import { agentCaller } from "tend/testing"

import type { Lead, Subject } from "../lib/lead"
import { prsLead, prSubject } from "./prs/lead"
import { workersLead, workerSubject } from "./workers/lead"

type Configured = { station: string; lead: Lead; subject: Subject; word: string }

const CONFIGURED: readonly Configured[] = [
  { station: "Workers", lead: workersLead("workers"), subject: workerSubject({ sessionId: "sess-worker", slot: "iso", callsign: "amber-otter" }), word: "archive @amber-otter" },
  { station: "Pull Requests", lead: prsLead("prs"), subject: prSubject({ number: 412, isAdr: false, callsigns: [] }), word: "push 412" },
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

  test("a press it makes acts with Brian's hand only on what he named", async () => {
    seen.length = 0
    await press(tendHearing(configured.word), {}, ctxOf(agentCaller("sess-lead")))
    expect(seen).toEqual([{ kind: "user" }])
    await expect(press(tendHearing("look at the board"), {}, ctxOf(agentCaller("sess-lead")))).rejects.toThrow("Brian has not named")
    expect(seen).toHaveLength(1)
  })
})
