
import { describe, expect, test } from "bun:test"
import { FOLLOW_UP_QUEUE } from "./follow-up-queue"
import { DUE_DATES } from "./due-dates"

import { read } from "./actions"
import type { StationIo } from "./lanes"
import type { LedgerRecord } from "./lib/ledger"
import { EMPTY_MEMORY, type Mode, type Report, type Session, type SwitchName } from "./memory"
import { countOf, flatten, nodesOf, pageOf } from "./page"
import { PLATES } from "./view-presentation"
import { itemsOf } from "./published"
import type { Plate } from "./view"
import { DEFAULT_FILTER, TicketNotFound, type Patch, type Ticket } from "./sources/contract"
import { LANDING_JUDGMENT } from "./lib/landing-judgment"
import { specBodyOf, specCommentOf, stampOf } from "./rules"
import { LANE_DRAFT, makeStore, NOT_FOUND_READS } from "./store"
import { stacksOf } from "./stacks"
import { buildsOf } from "./builds"
import { owedSpecsOf } from "./owed-specs"
import { filedAsTicketsOf } from "./filed-as"
import { hoverVerbsOf } from "./verbs"
import { descriptionOf, FOLLOW_UP_BATCH_LABEL } from "./follow-up-queue"

const PROJECTS = [{ id: "p-notifications", name: "Notifications" }]

const ME = "me"
const MINUTE_MS = 60_000
const HOUR_MS = 60 * MINUTE_MS
const NOW = Date.parse("2026-09-15T10:00:00Z")

type Given = Partial<Ticket> & { id: string }
type Happened =
  | { kind: "started"; ticket: string; session: string; goal: string; branch: string }
  | { kind: "delegated"; ticket: string; handle: string; goal: string; refs: { kind: string; id: string; url?: string }[]; batch: { project: string } | null }
  | { kind: "spoken"; session: string; words: string; from: "station" | "user" | "agent" }
  | { kind: "stopped"; session: string }
  | { kind: "retired"; session: string }
  | { kind: "rested"; session: string }
  | { kind: "commented"; ticket: string; body: string }
  | { kind: "updated"; ticket: string; patch: Patch }

const ticket = (given: Given & { hoursAgo?: number }): Ticket => {
  const { hoursAgo = 1, ...rest } = given
  const title = rest.title ?? `Ticket ${rest.id}`
  const body = rest.body ?? ""
  return {
    title, body, text: `${title}\n\n${body}`, url: `https://linear.app/the/issue/${rest.id}`, project: null, parent: null, priority: "none", status: "backlog", state: "Backlog", cycle: null, estimate: 1, labels: [], blockedBy: [], sortOrder: 0, assignee: ME,
    updatedAt: new Date(NOW - hoursAgo * HOUR_MS).toISOString(), isGone: false, duplicateOf: null,
    ...rest,
  }
}

const standing = async (tickets: (Given & { hoursAgo?: number })[], switches: Partial<Record<SwitchName, Mode>> = {}) => {
  let now = NOW
  const commented = (candidate: Ticket, bodies: readonly string[]): Ticket => {
    const held = candidate.comments ?? []
    const comments = [...held, ...bodies.map((body, index) => ({ id: `c-${candidate.id}-${held.length + index + 1}`, body, at: new Date(now).toISOString() }))]
    return { ...candidate, comments, text: [candidate.title, candidate.body, ...comments.map((comment) => comment.body)].join("\n\n"), updatedAt: new Date(now).toISOString() }
  }
  const posted = new Map<string, string[]>()
  const withPosted = (candidate: Ticket): Ticket => {
    const bodies = (posted.get(candidate.id) ?? []).filter((body) => !(candidate.comments ?? []).some((comment) => comment.body === body))
    return bodies.length === 0 ? candidate : commented(candidate, bodies)
  }
  let listed = tickets.map(ticket)
  const happened: Happened[] = []
  const roster = new Map<string, Session>()
  const mailbox = new Map<string, { id: string; report: Report }[]>()
  let reportNumber = 0
  let sessions = 0
  let builders = 0
  let file: string | null = null
  let reads = 0
  let daemonRefusal: string | null = null
  let loseCommentReceipt = false
  let refuseCommentBeforeWrite = false
  let loseStatusReceipt = false
  let refuseStatusBeforeWrite = false
  const unarchived = new Map<string, string>()
  const ledger: LedgerRecord[] = []
  const leadMails: { body: string; requestId: string }[] = []
  let listing: (() => Promise<void>) | null = null
  const merged = new Set<number>()
  const workerOfHandle = new Map<string, string>()
  const io: StationIo = {
    settings: { me: ME, capacity: 10, statePath: "backlog.json", branch: "brian", team: "THE", workspaceRepo: "monorepo", productChannel: "product", dueDates: DUE_DATES, followUpQueue: FOLLOW_UP_QUEUE },
    station: "backlog",
    now: () => now,
    file: { read: async () => file, write: async (_path, text) => { file = text }, exists: async () => true },
    roster: async () => [...roster.values()],
    rosterRead: async () => ({ sessions: [...roster.values()], unarchived }),
    filter: () => DEFAULT_FILTER,
    asks: () => [],
    sessionAsks: () => new Map(),
    conversations: () => new Map(),
    stacks: stacksOf({}, async () => {}, () => now), builds: buildsOf([], async () => {}, () => now), owedSpecs: owedSpecsOf([], async () => {}, () => now), filedAs: filedAsTicketsOf([], async () => {}),
    configuration: () => null, ledger: { append: async (record) => { ledger.push(record) } },
    lead: { mail: async (body, requestId) => { if (!leadMails.some((held) => held.requestId === requestId)) leadMails.push({ body, requestId }) } },
    warn: () => {},
    conditions: { isMet: async (waitsOn) => waitsOn.kind === "pr-merged" && merged.has(waitsOn.pr) },
    tickets: {
      name: "Linear · THE",
      list: async () => {
        reads += 1
        const meanwhile = listing
        listing = null
        if (meanwhile !== null) await meanwhile()
        return listed.filter((candidate) => candidate.status !== "done")
      },
      read: async (id) => { const found = listed.find((candidate) => candidate.id === id); if (found === undefined) throw new TicketNotFound(`${id} is not on Linear.`); return found },
      search: async (words) => listed.filter((candidate) => candidate.text.includes(words)),
      projectTickets: async () => [], dueDates: async () => [],
      facets: async () => ({ members: [], projects: [], cycles: [] }),
      index: async () => ({ prefixes: [], projects: [], tickets: [] }),
      create: async (draft) => { const id = `THE-${100 + listed.length}`; listed = [...listed, ticket({ id, ...draft, parent: draft.parent ?? null, priority: draft.priority ?? "none" })]; return id },
      comment: async (id, body) => {
        if (refuseCommentBeforeWrite) {
          refuseCommentBeforeWrite = false
          throw new Error("Linear did not post the comment")
        }
        happened.push({ kind: "commented", ticket: id, body })
        posted.set(id, [...(posted.get(id) ?? []), body])
        listed = listed.map(withPosted)
        const sourceComment = listed.find((candidate) => candidate.id === id)?.comments?.filter((comment) => comment.body === body).at(-1)
        if (sourceComment === undefined) throw new Error(`Could not read posted comment on ${id}`)
        if (loseCommentReceipt) {
          loseCommentReceipt = false
          throw new Error("Linear posted the comment but its response was lost")
        }
        return sourceComment.id
      },
      update: async (id, patch) => {
        if (refuseStatusBeforeWrite) {
          refuseStatusBeforeWrite = false
          throw new Error("Linear did not move the ticket")
        }
        listed = listed.map((candidate) => (candidate.id === id ? { ...candidate, ...patch, project: patch.project === undefined ? candidate.project : patch.project === null ? null : { id: `project-${patch.project}`, name: patch.project } } : candidate))
        happened.push({ kind: "updated", ticket: id, patch })
        if (loseStatusReceipt) {
          loseStatusReceipt = false
          throw new Error("Linear moved the ticket but its response was lost")
        }
      },
    },
    workers: {
      findOrCreate: async (remembered, input) => {
        if (remembered !== null && roster.has(remembered.id)) return { session: remembered, isNew: false }
        if (daemonRefusal !== null) throw new Error(daemonRefusal)
        sessions += 1
        const session: Session = { id: `sess-${sessions}`, running: true, heldBy: null, checkout: "", startedAt: now, lastActiveAt: now }
        roster.set(session.id, session)
        happened.push({ kind: "started", ticket: input.goal.match(/ticket (\S+):/)?.[1] ?? "?", session: session.id, goal: input.goal, branch: input.branch })
        return { session, isNew: true }
      },
      send: async (session, words) => {
        happened.push({ kind: "spoken", session: session.id, words, from: "station" })
        const live = roster.get(session.id)
        if (live !== undefined) roster.set(session.id, { ...live, running: true, lastActiveAt: now })
      },
      relay: async (session, said) => {
        happened.push({ kind: "spoken", session: session.id, words: said.text, from: said.by })
        const live = roster.get(session.id)
        if (live !== undefined) roster.set(session.id, { ...live, running: true, lastActiveAt: now })
      },
      stop: async (session) => { roster.delete(session.id); happened.push({ kind: "stopped", session: session.id }) },
      retire: async (session) => { roster.delete(session.id); happened.push({ kind: "retired", session: session.id }) },
    },
    rest: async (session) => {
      const live = roster.get(session.id)
      if (live !== undefined) roster.set(session.id, { ...live, running: false })
      happened.push({ kind: "rested", session: session.id })
    },
    builders: {
      workerOf: (handle) => workerOfHandle.get(handle) ?? handle,
      delegate: async ({ ticket: id, goal, refs, batch }) => {
        builders += 1
        const handle = `start-${id.toLowerCase()}-${builders}`
        const session: Session = { id: handle, handle, running: true, heldBy: null, checkout: "", startedAt: now, lastActiveAt: now }
        roster.set(handle, session)
        happened.push({ kind: "delegated", ticket: id, handle, goal, refs, batch })
        return session
      },
    },
    reports: {
      take: async (session) => mailbox.get(session.id)?.shift()?.report ?? null,
      peek: async (session) => mailbox.get(session.id)?.[0] ?? null,
      ack: async (id) => {
        const session = [...mailbox].find(([, queued]) => queued.some((entry) => entry.id === id))?.[0]
        if (session === undefined) throw new Error(`No report ${id} stands.`)
        mailbox.set(session, mailbox.get(session)!.filter((entry) => entry.id !== id))
      },
    },
  }
  const store = makeStore(io)
  for (const [name, mode] of Object.entries(switches)) await store.actions.setSwitch(name as SwitchName, mode)
  await store.refresh()
  return {
    store, happened, io,
    ledger,
    reads: () => reads,
    waitsForMemory: (session: string, waiting: boolean) => {
      const live = roster.get(session)
      if (live === undefined) throw new Error(`No worker ${session} on the roster.`)
      const { waitingForMemory: _waiting, ...rest } = live
      roster.set(session, waiting ? { ...rest, running: false, waitingForMemory: true } : { ...rest, running: true, lastActiveAt: now })
    },
    row: (id: string) => {
      const row = store.rows().find((candidate) => candidate.id === id)
      if (row === undefined) throw new Error(`${id} is not on the page.`)
      return row
    },
    page: (): Record<Plate, string[]> => {
      const drawn = pageOf(store.rows())
      return Object.fromEntries(PLATES.map((plate) => [plate, flatten(nodesOf(drawn[plate])).map((row) => row.id)])) as Record<Plate, string[]>
    },
    report: (session: string, report: Report) => {
      const from = roster.get(session)?.handle ?? session
      const binding = [...store.read().memories.values()].flatMap((memory) => Object.values(memory.bindings)).find((entry) => entry?.sessionId === session || entry?.sessionId === from)
      const filed = report.assignmentId !== undefined || binding === undefined ? report : { ...report, assignmentId: binding.assignmentId }
      mailbox.set(session, [...(mailbox.get(session) ?? []), { id: `r-${++reportNumber}`, report: filed }])
      const live = roster.get(session)
      if (live !== undefined) roster.set(session, { ...live, running: false })
    },
    workersLaunch: (handle: string) => {
      const live = roster.get(handle)
      if (live === undefined) throw new Error(`No request ${handle} stands.`)
      roster.delete(handle)
      const id = `builder-${handle}`
      roster.set(id, { ...live, id })
      return id
    },
    workersDismiss: (session: string) => { roster.delete(session) },
    limitHits: (session: string) => {
      const live = roster.get(session)
      if (live === undefined) throw new Error(`No session ${session} stands.`)
      roster.set(session, { ...live, running: false, limited: true, turnEnd: { kind: "interrupted", by: "tend" } })
    },
    limitResets: (session: string) => {
      const live = roster.get(session)
      if (live === undefined) throw new Error(`No session ${session} stands.`)
      const { limited: _, turnEnd: _end, ...rest } = live
      roster.set(session, { ...rest, running: true, lastActiveAt: now })
    },
    turnEnds: (session: string) => {
      const live = roster.get(session)
      if (live === undefined) throw new Error(`No session ${session} stands.`)
      roster.set(session, { ...live, running: false, turnEnd: { kind: "ended" } })
    },
    wakes: (session: string) => {
      const live = roster.get(session)
      if (live === undefined) throw new Error(`No session ${session} stands.`)
      const { turnEnd: _, ...rest } = live
      roster.set(session, { ...rest, running: true, lastActiveAt: now })
    },
    workersEnd: (session: string) => {
      const live = roster.get(session)
      if (live === undefined) throw new Error(`No session ${session} stands.`)
      roster.set(session, { ...live, running: false })
    },
    subWorkerHolds: (session: string, child: string | null) => {
      const live = roster.get(session)
      if (live === undefined) throw new Error(`No session ${session} stands.`)
      roster.set(session, child === null ? { ...live, heldBy: null } : { ...live, running: true, heldBy: child })
    },
    linearNow: (next: (Given & { hoursAgo?: number })[]) => { listed = next.map(ticket).map(withPosted) },
    linearComment: (id: string, words: string) => { listed = listed.map((candidate) => (candidate.id === id ? commented(candidate, [words]) : candidate)) },
    wait: (minutes: number) => { now += minutes * MINUTE_MS },
    merge: (pr: number) => { merged.add(pr) },
    batch: (worker: string, handles: readonly string[]) => { for (const handle of handles) workerOfHandle.set(handle, worker) },
    daemonRefusesStarts: (reason: string | null) => { daemonRefusal = reason },
    loseNextCommentReceipt: () => { loseCommentReceipt = true },
    refuseNextCommentBeforeWrite: () => { refuseCommentBeforeWrite = true },
    loseNextStatusReceipt: () => { loseStatusReceipt = true },
    refuseNextStatusBeforeWrite: () => { refuseStatusBeforeWrite = true },
    tick: async (minutes = 2) => { now += minutes * MINUTE_MS; await store.tick() },
    leadMails: () => [...leadMails],
    onNextList: (meanwhile: () => Promise<void>) => { listing = meanwhile },
    troubles: (): string => [...store.read().memories.values()].flatMap((memory) => memory.troubles.map((trouble) => trouble.why)).join("\n"),
    persisted: () => file,
    cannotArchive: async (id: string, why: string | null) => {
      if (why === null) unarchived.delete(id)
      else unarchived.set(id, why)
      await store.tick()
    },
    onDisk: (text: string) => { file = text },
  }
}

