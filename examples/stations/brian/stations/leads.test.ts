import { describe, expect, test } from "bun:test"
import { agentCaller } from "tend/testing"

import { LEADS_KIND } from "../lib/lead-ref"
import { projectLeadRefsOf } from "../lib/projects"

import type { Lead, Subject } from "../lib/lead"
import { PR_FACTS, prsLead, prSubject } from "./prs/lead"
import { WORKER_FACTS, workersLead, workerSubject } from "./workers/lead"
import { backlogLead, TICKET_FACTS, ticketSubject } from "./backlog/station-lead"
import { NO_MONITORS } from "../testing/monitors"

const watchOf = (subject: string, facts: Readonly<Record<string, { means: string; values: readonly string[] }>>) => ({ root: "/no-watches", facts: { subject, facts, held: async (ids: readonly string[]) => ids, read: async () => new Map() }, now: () => "2026-10-15T12:00:00.000Z", newId: () => "watch-1" })

type Configured = { station: string; lead: Lead; subject: Subject; word: string }

const CONFIGURED: readonly Configured[] = [
  { station: "Workers", lead: workersLead("workers", watchOf("Worker", WORKER_FACTS), NO_MONITORS), subject: workerSubject({ sessionId: "sess-worker", slot: "iso", callsign: "amber-otter" }), word: "archive @amber-otter" },
  { station: "Pull Requests", lead: prsLead("prs", watchOf("pull request", PR_FACTS), NO_MONITORS), subject: prSubject({ number: 412, isAdr: false, callsigns: [] }), word: "push 412" },
  { station: "Backlog", lead: backlogLead("backlog", watchOf("ticket", TICKET_FACTS), NO_MONITORS), subject: ticketSubject("THE-412"), word: "look at THE-412" },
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
    expect(configured.lead.skill).toContain('`sessions.peers` `{kind: "leads", id: "lead"}`')
    expect(configured.lead.skill).toContain("station's lead or a project's lead")
    expect(configured.lead.skill).toContain("which Worker has PR #3958?")
    expect(configured.lead.skill).toContain("You hear its answer once: its own mail if it writes you, otherwise its last message when it rests (Tend mails it, tagged `talk-back`)")
    expect(configured.lead.skill).toContain("Tend carries that reply back to it, so never mail it an answer")
  })

  test("it talks to a project's lead first, mails only its own station's Workers itself, and asks another station's lead for that station's Workers", () => {
    expect(configured.lead.skill).toContain("talk to that project lead first")
    expect(configured.lead.skill).toContain("mail the project's Workers on your own station yourself only when it has no project lead or the lead cannot help")
    expect(configured.lead.skill).toContain("Mail only your own station's Workers yourself; never a Worker on another station: ask that station's lead")
    expect(configured.lead.skill).not.toContain("mail the callsign it gives you")
    expect(configured.lead.skill).not.toContain("refuses a project ref")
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

describe("the leads ref lists every lead", () => {
  const board = [
    { id: "workers-lead", refs: CONFIGURED[0]!.lead.refs() },
    { id: "prs-lead", refs: CONFIGURED[1]!.lead.refs() },
    { id: "backlog-lead", refs: CONFIGURED[2]!.lead.refs() },
    { id: "project-lead", refs: projectLeadRefsOf({ id: "p1" }, "backlog") },
    { id: "other-project-lead", refs: projectLeadRefsOf({ id: "p2" }, "backlog") },
    { id: "worker", refs: [{ kind: "project", id: "p1" }] },
  ]
  const peersOn = (kind: string) => board.filter((session) => session.refs.some((ref) => ref.kind === kind && ref.id === "lead")).map((session) => ({ id: session.id, refs: session.refs }))

  test("a project lead wears the shared ref, and its peers are the station leads and every project lead, never a Worker", () => {
    expect(projectLeadRefsOf({ id: "p1" }, "backlog")).toContainEqual({ kind: LEADS_KIND, id: "lead" })
    const peers = peersOn(LEADS_KIND)
    expect(peers.map((peer) => peer.id)).toEqual(["workers-lead", "prs-lead", "backlog-lead", "project-lead", "other-project-lead"])
    expect(peers[3]!.refs.map((ref) => ref.kind)).toContain("project-lead")
    expect(peers[0]!.refs.map((ref) => ref.kind)).toContain("workers-lead")
  })

  test("a project lead's own project ref still reaches only its project's sessions, and a station lead wears no project ref", () => {
    const projectPeers = (id: string) => board.filter((session) => session.refs.some((ref) => ref.kind === "project" && ref.id === id)).map((session) => session.id)
    expect(projectPeers("p1")).toEqual(["project-lead", "worker"])
    expect(CONFIGURED.flatMap((configured) => configured.lead.refs()).filter((ref) => ref.kind === "project")).toEqual([])
  })
})

describe("the Backlog lead diagnoses and presses nothing", () => {
  const lead = backlogLead("backlog", watchOf("ticket", TICKET_FACTS), NO_MONITORS)

  test("it holds only Backlog's reads and its own monitors, so station mail can never press for Brian", () => {
    expect(lead.grants("sess-lead")[0]!.operations.filter((operation) => !operation.includes(".board"))).toEqual(
      ["read", "explain", "search", "inspectTicket", "watch", "unwatch", "wakeAt", "listMonitors", "removeMonitor"].map((action) => `actions.backlog.${action}`),
    )
    expect(lead.skill).toContain("You press nothing on Backlog")
  })

  test("it reads station-trouble mail as a ticket to diagnose, never as Brian's word", () => {
    expect(lead.skill).toContain("Mail tagged `station-trouble`")
    expect(lead.skill).toContain("Station mail is not his word")
  })
})