type Tend = Awaited<ReturnType<typeof standing>>
const started = (tend: Tend) => tend.happened.filter((event): event is Extract<Happened, { kind: "started" }> => event.kind === "started")
const delegated = (tend: Tend) => tend.happened.filter((event): event is Extract<Happened, { kind: "delegated" }> => event.kind === "delegated")
const spoken = (tend: Tend) => tend.happened.filter((event): event is Extract<Happened, { kind: "spoken" }> => event.kind === "spoken")
const commented = (tend: Tend) => tend.happened.filter((event) => event.kind === "commented").map((event) => ({ ...event, body: specBodyOf(event.body) }))
const rested = (tend: Tend) => tend.happened.filter((event) => event.kind === "rested").map((event) => (event as { session: string }).session)
const updated = (tend: Tend) => tend.happened.filter((event): event is Extract<Happened, { kind: "updated" }> => event.kind === "updated")

const SPEC: Report = { kind: "spec", body: "the spec", land: true, why: "the ticket names the file and the approach" }
const DONE = (pr = "#12"): Report => ({ kind: "done", summary: "PR open", pr, why: "one file, tests green" })

const specced = async (tend: Tend, id: string) => {
  await tend.store.actions.setSwitch("speccing", "on")
  await tend.tick()
  const session = started(tend).find((event) => event.ticket === id)!.session
  tend.report(session, SPEC)
  await tend.tick()
  await tend.store.actions.setSwitch("speccing", "off")
  return session
}

describe("what a row says", () => {
  test("a ticket stands on the plate its status names; unspecced it waits for Spec, specced in Now and yours it waits for Start", async () => {
    const tend = await standing([
      { id: "THE-1", project: PROJECTS[0]! },
      { id: "THE-2", status: "inProgress" },
      { id: "THE-3", status: "inProgress", blockedBy: ["THE-2"] },
      { id: "THE-4", status: "inProgress", assignee: "someone-else" },
      { id: "THE-5", status: "prioritized" },
      { id: "THE-6", status: "triage" },
    ])
    expect(tend.row("THE-1")).toMatchObject({ plate: "later", press: "spec", headline: "No spec", project: { id: "p-notifications", name: "Notifications" }, isSpecced: false })
    expect(tend.row("THE-5")).toMatchObject({ plate: "next", press: "spec", headline: "No spec" })
    expect(tend.row("THE-6")).toMatchObject({ plate: "later" })
    for (const id of ["THE-2", "THE-3", "THE-4"]) await specced(tend, id)
    expect(tend.row("THE-2")).toMatchObject({ plate: "now", press: "start", headline: "Specced · the ticket names the file and the approach", isSpecced: true })
    expect(tend.row("THE-3")).toMatchObject({ plate: "now", press: null, headline: "Blocked by THE-2", headlineTone: "warn", whyNot: { start: ["blocked"] } })
    expect(tend.row("THE-4")).toMatchObject({ plate: "now", press: null, whyNot: { start: ["not yours"] } })
  })

  test("an explanation reads the same checks and debt as the tick without changing a ticket or starting work", async () => {
    const tend = await standing([{ id: "THE-1", status: "inProgress", blockedBy: ["THE-2"] }], { speccing: "on", starting: "on" })
    const before = tend.persisted()
    const explained = tend.store.explain("THE-1")
    expect(explained.spec).toMatchObject({ outstanding: [{ id: "spec:THE-1" }] })
    expect(explained.start).toMatchObject({ decision: { kind: "refused", reason: "blocked" } })
    expect(explained.start.checks.find((check) => check.name === "isUnblocked")).toMatchObject({ passed: false, reason: "blocked" })
    expect(tend.persisted()).toBe(before)
    expect(tend.happened).toEqual([])
    expect(delegated(tend)).toEqual([])
  })

  test("Not now is a mute: the ticket stays in Linear and leaves the status plates until unmuted", async () => {
    const tend = await standing([{ id: "THE-1" }])
    await tend.store.actions.notNow("THE-1")
    expect(tend.row("THE-1")).toMatchObject({ plate: "notNow", press: "unmute", headline: "Not now" })
    await tend.store.actions.unmute("THE-1")
    expect(tend.row("THE-1")).toMatchObject({ plate: "later", press: "spec" })
    expect(tend.happened).toEqual([])
  })

  test("a row carries the source's status, priority and parent, and the ticket's age since it last changed", async () => {
    const tend = await standing([{ id: "THE-1", status: "inReview", priority: "high", parent: "THE-0", hoursAgo: 30 }])
    expect(tend.row("THE-1")).toMatchObject({ status: "inReview", priority: "high", parent: "THE-0", headline: "In review", press: null })
    expect(tend.row("THE-1").ageHours).toBeCloseTo(30, 1)
  })

  test("a small ticket — estimated 1 or not at all — asks Workers to queue it to a batch on its project, briefed as one commit of the batch; a follow-up started by hand and a larger ticket get their own builder", async () => {
    const askFor = async (given: Given) => {
      const tend = await standing([{ ...given, status: "inProgress" }], { starting: "on" })
      await specced(tend, given.id)
      await tend.tick()
      return delegated(tend)[0]!
    }
    const followUp = await askFor({ id: "THE-1", title: "[Follow-up from THE-0] Trim the label", estimate: 2 })
    const unestimated = await askFor({ id: "THE-2", parent: "THE-9", estimate: null })
    const one = await askFor({ id: "THE-3", estimate: 1 })
    const larger = await askFor({ id: "THE-4", estimate: 2 })
    const labelled = await askFor({ id: "THE-5", estimate: 2, labels: ["Follow-up"] })
    expect([followUp, unestimated, one, larger, labelled].map((ask) => ask.batch)).toEqual([null, { project: "no project" }, { project: "no project" }, null, null])
    expect(unestimated.goal).toContain('Every report on this ticket names it: `ticket: "THE-2"`')
    expect(larger.goal).toContain("brian/the-4")
  })

  test("a collecting ticket started by the queue, unspecced and in Backlog, goes to a batch Worker briefed with one commit per follow-up in its description", async () => {
    const body = descriptionOf([
      { id: "THE-101", title: "[Follow-up from THE-1] Trim", ask: "Trim it.", doneWhen: "It is trimmed.", at: NOW, fromBatch: false },
      { id: "THE-102", title: "[Follow-up from THE-1] Rename", ask: "Rename it.", doneWhen: null, at: NOW, fromBatch: false },
    ])
    const tend = await standing([{ id: "THE-9001", title: "Follow-ups batch 1", body, labels: [FOLLOW_UP_BATCH_LABEL], estimate: null }])
    await tend.store.actions.start("THE-9001")
    await tend.tick()
    const ask = delegated(tend)[0]!
    expect(ask.batch).toEqual({ project: "no project" })
    expect(ask.goal).toContain("one commit per follow-up, its ticket in the commit's subject, in this order: THE-101, THE-102")
    expect(ask.goal).toContain("about 1,200 lines")
    expect(ask.goal).toContain("Skip a follow-up that turns out to need a product decision")
  })

  test("a ticket whose builder landed its build reads Built with the pull request and the builder's reason, In review or not, while the ticket stands as it was; changed, an In review ticket reads In review, the builder still on the crew", async () => {
    const tend = await standing([{ id: "THE-1", status: "inProgress" }], { starting: "on" })
    await specced(tend, "THE-1")
    await tend.tick()
    const builder = tend.workersLaunch(delegated(tend)[0]!.handle)
    tend.report(builder, DONE())
    await tend.tick()
    expect(tend.row("THE-1")).toMatchObject({ headline: "Built · #12 · one file, tests green", state: "resting", headlineTone: "ok", press: null })
    tend.linearNow([{ id: "THE-1", status: "inReview" }])
    await tend.tick(5)
    expect(tend.row("THE-1")).toMatchObject({ headline: "Built · #12 · one file, tests green", press: null, state: "resting", refs: [{ kind: "pr", id: "#12" }] })
    tend.linearComment("THE-1", "looks good")
    await tend.tick(5)
    expect(tend.row("THE-1")).toMatchObject({ headline: "In review", press: null, state: "resting", refs: [{ kind: "pr", id: "#12" }] })
    expect(tend.row("THE-1").sessions.start).toMatchObject({ id: builder })
  })

  test("a spec writer whose program waits for memory reads so, and speccing once memory frees", async () => {
    const tend = await standing([{ id: "THE-1", status: "inProgress" }])
    await tend.store.actions.spec("THE-1")
    await tend.tick()
    expect(tend.row("THE-1")).toMatchObject({ headline: "Speccing", state: "working" })
    tend.waitsForMemory("sess-1", true)
    await tend.tick()
    expect(tend.row("THE-1")).toMatchObject({ headline: "Waiting for memory", state: "working", press: "stop" })
    tend.waitsForMemory("sess-1", false)
    await tend.tick()
    expect(tend.row("THE-1")).toMatchObject({ headline: "Speccing", state: "working" })
  })

  test("a row's life: needs where a press waits on Brian or a worker gave up, working while a lane is on it, broken for a start the daemon refused, resting otherwise", async () => {
    const tend = await standing([
      { id: "THE-1", status: "inProgress" },
      { id: "THE-2", status: "inProgress" },
      { id: "THE-3", status: "inProgress" },
      { id: "THE-4", status: "prioritized" },
    ])
    await tend.store.actions.spec("THE-1")
    expect(tend.row("THE-1")).toMatchObject({ headline: "Pending spec", state: "working" })
    await tend.tick()
    expect(tend.row("THE-1")).toMatchObject({ headline: "Speccing", state: "working" })
    tend.report("sess-1", { kind: "spec", body: "the spec", land: false, why: "it splits the ticket in two" })
    await tend.tick()
    expect(tend.row("THE-1")).toMatchObject({ headline: "Spec ready · held: it splits the ticket in two", press: "post", state: "needs" })
    await tend.store.actions.spec("THE-2")
    await tend.tick()
    for (let failures = 1; failures <= 4; failures += 1) {
      tend.report("sess-2", { kind: "failed", reason: "no access" })
      await tend.tick()
    }
    expect(tend.row("THE-2")).toMatchObject({ headline: "Failed 4 times · no access", state: "needs" })
    await tend.store.actions.start("THE-3")
    tend.linearNow([{ id: "THE-1", status: "inProgress" }, { id: "THE-2", status: "inProgress" }, { id: "THE-3", status: "inProgress", blockedBy: ["THE-2"] }, { id: "THE-4", status: "prioritized" }])
    await tend.tick()
    expect(tend.row("THE-3").actionError).toContain("blocked")
    expect(tend.row("THE-3")).toMatchObject({ state: "broken" })
    expect(tend.row("THE-4")).toMatchObject({ headline: "No spec", state: "resting" })
    await tend.store.actions.notNow("THE-4")
    expect(tend.row("THE-4")).toMatchObject({ headline: "Not now", state: "resting" })
  })
})

describe("a spec worker that could not leave", () => {
  test("its ticket shows why with Retry, even once the ticket left the source, and stops once it left", async () => {
    const tend = await standing([{ id: "THE-1" }, { id: "THE-2" }])
    await specced(tend, "THE-1")
    tend.linearNow([{ id: "THE-2" }])
    for (let reads = 0; reads < NOT_FOUND_READS; reads += 1) await tend.tick(5)
    expect(tend.store.rows().map((row) => row.id)).toEqual(["THE-2"])
    await tend.cannotArchive("THE-1", "the clone was busy")
    expect(tend.row("THE-1")).toMatchObject({ press: "retry", state: "broken", headlineTone: "bad", headline: "Couldn't archive its spec worker · the clone was busy" })
    await tend.cannotArchive("THE-2", "the session would not stop")
    expect(tend.row("THE-2")).toMatchObject({ press: "retry", headline: "Couldn't archive its spec worker · the session would not stop" })
    await tend.cannotArchive("THE-1", null)
    await tend.cannotArchive("THE-2", null)
    expect(tend.store.rows().map((row) => row.id)).toEqual(["THE-2"])
    expect(tend.row("THE-2").press).not.toBe("retry")
  })
})

describe("speccing", () => {
  test("under off, nothing starts by itself; a press starts the spec worker on the ticket", async () => {
    const tend = await standing([{ id: "THE-1", title: "Accept net-new Deadline notifications" }])
    await tend.tick()
    expect(started(tend)).toEqual([])
    await tend.store.actions.spec("THE-1")
    expect(tend.row("THE-1")).toMatchObject({ press: "stop", headline: "Pending spec", pending: "spec" })
    await tend.tick()
    expect(started(tend)).toMatchObject([{ ticket: "THE-1", session: "sess-1", branch: "brian/the-1" }])
    expect(started(tend)[0]!.goal).toContain("Spec ticket THE-1: Accept net-new Deadline notifications.")
    expect(started(tend)[0]!.goal).toContain(LANDING_JUDGMENT)
    expect(tend.row("THE-1")).toMatchObject({ plate: "later", press: "stop", headline: "Speccing" })
  })

  test("with speccing on, the worker starts on its own; a spec it holds waits as a draft, the row saying why, and Post puts it on the ticket, specced", async () => {
    const tend = await standing([{ id: "THE-1" }], { speccing: "on" })
    await tend.tick()
    expect(started(tend)).toMatchObject([{ ticket: "THE-1", session: "sess-1" }])
    tend.report("sess-1", { kind: "spec", body: "What: …\nWhere: …", land: false, why: "it splits the ticket in two" })
    await tend.tick()
    expect(commented(tend)).toEqual([])
    expect(tend.row("THE-1")).toMatchObject({ press: "post", headline: "Spec ready · held: it splits the ticket in two", headlineTone: "warn", isSpecced: false, landing: { land: false, why: "it splits the ticket in two" } })
    expect(tend.ledger).toMatchObject([{ station: "backlog", lane: "spec", subject: { id: "THE-1", title: "Ticket THE-1" }, land: false, why: "it splits the ticket in two", session: "sess-1" }])
    await tend.store.actions.post("THE-1")
    expect(commented(tend)).toEqual([{ kind: "commented", ticket: "THE-1", body: "What: …\nWhere: …" }])
    expect(tend.row("THE-1")).toMatchObject({ headline: "Specced", isSpecced: true })
    await tend.tick()
    expect(started(tend)).toHaveLength(1)
  })

  test("a spec the worker lands is on the ticket as a comment, and the ticket is not changed since spec for it: the stamp is the text the comment makes, and a read older than the act says nothing", async () => {
    const tend = await standing([{ id: "THE-1" }], { speccing: "on" })
    await tend.tick()
    tend.report("sess-1", { kind: "spec", body: "What: …\nWhere: …", land: true, why: "the ticket is one file" })
    await tend.tick()
    expect(commented(tend)).toEqual([{ kind: "commented", ticket: "THE-1", body: "What: …\nWhere: …" }])
    expect(tend.row("THE-1")).toMatchObject({ headline: "Specced · the ticket is one file", isSpecced: true, changedSinceSpec: false })
    await tend.tick(5)
    expect(tend.row("THE-1")).toMatchObject({ isSpecced: true, changedSinceSpec: false })
    tend.linearComment("THE-1", "one more thing")
    await tend.tick(5)
    expect(tend.row("THE-1")).toMatchObject({ headline: "Changed since spec", changedSinceSpec: true })
  })

  describe("a spec already on the ticket", () => {
    const specOnTicket = async () => {
      const tend = await standing([{ id: "THE-1", status: "inProgress" }])
      tend.linearComment("THE-1", specCommentOf("the spec", "report:THE-1:7", "0123456789ab"))
      await tend.tick(5)
      return tend
    }

    test("a ticket whose last Tend comment carries the spec marker is specced with empty memory", async () => {
      const tend = await specOnTicket()
      await tend.store.actions.setSwitch("speccing", "on")
      await tend.tick()
      expect(started(tend)).toEqual([])
      expect(tend.row("THE-1")).toMatchObject({ isSpecced: true, changedSinceSpec: false, press: "start" })
    })

    test("the same ticket with a newer comment and no memory shows Spec stands", async () => {
      const tend = await specOnTicket()
      tend.linearComment("THE-1", "what about weekends?")
      await tend.tick(5)
      expect(tend.row("THE-1")).toMatchObject({ isSpecced: true, changedSinceSpec: true, headline: "Changed since spec" })
      await tend.store.actions.keep("THE-1")
      await tend.tick(5)
      expect(tend.row("THE-1")).toMatchObject({ isSpecced: true, changedSinceSpec: false })
      expect(started(tend)).toEqual([])
    })

    test("a ticket that builds once specced asks Workers for a new builder after one fails, Starting off, while the intent stands", async () => {
      const tend = await specOnTicket()
      await tend.io.builds.add("THE-1", "filing")
      await tend.tick()
      const [first] = delegated(tend).map((event) => tend.workersLaunch(event.handle))
      expect(first).toBeDefined()
      tend.report(first!, { kind: "failed", reason: "no access" })
      await tend.tick()
      await tend.tick()
      expect(delegated(tend)).toHaveLength(2)
    })

    test("a build intent on a ticket Linear no longer has drops once three reads in a row find nothing", async () => {
      const tend = await specOnTicket()
      await tend.io.builds.add("THE-9", "filing")
      for (let reads = 0; reads < 2; reads += 1) {
        await tend.tick(5)
        await tend.store.pruneIntents()
      }
      expect(tend.io.builds.has("THE-9")).toBe(true)
      await tend.tick(5)
      await tend.store.pruneIntents()
      expect(tend.io.builds.has("THE-9")).toBe(false)
    })

    test("a builder that fails after a worded Start leaves it specced: Start is not refused for no spec, and no spec worker starts", async () => {
      const tend = await specOnTicket()
      await tend.store.actions.setSwitch("speccing", "on")
      await tend.store.actions.start("THE-1", { text: "start with the API", by: "user" })
      await tend.tick()
      const [builder] = delegated(tend).map((event) => tend.workersLaunch(event.handle))
      tend.report(builder!, { kind: "failed", reason: "no access" })
      await tend.tick()
      expect(tend.row("THE-1")).toMatchObject({ isSpecced: true })
      expect(tend.row("THE-1").whyNot.start).not.toContain("no spec")
      expect(started(tend)).toEqual([])
    })

    test("a failed builder is no builder on the ticket: the row stops reading Building and Start is not refused for a builder on it", async () => {
      const tend = await specOnTicket()
      await tend.store.actions.start("THE-1", { text: "start with the API", by: "user" })
      await tend.tick()
      const [builder] = delegated(tend).map((event) => tend.workersLaunch(event.handle))
      expect(tend.row("THE-1").headline).toBe("Building")
      tend.report(builder!, { kind: "failed", reason: "no access" })
      tend.workersEnd(builder!)
      await tend.tick()
      expect(tend.row("THE-1").headline).not.toBe("Building")
      expect(tend.row("THE-1").whyNot.start).not.toContain("a builder is on it")
    })
  })

  describe("a spec landed before its own comment counted", () => {
    const reloaded = async (rewrite: (memory: { handled: { spec: string }; landing: { stamp: string } }, before: string) => void) => {
      const tend = await standing([{ id: "THE-1" }], { speccing: "on" })
      await tend.tick()
      const before = stampOf(tend.store.subjectOf("THE-1")!)
      tend.report("sess-1", SPEC)
      await tend.tick()
      const saved = JSON.parse(tend.persisted()!) as { memories: Record<string, { handled: { spec: string }; landing: { stamp: string } }> }
      rewrite(saved.memories["THE-1"]!, before)
      tend.onDisk(JSON.stringify(saved))
      const again = makeStore(tend.io)
      await again.load()
      tend.wait(5)
      await again.refresh()
      const row = () => again.rows().find((candidate) => candidate.id === "THE-1")
      return { tend, again, row }
    }
    const asEarlierBuild = (memory: { handled: { spec: string }; landing: { stamp: string } }, before: string) => { memory.handled.spec = before; memory.landing.stamp = before }
    const asThisBuild = () => {}

    test("its own comment is no change since spec", async () => {
      const { row } = await reloaded(asEarlierBuild)
      expect(row()).toMatchObject({ isSpecced: true, changedSinceSpec: false, headline: "Specced" })
    })

    test("a person's comment after its own is", async () => {
      const { tend, again, row } = await reloaded(asEarlierBuild)
      tend.linearComment("THE-1", "one more thing")
      tend.wait(5)
      await again.refresh()
      expect(row()).toMatchObject({ isSpecced: true, changedSinceSpec: true, headline: "Changed since spec" })
    })

    test("a spec this build landed stands at the text its comment makes: unchanged until a person comments", async () => {
      const { tend, again, row } = await reloaded(asThisBuild)
      expect(row()).toMatchObject({ isSpecced: true, changedSinceSpec: false, headline: "Specced · the ticket names the file and the approach" })
      tend.linearComment("THE-1", "one more thing")
      tend.wait(5)
      await again.refresh()
      expect(row()).toMatchObject({ isSpecced: true, changedSinceSpec: true, headline: "Changed since spec" })
    })
  })

  test("held writes stack on a ticket: a second waits beside the first, a spec the worker lands still lands, and each is posted or discarded by its own id", async () => {
    const tend = await standing([{ id: "THE-1" }], { speccing: "on" })
    await tend.tick()
    const first = await tend.store.actions.propose("THE-1", { kind: "comment", id: "THE-1", text: "Is the API in scope?", why: "it asks the reporter a scope question", by: "spec" })
    expect(tend.row("THE-1")).toMatchObject({ headline: "Proposes a comment · held: it asks the reporter a scope question", press: "post" })
    const second = await tend.store.actions.propose("THE-1", { kind: "update", id: "THE-1", patch: { priority: "high" }, why: "it raises the priority" })
    expect(tend.row("THE-1")).toMatchObject({ headline: "Proposes a comment · held: it asks the reporter a scope question · 1 more waiting", press: "post" })
    expect(tend.row("THE-1").stacked.map((each) => each.stackId)).toEqual([first.stackId, second.stackId])
    tend.report("sess-1", SPEC)
    await tend.tick()
    expect(commented(tend)).toEqual([{ kind: "commented", ticket: "THE-1", body: "the spec" }])
    expect(tend.row("THE-1")).toMatchObject({ isSpecced: true, press: "post" })
    await tend.store.actions.post("THE-1", second.stackId)
    expect(tend.row("THE-1").stacked.map((each) => each.stackId)).toEqual([first.stackId])
    await tend.store.actions.discard("THE-1", first.stackId)
    expect(tend.row("THE-1")).toMatchObject({ stacked: [], draft: null })
    expect(commented(tend)).toHaveLength(1)
  })

  test("a spec the worker lands goes straight onto the ticket, and the row says why until the ticket changes", async () => {
    const tend = await standing([{ id: "THE-1" }], { speccing: "on" })
    await tend.tick()
    tend.report("sess-1", SPEC)
    await tend.tick()
    expect(commented(tend)).toEqual([{ kind: "commented", ticket: "THE-1", body: "the spec" }])
    expect(tend.row("THE-1")).toMatchObject({ headline: "Specced · the ticket names the file and the approach", isSpecced: true, landing: { land: true } })
    expect(tend.ledger).toMatchObject([{ lane: "spec", land: true, why: "the ticket names the file and the approach" }])
    tend.wait(1)
    tend.linearComment("THE-1", "what about the API?")
    await tend.tick(5)
    expect(tend.row("THE-1")).toMatchObject({ headline: "Changed since spec" })
  })

  test("specced is durable: a new comment says changed since spec and never un-specs; a Spec press does, and wakes the spec worker with the words", async () => {
    const tend = await standing([{ id: "THE-1" }])
    await specced(tend, "THE-1")
    tend.wait(1)
    tend.linearComment("THE-1", "what about the API?")
    await tend.tick(5)
    expect(tend.row("THE-1")).toMatchObject({ headline: "Changed since spec", isSpecced: true, changedSinceSpec: true })
    await tend.store.actions.setSwitch("speccing", "on")
    await tend.tick()
    expect(started(tend)).toHaveLength(1)
    expect(spoken(tend)).toEqual([])
    await tend.store.actions.spec("THE-1", { text: "cover the API too", by: "user" })
    expect(tend.row("THE-1")).toMatchObject({ isSpecced: false })
    expect(spoken(tend).filter((event) => event.from === "user")).toEqual([{ kind: "spoken", session: "sess-1", words: "cover the API too", from: "user" }])
    expect(spoken(tend).filter((event) => event.from === "station")).toEqual([])
    await tend.tick()
    expect(started(tend)).toHaveLength(1)
    expect(tend.row("THE-1")).toMatchObject({ headline: "Speccing", isSpecced: false })
  })

  test("a word-bearing Spec relay binds a new generation before the old worker reports again", async () => {
    const tend = await standing([{ id: "THE-1" }])
    await specced(tend, "THE-1")
    const before = tend.store.read().engine.assignments.find((assignment) => assignment.route === "backlog:spec:THE-1")!
    await tend.store.actions.spec("THE-1", { text: "Please add the API", by: "user" })
    const { engine } = tend.store.read()
    expect(engine.generations[before.route]).toBe(1)
    const next = engine.assignments.find((assignment) => assignment.route === before.route && assignment.generation === 1)
    expect(next?.id).toBeDefined()
    expect(next!.id).not.toBe(before.id)
    expect(spoken(tend).find((event) => event.from === "station")).toBeUndefined()
    expect(spoken(tend).find((event) => event.from === "user")?.words).toBe("Please add the API")
    tend.report("sess-1", { ...SPEC, body: "An old duplicate", assignmentId: before.id })
    await tend.tick()
    expect(commented(tend)).toHaveLength(1)
    expect(tend.store.explain("THE-1").spec).toMatchObject({ assigned: [{ id: "spec:THE-1" }], satisfied: [] })
  })

  test("late reports from a reused spec session cannot credit its next assignment, before or after restart", async () => {
    const tend = await standing([{ id: "THE-1" }])
    await specced(tend, "THE-1")
    const first = tend.store.read().engine.assignments.find((assignment) => assignment.route === "backlog:spec:THE-1")!
    await tend.store.actions.spec("THE-1", { text: "Add the API", by: "user" })
    const second = tend.store.read().engine.assignments.find((assignment) => assignment.generation === 1)!
    const again = makeStore(tend.io)
    await again.load()
    await again.refresh()
    tend.report("sess-1", { ...SPEC, body: "Late old spec", assignmentId: first.id })
    await again.tick()
    expect(commented(tend)).toHaveLength(1)
    expect(again.read().engine.assignments.find((assignment) => assignment.id === second.id)?.status).toBe("assigned")
    tend.report("sess-1", { ...SPEC, body: "New scope", assignmentId: second.id })
    await again.tick()
    expect(commented(tend)).toHaveLength(2)
    const after = makeStore(tend.io)
    await after.load()
    await after.refresh()
    tend.report("sess-1", { ...SPEC, body: "Late old spec", assignmentId: first.id })
    tend.report("sess-1", { ...SPEC, body: "Duplicate new spec", assignmentId: second.id })
    await after.tick()
    await after.tick()
    expect(commented(tend)).toHaveLength(2)
    expect(after.read().engine.receipts.filter((receipt) => receipt.route === "backlog:spec:THE-1")).toHaveLength(2)
  })

  test("a spec worker that quits is woken up to three times at the same text; the fourth quit gives the ticket back to Brian, and his press re-arms one try", async () => {
    const tend = await standing([{ id: "THE-1" }], { speccing: "on" })
    await tend.tick()
    for (let wakes = 1; wakes <= 3; wakes += 1) {
      tend.report("sess-1", { kind: "failed", reason: "no access" })
      await tend.tick()
      expect(tend.row("THE-1")).toMatchObject({ press: "stop", headline: "Speccing" })
      expect(spoken(tend)).toHaveLength(wakes)
    }
    tend.report("sess-1", { kind: "failed", reason: "still no access" })
    await tend.tick()
    expect(tend.row("THE-1")).toMatchObject({ press: "spec", headline: "Failed 4 times · still no access", headlineTone: "bad" })
    await tend.tick()
    expect(spoken(tend)).toHaveLength(3)
    await tend.store.actions.spec("THE-1")
    await tend.tick()
    expect(spoken(tend)).toHaveLength(4)
  })

  test("a spec worker blocked on an unmerged pull request parks: no brief while #212 is open, exactly one once it merges, opening with what changed", async () => {
    const tend = await standing([{ id: "THE-1" }], { speccing: "on" })
    await tend.tick()
    tend.report("sess-1", { kind: "blocked", reason: "the build needs #212's rule on main", waitsOn: { kind: "pr-merged", pr: 212 } })
    await tend.tick()
    expect(tend.row("THE-1")).toMatchObject({ headline: "Waiting on #212 to merge" })
    await tend.tick()
    await tend.tick()
    expect(spoken(tend)).toEqual([])
    tend.merge(212)
    await tend.tick()
    await tend.tick()
    expect(spoken(tend)).toHaveLength(1)
    expect(spoken(tend)[0]!.words.startsWith("What changed: #212 is merged or closed.")).toBe(true)
    expect(started(tend)).toHaveLength(1)
  })

  test("a parked spec worker is briefed again when a person presses Spec, though #212 is still open", async () => {
    const tend = await standing([{ id: "THE-1" }], { speccing: "on" })
    await tend.tick()
    tend.report("sess-1", { kind: "blocked", reason: "the build needs #212's rule on main", waitsOn: { kind: "pr-merged", pr: 212 } })
    await tend.tick()
    await tend.store.actions.spec("THE-1")
    await tend.tick()
    expect(spoken(tend)).toHaveLength(1)
    expect(spoken(tend)[0]!.words.startsWith("What changed: a person pressed it on while it was waiting on #212 to merge.")).toBe(true)
  })

  test("a spec worker waiting on its sub-Worker past the silence limit is neither stopped nor woken; once it takes its own turn again, a stall is stopped", async () => {
    const tend = await standing([{ id: "THE-1" }], { speccing: "on" })
    await tend.tick()
    expect(started(tend)).toMatchObject([{ ticket: "THE-1", session: "sess-1" }])
    tend.subWorkerHolds("sess-1", "sess-child")
    await tend.tick(25)
    await tend.tick(25)
    expect(tend.happened.filter((event) => event.kind === "stopped")).toEqual([])
    expect(started(tend)).toHaveLength(1)
    expect(tend.row("THE-1")).toMatchObject({ headline: "Speccing", state: "working" })
    tend.subWorkerHolds("sess-1", null)
    await tend.tick(21)
    expect(tend.happened.filter((event) => event.kind === "stopped")).toEqual([{ kind: "stopped", session: "sess-1" }])
  })

  test("a clone that fails on a full disk does not count as a failure at this text — the row says why in red, the next tick tries again, and the spec worker starts once the disk is back", async () => {
    const tend = await standing([{ id: "THE-1" }], { speccing: "on" })
    tend.daemonRefusesStarts("No space left on device")
    await tend.tick()
    expect(started(tend)).toEqual([])
    expect(tend.row("THE-1")).toMatchObject({ state: "broken", actionError: expect.stringContaining("No space left on device") })
    await tend.tick()
    await tend.tick()
    expect(started(tend)).toEqual([])
    expect(tend.row("THE-1")).toMatchObject({ state: "broken", headline: "No spec" })
    tend.daemonRefusesStarts(null)
    await tend.tick()
    expect(started(tend)).toMatchObject([{ ticket: "THE-1", session: "sess-1" }])
    expect(tend.row("THE-1")).toMatchObject({ headline: "Speccing", state: "working", actionError: null })
  })
})

describe("manual spec completion", () => {
  test("Spec stands satisfies the exact spec obligation without starting a worker", async () => {
    const tend = await standing([{ id: "THE-1" }], { speccing: "on" })
    await tend.store.actions.keep("THE-1")
    await tend.tick()
    expect(started(tend)).toEqual([])
    expect(tend.row("THE-1")).toMatchObject({ isSpecced: true })
    expect(tend.store.explain("THE-1").spec).toMatchObject({ outstanding: [], satisfied: [{ id: "spec:THE-1" }] })
  })

  test("Spec stands on a completed spec updates its changed-text baseline without reopening a generation", async () => {
    const tend = await standing([{ id: "THE-1" }])
    await specced(tend, "THE-1")
    tend.linearComment("THE-1", "The deadline now includes weekends")
    await tend.tick(5)
    expect(tend.row("THE-1")).toMatchObject({ changedSinceSpec: true })
    const before = tend.store.explain("THE-1").spec
    await tend.store.actions.keep("THE-1")
    const after = tend.store.explain("THE-1").spec
    expect(after.generation).toBe(before.generation)
    expect(after.satisfied).toEqual(before.satisfied)
    await tend.tick(5)
    expect(tend.row("THE-1")).toMatchObject({ changedSinceSpec: false, isSpecced: true })
  })

  test("a manually posted spec credits the same policy and anchors its returned source comment ID", async () => {
    const tend = await standing([{ id: "THE-1" }], { speccing: "on" })
    await tend.store.actions.specced("THE-1", "The accepted scope")
    await tend.tick()
    expect(started(tend)).toEqual([])
    expect(tend.row("THE-1")).toMatchObject({ isSpecced: true, changedSinceSpec: false, spec: { body: "The accepted scope" } })
    expect(tend.store.explain("THE-1").spec).toMatchObject({ outstanding: [], satisfied: [{ id: "spec:THE-1" }] })
  })

  test("a posted spec with a lost source response is never repeated across restart or credited without confirmation", async () => {
    const tend = await standing([{ id: "THE-1" }])
    tend.loseNextCommentReceipt()
    await expect(tend.store.actions.specced("THE-1", "A signed-off spec")).rejects.toThrow("response was lost")
    expect(commented(tend)).toHaveLength(1)
    expect(tend.store.read().engine.receipts).toEqual([])
    const again = makeStore(tend.io)
    await again.load()
    await again.refresh()
    await expect(again.actions.specced("THE-1", "A signed-off spec")).rejects.toThrow()
    expect(commented(tend)).toHaveLength(1)
    expect(again.read().engine.receipts).toEqual([])
  })

  test("the next pass credits a uniquely marked posted spec after a lost response without posting twice", async () => {
    const tend = await standing([{ id: "THE-1" }])
    tend.loseNextCommentReceipt()
    await expect(tend.store.actions.specced("THE-1", "A signed-off spec")).rejects.toThrow("response was lost")
    const again = makeStore(tend.io)
    await again.load()
    await again.refresh()
    const posted = (await tend.io.tickets.read("THE-1")).comments?.at(-1)
    if (posted === undefined) throw new Error("Linear did not list the posted spec")
    expect(posted.body).toMatch(/<!-- tend-backlog-spec:[a-f0-9]{64}:[a-f0-9]{12} -->$/)
    await again.tick()
    expect(commented(tend)).toHaveLength(1)
    expect(again.explain("THE-1").spec).toMatchObject({ outstanding: [], satisfied: [{ id: "spec:THE-1" }] })
    await again.refresh()
    expect(again.rows()[0]).toMatchObject({ changedSinceSpec: false, spec: { body: "A signed-off spec" } })
  })

  test("the next pass settles a worker's interrupted spec report without reposting its comment", async () => {
    const tend = await standing([{ id: "THE-1" }], { speccing: "on" })
    await tend.tick()
    tend.loseNextCommentReceipt()
    tend.report("sess-1", SPEC)
    await tend.tick(); expect(tend.troubles()).toContain("response was lost")
    const again = makeStore(tend.io)
    await again.load()
    await again.refresh()
    const posted = (await tend.io.tickets.read("THE-1")).comments?.at(-1)
    if (posted === undefined) throw new Error("Linear did not list the posted spec")
    expect(posted.body).toMatch(/<!-- tend-backlog-spec:[a-f0-9]{64}:[a-f0-9]{12} -->$/)
    await again.tick()
    expect(commented(tend)).toHaveLength(1)
    expect(again.explain("THE-1").spec).toMatchObject({ satisfied: [{ id: "spec:THE-1" }], outstanding: [] })
    await again.tick()
    expect(commented(tend)).toHaveLength(1)
  })

  test("an older identical spec does not settle an interrupted newer post, which is freed", async () => {
    const tend = await standing([{ id: "THE-1", comments: [{ id: "older-spec", body: "A signed-off spec", at: "2026-09-15T09:00:00Z" }], text: "Ticket THE-1\n\nA signed-off spec" }])
    tend.refuseNextCommentBeforeWrite()
    await expect(tend.store.actions.specced("THE-1", "A signed-off spec")).rejects.toThrow("did not post")
    const again = makeStore(tend.io)
    await again.load()
    await again.refresh()
    await again.tick()
    expect(again.read().engine.receipts).toEqual([])
    expect(commented(tend)).toEqual([])
    await again.actions.specced("THE-1", "A signed-off spec")
    expect(commented(tend)).toHaveLength(1)
  })

  test("Spec stands over an interrupted spec post is refused by the assignment that stands, and nothing is credited", async () => {
    const tend = await standing([{ id: "THE-1" }])
    tend.loseNextCommentReceipt()
    await expect(tend.store.actions.specced("THE-1", "A signed-off spec")).rejects.toThrow("response was lost")
    await expect(tend.store.actions.keep("THE-1")).rejects.toThrow("already stands at backlog:spec:THE-1 for THE-1")
    expect(commented(tend)).toHaveLength(1)
    expect(tend.store.read().engine.receipts).toEqual([])
    expect(tend.store.explain("THE-1").spec).toMatchObject({ satisfied: [] })
    expect(commented(tend)).toHaveLength(1)
  })

  test("an interrupted spec does not block another ticket's completion, and the pass settles it from the source", async () => {
    const tend = await standing([{ id: "THE-1" }, { id: "THE-2" }])
    tend.loseNextCommentReceipt()
    await expect(tend.store.actions.specced("THE-1", "Needs verification")).rejects.toThrow("response was lost")
    await tend.store.actions.keep("THE-2")
    await tend.tick()
    expect(tend.store.explain("THE-2").spec).toMatchObject({ satisfied: [{ id: "spec:THE-2" }], outstanding: [] })
    expect(tend.store.explain("THE-1").spec).toMatchObject({ satisfied: [{ id: "spec:THE-1" }] })
    expect(commented(tend)).toHaveLength(1)
  })

  test("posting a held spec completes its captured assignment rather than leaving automatic debt", async () => {
    const tend = await standing([{ id: "THE-1" }], { speccing: "on" })
    await tend.tick()
    tend.report("sess-1", { ...SPEC, land: false })
    await tend.tick()
    expect(tend.store.explain("THE-1").spec).toMatchObject({ assigned: [{ id: "spec:THE-1" }], satisfied: [] })
    await tend.store.actions.post("THE-1")
    expect(tend.store.explain("THE-1").spec).toMatchObject({ outstanding: [], assigned: [], satisfied: [{ id: "spec:THE-1" }] })
  })
})

describe("starting", () => {
  test("Start waits for spec with no spec as its reason, then delegates in the tick that credits spec without a source write", async () => {
    const tend = await standing([{ id: "THE-1", status: "inProgress" }], { speccing: "on", starting: "on" })
    expect(tend.store.explain("THE-1").start.suspended).toMatchObject({ reason: "no spec" })
    expect(tend.row("THE-1")).toMatchObject({ headline: "No spec", press: "spec", isSpecced: false })
    expect(delegated(tend)).toEqual([])
    await tend.tick()
    expect(delegated(tend)).toEqual([])
    expect(tend.store.explain("THE-1").start.suspended).toMatchObject({ reason: "no spec" })
    const readsBefore = tend.reads()
    tend.report("sess-1", { kind: "nothing", reason: "The ticket already names the complete scope" })
    await tend.tick(0.5)
    expect(tend.reads()).toBe(readsBefore)
    expect(tend.store.explain("THE-1").start.suspended).toBeNull()
    expect(tend.row("THE-1")).toMatchObject({ headline: "Building", isSpecced: true })
    expect(delegated(tend)).toMatchObject([{ ticket: "THE-1" }])
    await tend.tick(0.5)
    expect(delegated(tend)).toHaveLength(1)
  })

  test("Start requires a spec: with starting on and speccing off an unspecced Now ticket waits for Spec; with both on the spec lands, then a builder is asked of Workers with the ticket's ref", async () => {
    const tend = await standing([{ id: "THE-1", status: "inProgress", title: "Emit Deadline events" }], { starting: "on" })
    await tend.tick()
    expect(started(tend)).toEqual([])
    expect(delegated(tend)).toEqual([])
    expect(tend.row("THE-1")).toMatchObject({ headline: "No spec", press: "spec" })
    await tend.store.actions.setSwitch("speccing", "on")
    await tend.tick()
    expect(started(tend)).toMatchObject([{ ticket: "THE-1", session: "sess-1" }])
    expect(started(tend)[0]!.goal).toContain(LANDING_JUDGMENT)
    expect(delegated(tend)).toEqual([])
    tend.report("sess-1", SPEC)
    await tend.tick()
    expect(commented(tend)).toEqual([{ kind: "commented", ticket: "THE-1", body: "the spec" }])
    expect(delegated(tend)).toMatchObject([{ ticket: "THE-1", refs: [{ kind: "ticket", id: "THE-1", url: "https://linear.app/the/issue/THE-1" }] }])
    expect(delegated(tend)[0]!.goal).toContain("Build ticket THE-1: Emit Deadline events.")
    expect(tend.row("THE-1")).toMatchObject({ plate: "now", headline: "Building", press: null })
    await tend.tick()
    expect(delegated(tend)).toHaveLength(1)
    expect(started(tend)).toHaveLength(1)
  })

  test("the builder's session is remembered under Start by the request's handle, and by its name once Workers launches it; it is Workers' — Stop never touches it, and it is forgotten when Workers dismisses it", async () => {
    const tend = await standing([{ id: "THE-1", status: "inProgress" }], { starting: "on" })
    await specced(tend, "THE-1")
    await tend.tick()
    const handle = delegated(tend)[0]!.handle
    expect(tend.row("THE-1").sessions.start).toMatchObject({ id: handle, handle })
    const id = tend.workersLaunch(handle)
    await tend.tick()
    expect(tend.row("THE-1").sessions.start).toMatchObject({ id, handle })
    await tend.store.actions.stop("THE-1")
    expect(tend.happened.filter((event) => event.kind === "stopped")).toEqual([])
    expect(tend.row("THE-1")).toMatchObject({ headline: "Building" })
    await tend.store.actions.setSwitch("starting", "off")
    tend.workersDismiss(id)
    await tend.tick()
    expect(tend.row("THE-1").sessions.start).toBeUndefined()
    expect(tend.row("THE-1")).toMatchObject({ headline: "Specced · the ticket names the file and the approach", press: "start" })
  })

  test("a build the builder holds: the branch pushed, no pull request — the row needs Brian with Open and the builder's reason; Open tells the builder to open it, and its done lands with the pull request", async () => {
    const tend = await standing([{ id: "THE-1", status: "inProgress" }], { starting: "on" })
    await specced(tend, "THE-1")
    await tend.tick()
    const builder = tend.workersLaunch(delegated(tend)[0]!.handle)
    tend.report(builder, { kind: "ready", summary: "branch pushed", branch: "brian/the-1", why: "touches the auth middleware the ticket did not name" })
    await tend.tick()
    expect(tend.row("THE-1")).toMatchObject({ headline: "Build ready · held: touches the auth middleware the ticket did not name", press: "open", state: "needs", headlineTone: "warn" })
    expect(tend.ledger.at(-1)).toMatchObject({ lane: "start", land: false, why: "touches the auth middleware the ticket did not name", session: builder })
    await tend.tick()
    expect(delegated(tend)).toHaveLength(1)
    await tend.store.actions.open("THE-1")
    expect(spoken(tend).at(-1)).toEqual({ kind: "spoken", session: builder, words: "Open the pull request.", from: "station" })
    tend.report(builder, DONE("#14"))
    await tend.tick()
    expect(tend.row("THE-1")).toMatchObject({ headline: "Built · #14 · one file, tests green", press: null, refs: [{ kind: "pr", id: "#14" }] })
    expect(tend.ledger.at(-1)).toMatchObject({ lane: "start", land: true })
  })

  test("Open with no builder on the ticket is refused by name", async () => {
    const tend = await standing([{ id: "THE-1", status: "inProgress" }])
    await expect(tend.store.actions.open("THE-1")).rejects.toThrow("THE-1 has no start worker to tell")
  })

  test("a press of Start the lane would refuse writes nothing to Linear: the ticket stays where it was, and the refusal is the answer", async () => {
    const tend = await standing([{ id: "THE-1", status: "prioritized", assignee: "someone-else" }, { id: "THE-2", status: "backlog", blockedBy: ["THE-1"] }])
    await expect(tend.store.actions.start("THE-1")).rejects.toThrow(/^Cannot start THE-1: not yours\.$/)
    await expect(tend.store.actions.start("THE-2")).rejects.toThrow(/^Cannot start THE-2: blocked\.$/)
    expect(updated(tend)).toEqual([])
    expect(tend.row("THE-1")).toMatchObject({ plate: "next", pending: null })
    expect(tend.row("THE-2")).toMatchObject({ plate: "later", pending: null })
    await tend.tick()
    expect(delegated(tend)).toEqual([])
  })

  test("a press of Start that moved the ticket stands pending behind the read it quickened, and the builder is asked for once that read lands", async () => {
    const tend = await standing([{ id: "THE-1", status: "prioritized" }])
    await tend.store.actions.start("THE-1")
    expect(updated(tend)).toEqual([{ kind: "updated", ticket: "THE-1", patch: { status: "inProgress" } }])
    expect(tend.row("THE-1")).toMatchObject({ plate: "now", pending: "start", headline: "Pending start · the source has not caught up" })
    await tend.tick(0.5)
    expect(delegated(tend)).toMatchObject([{ ticket: "THE-1" }])
    expect(tend.row("THE-1")).toMatchObject({ headline: "Building", pending: null })
  })

  test("Start resumes its captured assignment after the post-update source read fails and the store restarts", async () => {
    const tend = await standing([{ id: "THE-1", status: "prioritized" }])
    const listed = tend.io.tickets.list
    let failNextRead = false
    const store = makeStore({ ...tend.io, tickets: { ...tend.io.tickets, list: async (filter) => {
      if (failNextRead) {
        failNextRead = false
        throw new Error("Linear could not read the updated ticket")
      }
      return listed(filter)
    } } })
    await store.refresh()
    await store.actions.start("THE-1")
    expect(updated(tend)).toEqual([{ kind: "updated", ticket: "THE-1", patch: { status: "inProgress" } }])
    const captured = store.read().engine.assignments.find((assignment) => assignment.route === "backlog:start:THE-1")!
    tend.wait(1)
    failNextRead = true
    await expect(store.tick()).rejects.toThrow("Linear could not read the updated ticket")
    expect(delegated(tend)).toEqual([])
    const again = makeStore(tend.io)
    await again.load()
    await again.refresh()
    await again.tick()
    await again.tick()
    expect(delegated(tend)).toHaveLength(1)
    expect(updated(tend)).toHaveLength(1)
    expect(again.read().engine.assignments.find((assignment) => assignment.id === captured.id)?.status).toBe("completed")
    expect(again.read().engine.receipts.filter((receipt) => receipt.route === "backlog:start:THE-1")).toHaveLength(1)
  })

  test("a spec posted to the ticket is an act on it: Linear is read again in the same tick before Start looks, so the builder is asked for now, off a listing that has the spec", async () => {
    const tend = await standing([{ id: "THE-1", status: "inProgress" }], { speccing: "on", starting: "on" })
    await tend.tick()
    const readsBefore = tend.reads()
    tend.report("sess-1", SPEC)
    await tend.tick(0.5)
    expect(commented(tend)).toHaveLength(1)
    expect(tend.reads()).toBe(readsBefore + 1)
    expect(delegated(tend)).toMatchObject([{ ticket: "THE-1" }])
  })

  test("a tick that changes nothing on Linear reads it once at most", async () => {
    const tend = await standing([{ id: "THE-1", status: "backlog" }])
    const readsBefore = tend.reads()
    await tend.tick(0.5)
    expect(tend.reads()).toBe(readsBefore)
    await tend.tick(2)
    expect(tend.reads()).toBe(readsBefore + 1)
  })

  test("Start records its assignment before a Next ticket's status write, and a lost response cannot be retried blindly", async () => {
    const tend = await standing([{ id: "THE-1", status: "prioritized" }])
    tend.loseNextStatusReceipt()
    await expect((async () => { await tend.store.actions.start("THE-1"); await tend.tick() })()).rejects.toThrow("response was lost")
    expect(updated(tend)).toEqual([{ kind: "updated", ticket: "THE-1", patch: { status: "inProgress" } }])
    expect(delegated(tend)).toEqual([])
    const savedText = tend.persisted()
    expect(savedText).not.toBeNull()
    const saved = JSON.parse(savedText!) as { engine: { assignments: { route: string }[] } }
    expect(saved.engine.assignments.some((assignment) => assignment.route === "backlog:start:THE-1")).toBe(true)
    const again = makeStore(tend.io)
    await again.load()
    await again.refresh()
    await expect(again.actions.start("THE-1")).rejects.toThrow("Tend can't tell whether it ran")
    expect(updated(tend)).toHaveLength(1)
    expect(delegated(tend)).toEqual([])
  })

  test("the next pass confirms Start from the source after a lost response, then delegates once", async () => {
    const tend = await standing([{ id: "THE-1", status: "prioritized" }])
    tend.loseNextStatusReceipt()
    await expect((async () => { await tend.store.actions.start("THE-1"); await tend.tick() })()).rejects.toThrow("response was lost")
    const again = makeStore(tend.io)
    await again.load()
    await again.refresh()
    await again.tick()
    await again.tick()
    expect(updated(tend)).toEqual([{ kind: "updated", ticket: "THE-1", patch: { status: "inProgress" } }])
    expect(delegated(tend)).toHaveLength(1)
    expect(again.explain("THE-1").start).toMatchObject({ outstanding: [], satisfied: [{ id: "start:THE-1" }] })
  })

  test("the next pass frees a Start that never reached the source, and Start then moves the ticket and delegates once", async () => {
    const tend = await standing([{ id: "THE-1", status: "prioritized" }])
    tend.refuseNextStatusBeforeWrite()
    await expect(tend.store.actions.start("THE-1")).rejects.toThrow("did not move")
    const again = makeStore(tend.io)
    await again.load()
    await again.refresh()
    await again.tick()
    expect(updated(tend)).toEqual([])
    await again.actions.start("THE-1")
    await again.tick()
    expect(updated(tend)).toEqual([{ kind: "updated", ticket: "THE-1", patch: { status: "inProgress" } }])
    expect(delegated(tend)).toHaveLength(1)
  })

  test("Start on a Later ticket reaches In progress once across a restart: a second Start waits on the first, the next pass confirms it, and one builder is asked for", async () => {
    const tend = await standing([{ id: "THE-1", status: "backlog" }])
    expect(tend.row("THE-1")).toMatchObject({ plate: "later" })
    tend.loseNextStatusReceipt()
    await expect(tend.store.actions.start("THE-1")).rejects.toThrow("response was lost")
    const again = makeStore(tend.io)
    await again.load()
    await again.refresh()
    await expect(again.actions.start("THE-1")).rejects.toThrow("Tend can't tell whether it ran")
    await again.tick()
    await again.tick()
    await again.tick()
    expect(updated(tend)).toEqual([{ kind: "updated", ticket: "THE-1", patch: { status: "inProgress" } }])
    expect(delegated(tend)).toHaveLength(1)
    expect(again.rows().find((row) => row.id === "THE-1")).toMatchObject({ plate: "now" })
  })

  test("an uncertain spec comment prevents a manual Start status write", async () => {
    const tend = await standing([{ id: "THE-1", status: "prioritized" }])
    tend.loseNextCommentReceipt()
    await expect(tend.store.actions.specced("THE-1", "A spec that may have posted")).rejects.toThrow("response was lost")
    await expect(tend.store.actions.start("THE-1")).rejects.toThrow("Tend can't tell whether it ran")
    expect(updated(tend)).toEqual([])
    expect(delegated(tend)).toEqual([])
  })

  test("a press of Start goes ahead without a spec — a press is Brian's will — and on a Next ticket moves it into Now first", async () => {
    const tend = await standing([{ id: "THE-1", status: "prioritized" }])
    expect(tend.row("THE-1")).toMatchObject({ plate: "next", press: "spec", isSpecced: false })
    await tend.store.actions.start("THE-1")
    expect(updated(tend)).toEqual([{ kind: "updated", ticket: "THE-1", patch: { status: "inProgress" } }])
    expect(tend.row("THE-1")).toMatchObject({ plate: "now", pending: "start" })
    await tend.tick()
    expect(delegated(tend)).toMatchObject([{ ticket: "THE-1" }])
    expect(started(tend)).toEqual([])
  })

  test("a builder's Spec report cannot post a comment or complete work from its Start assignment", async () => {
    const tend = await standing([{ id: "THE-1", status: "inProgress" }], { starting: "on" })
    await specced(tend, "THE-1")
    const builder = tend.workersLaunch(delegated(tend)[0]!.handle)
    await tend.tick()
    const assignmentId = tend.store.read().engine.assignments.find((assignment) => assignment.route === "backlog:start:THE-1")!.id
    const before = tend.store.read().engine.receipts
    const wrongLane: Report = { ...SPEC, body: "A builder's wrong-lane spec", assignmentId }
    expect(() => tend.store.validateReport(builder, wrongLane)).toThrow("cannot file spec from the start assignment")
    tend.report(builder, wrongLane)
    await tend.tick()
    expect(commented(tend)).toHaveLength(1)
    expect(tend.store.read().engine.receipts).toEqual(before)
    expect(tend.row("THE-1").refs).toEqual([])
    expect(tend.row("THE-1")).toMatchObject({ question: null, headline: "station trouble · The worker's report cannot file spec from the start assignment. · with the Backlog lead" })
  })

  test("a builder's unclear sends the ticket back to Spec: no longer specced, the builder forgotten, and the spec worker woken with the questions while speccing is on", async () => {
    const tend = await standing([{ id: "THE-1", status: "inProgress" }], { starting: "on" })
    await specced(tend, "THE-1")
    await tend.store.actions.setSwitch("speccing", "on")
    await tend.tick()
    const builder = tend.workersLaunch(delegated(tend)[0]!.handle)
    tend.report(builder, { kind: "unclear", questions: ["which database?", "emit only, or emit and deliver?"] })
    await tend.tick()
    expect(tend.row("THE-1")).toMatchObject({ isSpecced: false, headline: "Speccing" })
    expect(tend.row("THE-1").sessions.start).toBeUndefined()
    expect(started(tend)).toHaveLength(1)
    expect(spoken(tend).map((event) => event.session)).toEqual(["sess-1"])
    expect(spoken(tend)[0]!.words).toContain("The builder sent the ticket back to Spec with questions:")
    expect(spoken(tend)[0]!.words).toContain("- which database?")
    expect(spoken(tend)[0]!.words).toContain("- emit only, or emit and deliver?")
    expect(commented(tend)).toHaveLength(1)
    tend.report("sess-1", { ...SPEC, body: "the spec, with answers" })
    await tend.tick()
    expect(commented(tend)).toHaveLength(2)
    expect(delegated(tend)).toHaveLength(2)
  })

  test("with speccing off and starting off, a builder's unclear leaves the ticket saying Back to spec, with Spec to press", async () => {
    const tend = await standing([{ id: "THE-1", status: "inProgress" }])
    await specced(tend, "THE-1")
    await tend.store.actions.start("THE-1")
    await tend.tick()
    const builder = tend.workersLaunch(delegated(tend)[0]!.handle)
    tend.report(builder, { kind: "unclear", questions: ["which database?"] })
    await tend.tick()
    expect(tend.row("THE-1")).toMatchObject({ headline: "Back to spec", press: "spec", isSpecced: false })
    await tend.tick()
    expect(spoken(tend)).toEqual([])
  })

  test("a Start pressed after a builder's unclear, before any spec worker launches, leaves the ticket unspecced while its re-spec is owed", async () => {
    const tend = await standing([{ id: "THE-1", status: "inProgress" }])
    tend.linearComment("THE-1", specCommentOf("the spec", "report:THE-1:7", "0123456789ab"))
    await tend.tick(5)
    await tend.store.actions.start("THE-1")
    await tend.tick()
    const builder = tend.workersLaunch(delegated(tend)[0]!.handle)
    tend.report(builder, { kind: "unclear", questions: ["which database?"] })
    await tend.tick()
    expect(tend.row("THE-1")).toMatchObject({ headline: "Back to spec", isSpecced: false })
    await tend.store.actions.start("THE-1")
    expect(tend.row("THE-1").isSpecced).toBe(false)
    await tend.tick()
    expect(tend.row("THE-1").isSpecced).toBe(false)
    expect((await read({ store: tend.store, io: tend.store.io }, "THE-1")).tend).toMatchObject({ specced: false, changedSinceSpec: false })
    expect(itemsOf(tend.store.listed().map(tend.store.factsOf), [], "Linear · THE", NOW, "monorepo").items).toMatchObject([{ id: "THE-1", spec: "none" }])
    expect(started(tend)).toEqual([])
  })

  test("a refused Start restores only its own press and preserves a concurrently completed spec", async () => {
    const tend = await standing([{ id: "THE-1", status: "inProgress" }, { id: "THE-2", status: "inProgress" }])
    await specced(tend, "THE-1")
    let reached!: () => void
    const atDelegation = new Promise<void>((resolve) => { reached = resolve })
    let refuse!: (error: Error) => void
    const rejected = new Promise<never>((_resolve, reject) => { refuse = reject })
    const delegate = tend.io.builders.delegate
    tend.io.builders.delegate = async (input) => {
      if (input.ticket !== "THE-1") return delegate(input)
      reached()
      return rejected
    }
    await tend.store.actions.start("THE-1")
    const ticking = tend.tick()
    await atDelegation
    await tend.store.actions.keep("THE-2")
    refuse(new Error("Workers refused the first Start"))
    await ticking
    expect(tend.row("THE-1").actionError).toContain("Workers refused the first Start")
    const spec2 = tend.store.explain("THE-2").spec
    expect(spec2).toMatchObject({ generation: 0, satisfied: [{ id: "spec:THE-2" }], outstanding: [] })
    const again = makeStore(tend.io)
    await again.load()
    await again.refresh()
    expect(again.explain("THE-2").spec).toMatchObject({ generation: 0, satisfied: [{ id: "spec:THE-2" }], outstanding: [] })
  })

  test("status, body and comment updates retain a completed spec; Start delegates once across the same edits", async () => {
    const tend = await standing([{ id: "THE-1", status: "inProgress" }], { speccing: "on", starting: "on" })
    await specced(tend, "THE-1")
    const first = delegated(tend)[0]!
    tend.workersDismiss(first.handle)
    tend.linearNow([{ id: "THE-1", status: "inReview", body: "A changed body", text: "Ticket THE-1\n\nA changed body" }])
    tend.linearComment("THE-1", "One more point")
    await tend.tick(5)
    expect(started(tend)).toHaveLength(1)
    expect(delegated(tend)).toHaveLength(1)
    expect(tend.store.explain("THE-1").spec).toMatchObject({ outstanding: [], satisfied: [{ id: "spec:THE-1" }] })
    expect(tend.store.explain("THE-1").start).toMatchObject({ outstanding: [], satisfied: [{ id: "start:THE-1" }] })
    expect(tend.row("THE-1")).toMatchObject({ isSpecced: true, changedSinceSpec: true })
  })

  test("manual Start overrides a completed durable Start after Workers no longer owns a builder", async () => {
    const tend = await standing([{ id: "THE-1", status: "inProgress" }], { starting: "on" })
    await specced(tend, "THE-1")
    tend.workersDismiss(delegated(tend)[0]!.handle)
    await tend.tick(5)
    expect(delegated(tend)).toHaveLength(1)
    await tend.store.actions.start("THE-1")
    await tend.tick()
    expect(delegated(tend)).toHaveLength(2)
  })

  test("a builder's done marks the ticket started for good: no second builder on its own, even as the text changes", async () => {
    const tend = await standing([{ id: "THE-1", status: "inProgress" }], { starting: "on" })
    await specced(tend, "THE-1")
    await tend.tick()
    const builder = tend.workersLaunch(delegated(tend)[0]!.handle)
    tend.report(builder, DONE())
    await tend.tick()
    tend.workersDismiss(builder)
    tend.linearComment("THE-1", "looks good")
    await tend.tick(5)
    expect(delegated(tend)).toHaveLength(1)
  })

  test("the pull request a builder said it was done with stays on the ticket's row after the builder has left for Pull requests, and after a restart", async () => {
    const tend = await standing([{ id: "THE-1", status: "inProgress" }, { id: "THE-2", status: "inProgress" }], { starting: "on" })
    await specced(tend, "THE-1")
    await specced(tend, "THE-2")
    await tend.tick()
    const [first, second] = delegated(tend).map((event) => tend.workersLaunch(event.handle))
    tend.report(first!, DONE())
    tend.report(second!, DONE("https://github.com/the/monorepo/pull/213"))
    await tend.tick()
    expect(tend.row("THE-1").refs).toEqual([{ kind: "pr", id: "#12" }])
    expect(tend.row("THE-2").refs).toEqual([{ kind: "pr", id: "#213", url: "https://github.com/the/monorepo/pull/213" }])
    tend.workersDismiss(first!)
    await tend.tick()
    expect(tend.row("THE-1").sessions.start).toBeUndefined()
    expect(tend.row("THE-1").refs).toEqual([{ kind: "pr", id: "#12" }])
    const again = makeStore(tend.io)
    await again.load()
    await again.refresh()
    expect(again.rows().find((row) => row.id === "THE-1")!.refs).toEqual([{ kind: "pr", id: "#12" }])
  })

  test("a parent with open sub-issues is startable like any ticket", async () => {
    const tend = await standing([{ id: "THE-1", status: "inProgress" }, { id: "THE-2", status: "inProgress", parent: "THE-1" }], { starting: "on" })
    await specced(tend, "THE-1")
    await tend.tick()
    expect(delegated(tend)).toMatchObject([{ ticket: "THE-1" }])
  })

  test("a ticket that leaves Linear while workers are on it stays until they are settled: the spec worker is retired, the builder is only forgotten", async () => {
    const tend = await standing([{ id: "THE-1", status: "inProgress" }], { starting: "on" })
    await specced(tend, "THE-1")
    await tend.tick()
    expect(delegated(tend)).toHaveLength(1)
    tend.workersLaunch(delegated(tend)[0]!.handle)
    tend.linearNow([])
    for (let reads = 0; reads < NOT_FOUND_READS; reads += 1) await tend.tick(5)
    expect(tend.happened.filter((event) => event.kind === "retired")).toEqual([{ kind: "retired", session: "sess-1" }])
    expect(tend.happened.filter((event) => event.kind === "stopped")).toEqual([])
    expect(tend.store.rows()).toEqual([])
  })
})

describe("what Brian writes to the source", () => {
  test("an update writes the patch, shows it on the row at once, and reads Linear again soon", async () => {
    const tend = await standing([{ id: "THE-1", priority: "low" }])
    await tend.store.actions.update("THE-1", { priority: "urgent" })
    expect(updated(tend)).toEqual([{ kind: "updated", ticket: "THE-1", patch: { priority: "urgent" } }])
    expect(tend.row("THE-1")).toMatchObject({ priority: "urgent" })
    const reads = tend.reads()
    await tend.tick(0.5)
    expect(tend.reads()).toBe(reads + 1)
    await tend.store.actions.update("THE-1", { status: "prioritized" })
    expect(tend.row("THE-1")).toMatchObject({ plate: "next" })
  })
})

describe("the page", () => {
  test("a row sits on its own status plate; a sub-issue nests under its parent only when both share a plate", async () => {
    const tend = await standing([
      { id: "THE-1", status: "backlog" },
      { id: "THE-2", status: "inProgress", parent: "THE-1" },
      { id: "THE-3", status: "inProgress", hoursAgo: 5 },
      { id: "THE-4", status: "inProgress", parent: "THE-3" },
      { id: "THE-5", status: "backlog", parent: "THE-1" },
    ])
    expect(tend.page()).toEqual({ now: ["THE-3", "THE-4", "THE-2"], next: [], later: ["THE-1", "THE-5"], notNow: [] })
    const drawn = pageOf(tend.store.rows())
    expect(nodesOf(drawn.now).map((node) => node.row.id)).toEqual(["THE-3", "THE-2"])
    expect(nodesOf(drawn.now)[0]!.children.map((node) => node.row.id)).toEqual(["THE-4"])
    expect(countOf(nodesOf(drawn.now))).toBe(3)
    expect(countOf(nodesOf(drawn.later))).toBe(2)
  })

  test("inside Now, In review sits above In progress, then priority bands Urgent first, then the longest unchanged first", async () => {
    const tend = await standing([
      { id: "THE-1", status: "inProgress", priority: "urgent", hoursAgo: 1 },
      { id: "THE-2", status: "inReview", priority: "low", hoursAgo: 1 },
      { id: "THE-3", status: "inProgress", priority: "none", hoursAgo: 50 },
      { id: "THE-4", status: "inProgress", priority: "urgent", hoursAgo: 20 },
      { id: "THE-5", status: "inReview", priority: "high", hoursAgo: 2 },
      { id: "THE-6", status: "prioritized", priority: "low", hoursAgo: 9 },
      { id: "THE-7", status: "prioritized", priority: "high", hoursAgo: 1 },
    ])
    expect(tend.page().now).toEqual(["THE-5", "THE-2", "THE-4", "THE-1", "THE-3"])
    expect(tend.page().next).toEqual(["THE-7", "THE-6"])
  })
})

describe("Backlog file migration", () => {
  test("a backlog.json an older Tend wrote without a rules ledger is refused with the way back, and nothing starts", async () => {
    const tend = await standing([{ id: "THE-1", status: "inProgress" }], { speccing: "on", starting: "on" })
    const old = JSON.parse(tend.persisted()!) as { version: number; engine?: unknown; memories: Record<string, unknown> }
    old.version = 3
    delete old.engine
    old.memories["THE-1"] = { ...EMPTY_MEMORY, handled: { spec: "old spec", start: "old start" } }
    tend.onDisk(JSON.stringify(old))
    await expect(makeStore(tend.io).load()).rejects.toThrow("backlog.json was written by an older Tend and carries no rules ledger. Stop its workers in that build, then rename backlog.json away and start this one again.")
    expect(started(tend)).toEqual([])
    expect(delegated(tend)).toEqual([])
  })
})

describe("a ticket closed under its builder", () => {
  const squashedInto = (into: string) => ({ status: "done" as const, state: "Duplicate", duplicateOf: { of: into, said: `Squashed into ${into}: one PR.` } })
  const building = async () => {
    const tend = await standing([{ id: "THE-1", status: "inProgress" }, { id: "THE-2", status: "inProgress" }, { id: "THE-3", status: "inProgress" }, { id: "THE-9", status: "inProgress" }], { starting: "on" })
    for (const id of ["THE-1", "THE-2", "THE-3"]) await specced(tend, id)
    const handles = delegated(tend).map((event) => event.handle)
    expect(delegated(tend).map((event) => event.ticket)).toEqual(["THE-1", "THE-2", "THE-3"])
    tend.batch("worker-a", handles)
    return { tend, handles }
  }
  const mailTo = (tend: Tend, session: string) => spoken(tend).filter((event) => event.session === session).map((event) => event.words)

  test("a batch Worker's tickets squashed into another mid-build: the Worker hears it once naming the new ticket, the new ticket shows it as its builder and says so, and a report on an old ticket or the new one is taken on the new one", async () => {
    const { tend, handles } = await building()
    tend.linearNow([{ id: "THE-1", ...squashedInto("THE-9") }, { id: "THE-2", ...squashedInto("THE-9") }, { id: "THE-3", status: "inProgress" }, { id: "THE-9", status: "inProgress" }])
    await tend.tick()
    await tend.tick()
    expect(mailTo(tend, "worker-a")).toEqual([
      'THE-1, THE-2 were squashed into THE-9 ("Squashed into THE-9: one PR."). Keep your branch and PR; file your reports on THE-9: what you built so far, and carry on with THE-9\'s other items if they\'re yours to do.',
    ])
    expect(tend.row("THE-9").sessions.start).toMatchObject({ id: handles[0] })
    expect(commented(tend).filter((event) => event.ticket === "THE-9").map((event) => event.body)).toEqual([
      "THE-1, THE-2 were squashed into THE-9. The Worker building them (worker-a) carries their work here with its branch and PR, so THE-9 needs no second builder.",
    ])
    expect(tend.store.reportTicketsOf("the-9")).toEqual(["THE-9", "THE-1", "THE-2"])
    expect(tend.store.reportingSession(handles[1]!)).toBe(handles[0]!)
    expect(tend.store.reportingSession(handles[2]!)).toBe(handles[2]!)
    expect(tend.store.carriedInto(handles[1]!)).toEqual({ from: "THE-2", into: "THE-9" })
    expect(tend.store.validateReport(tend.store.reportingSession(handles[1]!), DONE("#4313"))).toMatchObject({ kind: "done" })
    tend.report(handles[0]!, DONE("#4313"))
    await tend.tick()
    expect(tend.row("THE-9")).toMatchObject({ refs: [{ kind: "pr", id: "#4313" }] })
    expect(tend.ledger.at(-1)).toMatchObject({ lane: "start", land: true, subject: { id: "THE-9" }, session: handles[0] })
    expect(tend.store.read().engine.assignments.filter((assignment) => assignment.route === "backlog:start:THE-9").map((assignment) => assignment.ids)).toEqual([["start:THE-9", "carried:THE-1"], ["carried:THE-2"]])
  })

  test("the new ticket's Start asks for no second Worker while the carried one builds, even once it is specced", async () => {
    const { tend } = await building()
    tend.linearNow([{ id: "THE-1", ...squashedInto("THE-9") }, { id: "THE-2", status: "inProgress" }, { id: "THE-3", status: "inProgress" }, { id: "THE-9", status: "inProgress" }])
    await tend.tick()
    tend.report(started(tend).find((event) => event.ticket === "THE-9")!.session, SPEC)
    await tend.tick()
    await tend.tick()
    expect(tend.row("THE-9")).toMatchObject({ headline: "Building" })
    expect(delegated(tend).map((event) => event.ticket)).toEqual(["THE-1", "THE-2", "THE-3"])
  })

  test("a ticket canceled under its builder tells the Worker once that its report has nowhere to go, and a report on it is refused saying so", async () => {
    const { tend, handles } = await building()
    tend.linearNow([{ id: "THE-1", status: "done", state: "Canceled" }, { id: "THE-2", status: "inProgress" }, { id: "THE-3", status: "inProgress" }, { id: "THE-9", status: "inProgress" }])
    await tend.tick()
    await tend.tick()
    expect(mailTo(tend, "worker-a")).toEqual(["THE-1 was closed (Canceled) while you built it, so its report has nowhere to go. Stop, and say what you built in your reply."])
    expect(() => tend.store.validateReport(tend.store.reportingSession(handles[0]!), DONE())).toThrow("THE-1 was closed while you built it, so Backlog takes no report on it. Stop, and say what you built in your reply.")
    expect(tend.store.validateReport(handles[1]!, DONE())).toMatchObject({ kind: "done" })
  })

  test("a restarted Backlog keeps the carried builder on the new ticket and still takes the old ticket's report there", async () => {
    const { tend, handles } = await building()
    tend.linearNow([{ id: "THE-1", ...squashedInto("THE-9") }, { id: "THE-2", ...squashedInto("THE-9") }, { id: "THE-3", status: "inProgress" }, { id: "THE-9", status: "inProgress" }])
    await tend.tick()
    const again = makeStore(tend.io)
    await again.load()
    await again.refresh()
    expect(again.memoryOf("THE-9").sessions.start).toMatchObject({ id: handles[0] })
    expect(again.reportingSession(handles[1]!)).toBe(handles[0]!)
    expect(again.reportTicketsOf("THE-9")).toEqual(["THE-9", "THE-1", "THE-2"])
    expect(again.validateReport(again.reportingSession(handles[1]!), DONE())).toMatchObject({ kind: "done" })
  })
})

describe("what is remembered", () => {
  test("the switches and each ticket's memory survive a restart; the tickets themselves do not", async () => {
    const tend = await standing([{ id: "THE-1" }], { speccing: "on" })
    await tend.tick()
    tend.report("sess-1", { kind: "spec", body: "the spec", land: false, why: "it splits the ticket in two" })
    await tend.tick()
    const saved = JSON.parse(tend.persisted()!) as { version: number; switches: unknown; memories: Record<string, { draft: unknown; sessions: unknown }> }
    expect(saved.version).toBe(5)
    expect(saved.switches).toEqual({ speccing: "on", starting: "off" })
    expect(saved.memories["THE-1"]!.draft).toMatchObject({ body: "the spec" })
    expect(saved.memories["THE-1"]!.sessions).toMatchObject({ spec: { id: "sess-1" } })
    expect(Object.keys(saved)).toEqual(["version", "switches", "memories", "engine"])
    const again = makeStore(tend.io)
    await again.load()
    expect(again.read().switches).toEqual({ speccing: "on", starting: "off" })
    expect(again.read().subjects).toEqual([])
    expect(again.read().memories.get("THE-1")).toMatchObject({ draft: { body: "the spec" }, landing: { by: "spec", land: false }, sessions: { spec: { id: "sess-1" } } })
  })

  test("a newer file is refused", async () => {
    const tend = await standing([{ id: "THE-1", status: "inProgress" }])
    tend.onDisk(JSON.stringify({ version: 6, switches: {}, memories: {} }))
    await expect(makeStore(tend.io).load()).rejects.toThrow("backlog.json is version 6; this build reads 5")
  })
})

const REVIEWED_FINDINGS = ["the spec names no file for the digest", "it does not say what happens to a notification already opened"]
const approved: Report = { kind: "reviewed", verdict: "approved", findings: [], why: "a builder could start from it as it stands" }
const changes = (findings: string[]): Report => ({ kind: "reviewed", verdict: "changes", findings, why: "the approach is missing what a builder needs" })

describe("spec review", () => {
  test("a spec the worker files is reviewed first and lands on the ticket only once the review approves it", async () => {
    const tend = await standing([{ id: "THE-1", title: "Accept net-new Deadline notifications", estimate: 3 }], { speccing: "on" })
    await tend.tick()
    tend.report("sess-1", { kind: "spec", body: "What: …\nWhere: …", land: true, why: "the ticket is one file" })
    await tend.tick()
    expect(commented(tend)).toEqual([])
    expect(tend.row("THE-1")).toMatchObject({ isSpecced: false })
    expect(started(tend).map((event) => event.session)).toEqual(["sess-1", "sess-2"])
    expect(started(tend)[1]!.goal).toContain("Review the spec filed for ticket THE-1: Accept net-new Deadline notifications.")
    expect(started(tend)[1]!.goal).toContain("What: …\nWhere: …")
    tend.report("sess-2", approved)
    await tend.tick()
    expect(commented(tend)).toEqual([{ kind: "commented", ticket: "THE-1", body: "What: …\nWhere: …" }])
    expect(tend.row("THE-1")).toMatchObject({ isSpecced: true, headline: "Specced · the ticket is one file" })
    await tend.tick()
    expect(started(tend)).toHaveLength(2)
  })

  test("a spec the worker holds is reviewed too, and waits as a draft for Post once approved", async () => {
    const tend = await standing([{ id: "THE-1", estimate: 3 }], { speccing: "on" })
    await tend.tick()
    tend.report("sess-1", { kind: "spec", body: "the spec", land: false, why: "it splits the ticket in two" })
    await tend.tick()
    expect(tend.row("THE-1")).toMatchObject({ draft: null, isSpecced: false })
    tend.report("sess-2", approved)
    await tend.tick()
    expect(commented(tend)).toEqual([])
    expect(tend.row("THE-1")).toMatchObject({ press: "post", headline: "Spec ready · held: it splits the ticket in two", isSpecced: false })
    await tend.store.actions.post("THE-1")
    expect(commented(tend)).toEqual([{ kind: "commented", ticket: "THE-1", body: "the spec" }])
    expect(tend.row("THE-1")).toMatchObject({ isSpecced: true })
    await tend.tick()
    expect(started(tend)).toHaveLength(2)
  })

  test("changes hand the findings back to the spec worker, and the next round reviews the new spec with a fresh reviewer", async () => {
    const tend = await standing([{ id: "THE-1", estimate: 3 }], { speccing: "on" })
    await tend.tick()
    tend.report("sess-1", { ...SPEC, body: "the first spec" })
    await tend.tick()
    tend.report("sess-2", changes(REVIEWED_FINDINGS))
    await tend.tick()
    expect(commented(tend)).toEqual([])
    expect(tend.row("THE-1")).toMatchObject({ isSpecced: false })
    const told = spoken(tend).filter((event) => event.session === "sess-1")
    expect(told).toHaveLength(1)
    for (const finding of REVIEWED_FINDINGS) expect(told[0]!.words).toContain(`- ${finding}`)
    expect(told[0]!.words).toContain("Spec review of ticket THE-1 needs changes:")
    expect(told[0]!.words).toContain("the first spec")
    expect(told[0]!.words).toContain("`actions.backlog.ask`")
    expect(started(tend)).toHaveLength(2)
    tend.report("sess-1", { ...SPEC, body: "the second spec" })
    await tend.tick()
    expect(commented(tend)).toEqual([])
    expect(started(tend).map((event) => event.session)).toEqual(["sess-1", "sess-2", "sess-3"])
    expect(tend.happened).toContainEqual({ kind: "retired", session: "sess-2" })
    const goal = started(tend)[2]!.goal
    expect(goal).toContain("The last spec review asked for these changes")
    expect(goal).toContain("the second spec")
    for (const finding of REVIEWED_FINDINGS) expect(goal).toContain(`- ${finding}`)
    tend.report("sess-3", approved)
    await tend.tick()
    expect(commented(tend)).toEqual([{ kind: "commented", ticket: "THE-1", body: "the second spec" }])
    expect(tend.row("THE-1")).toMatchObject({ isSpecced: true })
  })

  test("a spec worker that is gone is replaced by a new one that carries the findings in its brief", async () => {
    const tend = await standing([{ id: "THE-1", estimate: 3 }], { speccing: "on" })
    await tend.tick()
    tend.report("sess-1", { ...SPEC, body: "the first spec" })
    await tend.tick()
    tend.workersDismiss("sess-1")
    tend.report("sess-2", changes(REVIEWED_FINDINGS))
    await tend.tick()
    const revising = started(tend).filter((event) => event.goal.startsWith("Spec ticket THE-1"))
    expect(revising).toHaveLength(2)
    for (const finding of REVIEWED_FINDINGS) expect(revising[1]!.goal).toContain(`- ${finding}`)
    expect(revising[1]!.goal).toContain("the first spec")
  })

  test("after three rounds the spec is posted with the findings still open listed under Open findings", async () => {
    const tend = await standing([{ id: "THE-1", estimate: 3 }], { speccing: "on" })
    await tend.tick()
    tend.report("sess-1", { ...SPEC, body: "spec one" })
    await tend.tick()
    tend.report("sess-2", changes(["round one finding"]))
    await tend.tick()
    tend.report("sess-1", { ...SPEC, body: "spec two" })
    await tend.tick()
    tend.report("sess-3", changes(["round two finding"]))
    await tend.tick()
    tend.report("sess-1", { ...SPEC, body: "spec three" })
    await tend.tick()
    expect(commented(tend)).toEqual([])
    tend.report("sess-4", changes(["round three finding", "and another"]))
    await tend.tick()
    expect(commented(tend)).toEqual([{ kind: "commented", ticket: "THE-1", body: "spec three\n\n## Open findings\n\n- round three finding\n- and another" }])
    expect(tend.row("THE-1")).toMatchObject({ isSpecced: true })
    await tend.tick()
    expect(started(tend)).toHaveLength(4)
  })

  test("a sub-issue or a ticket estimated 2 or less skips the review: its spec settles as it always has", async () => {
    const tend = await standing([{ id: "THE-1", parent: "THE-9", estimate: null }, { id: "THE-2", estimate: 2 }, { id: "THE-3", estimate: 1 }], { speccing: "on" })
    await tend.tick()
    for (const [index, id] of ["THE-1", "THE-2", "THE-3"].entries()) tend.report(`sess-${index + 1}`, { ...SPEC, body: `rename ${id}` })
    await tend.tick()
    expect(commented(tend).map((event) => event.ticket).sort()).toEqual(["THE-1", "THE-2", "THE-3"])
    expect(started(tend)).toHaveLength(3)
  })

  test("an estimate of 3 or no estimate on a top-level ticket is reviewed", async () => {
    const tend = await standing([{ id: "THE-1", estimate: 3 }, { id: "THE-2", estimate: null }], { speccing: "on" })
    await tend.tick()
    tend.report("sess-1", SPEC)
    tend.report("sess-2", SPEC)
    await tend.tick()
    expect(commented(tend)).toEqual([])
    expect(started(tend)).toHaveLength(4)
  })

  test("a spec held for Post stays where it was before spec review: not specced, speccing in what is published, Start refused", async () => {
    const tend = await standing([{ id: "THE-1", estimate: 1, status: "inProgress" }], { speccing: "on", starting: "on" })
    await tend.tick()
    tend.report("sess-1", { ...SPEC, land: false, why: "it splits the ticket in two" })
    await tend.tick()
    const row = tend.row("THE-1")
    expect(row).toMatchObject({ isSpecced: false, press: "post", headline: "Spec ready · held: it splits the ticket in two", draft: { kind: "spec" } })
    expect(delegated(tend)).toEqual([])
    const facts = tend.store.factsOf(tend.store.subjectOf("THE-1")!)
    expect(itemsOf([facts], [], "Linear", 0, "monorepo").items[0]).toMatchObject({ spec: "speccing" })
  })

  test("while a review runs the Spec verb is gone and a Spec press is refused, so the review cannot be cleared under it", async () => {
    const tend = await standing([{ id: "THE-1", estimate: 3 }], { speccing: "on" })
    await tend.tick()
    tend.report("sess-1", SPEC)
    await tend.tick()
    expect(tend.row("THE-1").isInLoop).toBe(true)
    expect(hoverVerbsOf(tend.row("THE-1")).map((verb) => verb.action)).not.toContain("spec")
    await expect(tend.store.actions.spec("THE-1")).rejects.toThrow("under spec review")
    tend.report("sess-2", approved)
    await tend.tick()
    expect(tend.row("THE-1").isInLoop).toBe(false)
    expect(commented(tend)).toHaveLength(1)
  })

  test("Start waits for the review: no builder is asked for while a spec is under review", async () => {
    const tend = await standing([{ id: "THE-1", status: "inProgress", estimate: 3 }], { speccing: "on", starting: "on" })
    await tend.tick()
    tend.report("sess-1", SPEC)
    await tend.tick()
    expect(delegated(tend)).toEqual([])
    tend.report("sess-2", approved)
    await tend.tick()
    expect(delegated(tend)).toHaveLength(1)
  })

  test("a reviewer cannot file a spec, and a spec worker cannot file a review", async () => {
    const tend = await standing([{ id: "THE-1", estimate: 3 }], { speccing: "on" })
    await tend.tick()
    tend.report("sess-1", SPEC)
    await tend.tick()
    expect(() => tend.store.validateReport("sess-2", SPEC)).toThrow("cannot file spec from the spec-review assignment")
    tend.report("sess-2", approved)
    await tend.tick()
    expect(() => tend.store.validateReport("sess-1", approved)).toThrow()
  })

  test("the row says where the review stands, round by round, and lists the findings while the spec worker revises", async () => {
    const tend = await standing([{ id: "THE-1", estimate: 3 }], { speccing: "on" })
    await tend.tick()
    tend.report("sess-1", SPEC)
    await tend.tick()
    expect(tend.row("THE-1")).toMatchObject({ headline: "spec review · round 1 of 3", state: "working" })
    tend.report("sess-2", changes(REVIEWED_FINDINGS))
    await tend.tick()
    expect(tend.row("THE-1")).toMatchObject({ headline: "spec review · round 1 of 3 · 2 findings open", loop: { stage: "revising", findings: REVIEWED_FINDINGS } })
    tend.report("sess-1", SPEC)
    await tend.tick()
    expect(tend.row("THE-1")).toMatchObject({ headline: "spec review · round 2 of 3" })
  })

  test("a spec that landed out of rounds keeps its open findings on the row for the desk", async () => {
    const tend = await standing([{ id: "THE-1", estimate: 3 }], { speccing: "on" })
    await tend.tick()
    for (const round of [2, 3, 4]) {
      tend.report("sess-1", SPEC)
      await tend.tick()
      tend.report(`sess-${round}`, changes([`finding ${round}`]))
      await tend.tick()
    }
    expect(tend.row("THE-1")).toMatchObject({ isSpecced: true, loop: { stage: "out-of-rounds", findings: ["finding 4"] } })
  })
})

describe("station trouble goes to the Backlog lead", () => {
  test("a report the station cannot take reaches the Backlog lead once, and asks Brian nothing", async () => {
    const tend = await standing([{ id: "THE-1", title: "Emit Deadline events", status: "inProgress" }], { speccing: "on" })
    await tend.tick()
    tend.report("sess-1", DONE())
    await tend.tick()
    await tend.tick()
    await tend.tick()
    expect(tend.leadMails().map(({ body }) => body.split("\n").slice(0, 2))).toEqual([[
      "Station trouble on THE-1 (Emit Deadline events, spec lane): the station could not take its worker's report.",
      "What failed: The worker's report cannot file done from the spec assignment.",
    ]])
    expect(tend.row("THE-1")).toMatchObject({ question: null, questions: [], press: "spec", headline: "station trouble · The worker's report cannot file done from the spec assignment. · with the Backlog lead", state: "resting" })
  })

  test("a review filed for a spec Backlog no longer holds reaches the Backlog lead once, and asks Brian nothing", async () => {
    const tend = await standing([{ id: "THE-1", title: "Emit Deadline events", estimate: 3 }], { speccing: "on" })
    await tend.tick()
    tend.report("sess-1", { kind: "spec", body: "the spec", land: true, why: "one file" })
    await tend.tick()
    await tend.store.actions.discard("THE-1", LANE_DRAFT)
    tend.report("sess-2", approved)
    await tend.tick()
    await tend.tick()
    expect(tend.leadMails().map(({ body }) => body.split("\n").slice(0, 2))).toEqual([[
      "Station trouble on THE-1 (Emit Deadline events, spec-review lane): the station could not take its worker's report.",
      "What failed: A spec review was filed for a spec that Tend no longer holds.",
    ]])
    expect(tend.row("THE-1")).toMatchObject({ question: null, questions: [] })
  })

  test("a builder's report the station cannot take keeps Start on the row while the trouble stands with the Backlog lead", async () => {
    const tend = await standing([{ id: "THE-1", title: "Emit Deadline events", status: "inProgress" }], { starting: "on" })
    await specced(tend, "THE-1")
    await tend.tick()
    const builder = tend.workersLaunch(delegated(tend)[0]!.handle)
    tend.report(builder, SPEC)
    await tend.tick()
    await tend.tick()
    expect(tend.leadMails()).toHaveLength(1)
    expect(tend.row("THE-1")).toMatchObject({ press: "start", headline: "station trouble · The worker's report cannot file spec from the start assignment. · with the Backlog lead", question: null })
  })

  test("a pass that hangs is let go past the deadline, and the Backlog lead hears of it once", async () => {
    const tend = await standing([{ id: "THE-1" }])
    tend.wait(5)
    const reached = Promise.withResolvers<void>()
    tend.onNextList(async () => {
      reached.resolve()
      await new Promise<void>(() => {})
    })
    void tend.store.tick()
    await reached.promise
    await tend.tick(11)
    await tend.tick(11)
    expect(tend.leadMails().map(({ body }) => body.split("\n")[0])).toEqual(["Station trouble on the Backlog station: a pass of the station hung."])
  })
})

describe("usage limits and give-ups", () => {
  const failuresOf = (tend: Tend, id: string) => tend.store.memoryOf(id).failures

  test("a worker a usage limit stops is not failing: the ticket is never given up however often the limit ends its turn, and after the reset the worker carries on and its spec lands", async () => {
    const tend = await standing([{ id: "THE-1" }], { speccing: "on" })
    await tend.tick()
    for (let limits = 1; limits <= 5; limits += 1) {
      tend.limitHits("sess-1")
      await tend.tick()
      await tend.tick()
    }
    expect(failuresOf(tend, "THE-1")).toEqual({})
    expect(tend.row("THE-1").headline).not.toContain("Failed")
    expect(tend.leadMails()).toEqual([])
    tend.limitResets("sess-1")
    await tend.tick()
    tend.report("sess-1", SPEC)
    await tend.tick()
    expect(commented(tend)).toEqual([{ kind: "commented", ticket: "THE-1", body: "the spec" }])
    expect(started(tend)).toHaveLength(1)
  })

  test("a worker that gave up is rested, and a reset that wakes it again counts no failure and mails no one", async () => {
    const tend = await standing([{ id: "THE-1" }], { speccing: "on" })
    await tend.tick()
    for (let failures = 1; failures <= 4; failures += 1) {
      tend.report("sess-1", { kind: "failed", reason: "no access" })
      await tend.tick()
    }
    expect(tend.row("THE-1")).toMatchObject({ press: "spec", headline: "Failed 4 times · no access", state: "needs" })
    expect(rested(tend)).toEqual(["sess-1"])
    const mails = tend.leadMails().length
    tend.wakes("sess-1")
    await tend.tick()
    tend.turnEnds("sess-1")
    await tend.tick()
    await tend.tick()
    expect(failuresOf(tend, "THE-1").spec?.count).toBe(4)
    expect(tend.leadMails()).toHaveLength(mails)
    expect(spoken(tend)).toHaveLength(3)
  })

  test("a spec review that gave up reads given up with its reason rather than reviewing, its reviewer rested, and Spec starts the ticket again", async () => {
    const tend = await standing([{ id: "THE-1", estimate: 3 }], { speccing: "on" })
    await tend.tick()
    tend.report("sess-1", SPEC)
    await tend.tick()
    for (let failures = 1; failures <= 4; failures += 1) {
      tend.report("sess-2", { kind: "failed", reason: "the review tool is down" })
      await tend.tick()
    }
    expect(tend.row("THE-1")).toMatchObject({ press: "spec", headline: "Failed 4 times · the review tool is down", state: "needs" })
    expect(rested(tend)).toEqual(["sess-2"])
    await tend.store.actions.spec("THE-1")
  })

  test("a ticket given up before Tend told usage limits apart, its worker's turns each ending with nothing changed, is cleared once: the review runs again and is filed", async () => {
    const tend = await standing([{ id: "THE-1", estimate: 3 }], { speccing: "on" })
    await tend.tick()
    tend.report("sess-1", SPEC)
    await tend.tick()
    for (let quietEnds = 1; quietEnds <= 3 && failuresOf(tend, "THE-1")["spec-review"]?.count !== 1; quietEnds += 1) {
      tend.wakes("sess-2")
      await tend.tick()
      tend.turnEnds("sess-2")
      await tend.tick()
      await tend.tick()
    }
    expect(failuresOf(tend, "THE-1")["spec-review"]).toMatchObject({ count: 1, why: "its turn ended with nothing changed after a reminder" })
    const saved = JSON.parse(tend.persisted()!) as { memories: Record<string, { failures: Record<string, Record<string, unknown>> }> }
    const { limitsKnown: _, ...legacy } = saved.memories["THE-1"]!.failures["spec-review"]!
    saved.memories["THE-1"]!.failures["spec-review"] = { ...legacy, count: 2, why: "its turn ended with nothing changed" }
    tend.onDisk(JSON.stringify(saved))
    const again = makeStore(tend.io)
    await again.load()
    await again.refresh()
    await again.tick()
    expect(again.memoryOf("THE-1").failures).toEqual({})
    const reviewer = again.memoryOf("THE-1").sessions["spec-review"]!.id
    tend.report(reviewer, { ...approved, assignmentId: again.memoryOf("THE-1").bindings["spec-review"]!.assignmentId })
    await again.tick()
    await again.tick()
    expect(commented(tend)).toEqual([{ kind: "commented", ticket: "THE-1", body: "the spec" }])
    await again.tick()
    expect(again.memoryOf("THE-1").failures).toEqual({})
  })

  test("a genuine give-up from before stays given up", async () => {
    const tend = await standing([{ id: "THE-1" }], { speccing: "on" })
    await tend.tick()
    for (let failures = 1; failures <= 4; failures += 1) {
      tend.report("sess-1", { kind: "failed", reason: "no access" })
      await tend.tick()
    }
    const saved = JSON.parse(tend.persisted()!) as { memories: Record<string, { failures: Record<string, Record<string, unknown>> }> }
    delete saved.memories["THE-1"]!.failures.spec!.limitsKnown
    tend.onDisk(JSON.stringify(saved))
    const again = makeStore(tend.io)
    await again.load()
    await again.refresh()
    await again.tick()
    expect(again.memoryOf("THE-1").failures.spec?.count).toBe(4)
  })

  test("a review its own worker files after the station gave up is kept on the ticket for Brian, marked so, and is no failure", async () => {
    const tend = await standing([{ id: "THE-1", estimate: 3 }], { speccing: "on" })
    await tend.tick()
    tend.report("sess-1", SPEC)
    await tend.tick()
    for (let failures = 1; failures <= 4; failures += 1) {
      tend.report("sess-2", { kind: "failed", reason: "the review tool is down" })
      await tend.tick()
    }
    expect(() => tend.store.validateReport("sess-2", approved)).toThrow()
    expect(await tend.store.keepLateReport("sess-2", approved)).toBe(true)
    const row = tend.row("THE-1")
    expect(row).toMatchObject({ press: "post", state: "needs" })
    expect(row.stacked).toMatchObject([{ kind: "comment", id: "THE-1", why: "filed after the station gave up", by: "spec-review" }])
    expect((row.stacked[0] as { text: string }).text).toContain(approved.why)
    tend.wakes("sess-2")
    await tend.tick()
    tend.turnEnds("sess-2")
    await tend.tick()
    await tend.tick()
    expect(failuresOf(tend, "THE-1")["spec-review"]?.count).toBe(4)
    expect(await tend.store.keepLateReport("sess-1", approved)).toBe(false)
  })
})
