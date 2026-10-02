/**
 * What the Backlog does on its own as time passes, and what a press or a
 * worker's report leads to — over a Linear that answers tickets and takes
 * comments and updates, spec workers that start, speak and report, and a
 * Workers station that launches the builders it is asked for. Phrased over
 * the world, never over the lane store behind it: what Linear says, what
 * Tend remembers, what Brian sees, what happened.
 */

import { describe, expect, test } from "bun:test"

import type { Io } from "./lanes"
import type { LedgerRecord } from "./lib/ledger"
import type { Mode, Report, Session, SwitchName } from "./memory"
import { countOf, flatten, pageOf, PLATES } from "./page"
import type { Plate } from "./view"
import { DEFAULT_FILTER, type Patch, type Ticket } from "./sources/contract"
import { LANDING_JUDGMENT } from "./lib/landing-judgment"
import { stampOf } from "./rules"
import { makeStore } from "./store"
import { stacksOf } from "./stacks"

const ME = "me"
const MINUTE_MS = 60_000
const HOUR_MS = 60 * MINUTE_MS
const NOW = Date.parse("2026-09-15T10:00:00Z")

type Given = Partial<Ticket> & { id: string }
type Happened =
  | { kind: "started"; ticket: string; session: string; goal: string; branch: string }
  | { kind: "delegated"; ticket: string; handle: string; goal: string; refs: { kind: string; id: string; url?: string }[] }
  | { kind: "spoken"; session: string; words: string; from: "station" | "user" | "agent" }
  | { kind: "stopped"; session: string }
  | { kind: "retired"; session: string }
  | { kind: "commented"; ticket: string; body: string }
  | { kind: "updated"; ticket: string; patch: Patch }

/** A ticket as Linear lists it, with its text as the title and body until the words say otherwise; `hoursAgo` is when it last changed. */
const ticket = (given: Given & { hoursAgo?: number }): Ticket => {
  const { hoursAgo = 1, ...rest } = given
  const title = rest.title ?? `Ticket ${rest.id}`
  const body = rest.body ?? ""
  return {
    title, body, text: `${title}\n\n${body}`, url: `https://linear.app/the/issue/${rest.id}`, project: null, parent: null, priority: "none", status: "backlog", state: "Backlog", cycle: null, blockedBy: [], assignee: ME,
    updatedAt: new Date(NOW - hoursAgo * HOUR_MS).toISOString(), isGone: false,
    ...rest,
  }
}

/** A Backlog standing over a fake Linear, fake spec workers and a fake Workers inbox, and every way to act on it. */
const standing = async (tickets: (Given & { hoursAgo?: number })[], switches: Partial<Record<SwitchName, Mode>> = {}) => {
  let now = NOW
  /** A comment lands on the ticket, oldest first, and the text is the title, the body and every comment, as the source composes it. */
  const commented = (candidate: Ticket, bodies: readonly string[]): Ticket => {
    const held = candidate.comments ?? []
    const comments = [...held, ...bodies.map((body, index) => ({ id: `c-${candidate.id}-${held.length + index + 1}`, body, at: new Date(now).toISOString() }))]
    return { ...candidate, comments, text: [candidate.title, candidate.body, ...comments.map((comment) => comment.body)].join("\n\n"), updatedAt: new Date(now).toISOString() }
  }
  /** What Tend commented on each ticket: the source shows it on every read, as Linear does. */
  const posted = new Map<string, string[]>()
  const withPosted = (candidate: Ticket): Ticket => {
    const bodies = (posted.get(candidate.id) ?? []).filter((body) => !(candidate.comments ?? []).some((comment) => comment.body === body))
    return bodies.length === 0 ? candidate : commented(candidate, bodies)
  }
  let listed = tickets.map(ticket)
  const happened: Happened[] = []
  const roster = new Map<string, Session>()
  const mailbox = new Map<string, Report[]>()
  let sessions = 0
  let builders = 0
  let file: string | null = null
  let reads = 0
  let daemonRefusal: string | null = null
  const ledger: LedgerRecord[] = []
  const io: Io = {
    settings: { me: ME, capacity: 10, statePath: "backlog.json", branch: "brian", team: "THE", workspaceRepo: "monorepo", productChannel: "product" },
    now: () => now,
    file: { read: async () => file, write: async (_path, text) => { file = text } },
    roster: async () => [...roster.values()],
    filter: () => DEFAULT_FILTER,
    asks: () => [],
    conversations: () => new Map(),
    stacks: stacksOf({}, async () => {}, () => now),
    ledger: { append: async (record) => { ledger.push(record) } },
    tickets: {
      name: "Linear · THE",
      list: async () => { reads += 1; return listed },
      read: async (id) => { const found = listed.find((candidate) => candidate.id === id); if (found === undefined) throw new Error(`${id} is not on Linear.`); return found },
      search: async (words) => listed.filter((candidate) => candidate.text.includes(words)),
      facets: async () => ({ members: [], projects: [], cycles: [] }),
      create: async (draft) => { const id = `THE-${100 + listed.length}`; listed = [...listed, ticket({ id, ...draft, parent: draft.parent ?? null, priority: draft.priority ?? "none" })]; return id },
      comment: async (id, body) => {
        happened.push({ kind: "commented", ticket: id, body })
        posted.set(id, [...(posted.get(id) ?? []), body])
        listed = listed.map(withPosted)
        return `c${happened.length}`
      },
      update: async (id, patch) => {
        listed = listed.map((candidate) => (candidate.id === id ? { ...candidate, ...patch } : candidate))
        happened.push({ kind: "updated", ticket: id, patch })
      },
      remove: async (id) => { listed = listed.filter((candidate) => candidate.id !== id) },
      unblock: async () => {},
      block: async () => {},
    },
    workers: {
      findOrCreate: async (remembered, input) => {
        if (remembered !== null && roster.has(remembered.id)) return { session: remembered, isNew: false }
        if (daemonRefusal !== null) throw new Error(daemonRefusal)
        sessions += 1
        const session: Session = { id: `sess-${sessions}`, running: true, checkout: "", startedAt: now, lastActiveAt: now }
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
    // A delegate request in Workers' inbox: it stands on the roster by its handle until Workers launches the builder and names its session.
    builders: {
      delegate: async ({ ticket: id, goal, refs }) => {
        builders += 1
        const handle = `start-${id.toLowerCase()}-${builders}`
        const session: Session = { id: handle, handle, running: true, checkout: "", startedAt: now, lastActiveAt: now }
        roster.set(handle, session)
        happened.push({ kind: "delegated", ticket: id, handle, goal, refs })
        return session
      },
    },
    reports: { take: async (session) => mailbox.get(session.id)?.shift() ?? null },
  }
  const store = makeStore(io)
  for (const [name, mode] of Object.entries(switches)) await store.actions.setSwitch(name as SwitchName, mode)
  await store.refresh()
  return {
    store, happened, io,
    /** What the ledger holds: every landing and hold the workers decided, in order. */
    ledger,
    /** How many times Linear has been listed. */
    reads: () => reads,
    row: (id: string) => {
      const row = store.rows().find((candidate) => candidate.id === id)
      if (row === undefined) throw new Error(`${id} is not on the page.`)
      return row
    },
    /** Which tickets each plate shows, in order — a sub-issue after its parent. */
    page: (): Record<Plate, string[]> => {
      const drawn = pageOf(store.rows())
      return Object.fromEntries(PLATES.map((plate) => [plate, flatten(drawn[plate]).map((row) => row.id)])) as Record<Plate, string[]>
    },
    report: (session: string, report: Report) => {
      mailbox.set(session, [...(mailbox.get(session) ?? []), report])
      const live = roster.get(session)
      if (live !== undefined) roster.set(session, { ...live, running: false })
    },
    /** Workers launched the builder it was asked for: the session now has a name, and the request's handle answers to it. */
    workersLaunch: (handle: string) => {
      const live = roster.get(handle)
      if (live === undefined) throw new Error(`No request ${handle} stands.`)
      roster.delete(handle)
      const id = `builder-${handle}`
      roster.set(id, { ...live, id })
      return id
    },
    workersDismiss: (session: string) => { roster.delete(session) },
    linearNow: (next: (Given & { hoursAgo?: number })[]) => { listed = next.map(ticket).map(withPosted) },
    /** Someone commented: the ticket's text changes, nothing else. */
    linearComment: (id: string, words: string) => { listed = listed.map((candidate) => (candidate.id === id ? commented(candidate, [words]) : candidate)) },
    wait: (minutes: number) => { now += minutes * MINUTE_MS },
    /** The daemon refuses every start until told otherwise: a full disk, a clone that will not come. */
    daemonRefusesStarts: (reason: string | null) => { daemonRefusal = reason },
    tick: async (minutes = 2) => { now += minutes * MINUTE_MS; await store.tick() },
    persisted: () => file,
    /** A state file from an earlier build, as it stands on disk before this Backlog loads. */
    onDisk: (text: string) => { file = text },
  }
}

type Tend = Awaited<ReturnType<typeof standing>>
const started = (tend: Tend) => tend.happened.filter((event): event is Extract<Happened, { kind: "started" }> => event.kind === "started")
const delegated = (tend: Tend) => tend.happened.filter((event): event is Extract<Happened, { kind: "delegated" }> => event.kind === "delegated")
const spoken = (tend: Tend) => tend.happened.filter((event): event is Extract<Happened, { kind: "spoken" }> => event.kind === "spoken")
const commented = (tend: Tend) => tend.happened.filter((event) => event.kind === "commented")
const updated = (tend: Tend) => tend.happened.filter((event): event is Extract<Happened, { kind: "updated" }> => event.kind === "updated")

/** A spec the worker lands: it goes onto the ticket. */
const SPEC: Report = { kind: "spec", body: "the spec", land: true, why: "the ticket names the file and the approach" }
/** A build the builder lands: the pull request is open. */
const DONE = (pr = "#12"): Report => ({ kind: "done", summary: "PR open", pr, why: "one file, tests green" })

/** A ticket specced with the switch on: the spec landed, the worker gone quiet. */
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
      { id: "THE-1", project: "Notifications" },
      { id: "THE-2", status: "inProgress" },
      { id: "THE-3", status: "inProgress", blockedBy: ["THE-2"] },
      { id: "THE-4", status: "inProgress", assignee: "someone-else" },
      { id: "THE-5", status: "prioritized" },
      { id: "THE-6", status: "triage" },
    ])
    expect(tend.row("THE-1")).toMatchObject({ plate: "later", press: "spec", headline: "No spec", project: "Notifications", isSpecced: false })
    expect(tend.row("THE-5")).toMatchObject({ plate: "next", press: "spec", headline: "No spec" })
    expect(tend.row("THE-6")).toMatchObject({ plate: "later" })
    for (const id of ["THE-2", "THE-3", "THE-4"]) await specced(tend, id)
    expect(tend.row("THE-2")).toMatchObject({ plate: "now", press: "start", headline: "Specced · the ticket names the file and the approach", isSpecced: true })
    expect(tend.row("THE-3")).toMatchObject({ plate: "now", press: null, headline: "Blocked by THE-2", headlineTone: "warn", whyNot: { start: ["blocked"] } })
    expect(tend.row("THE-4")).toMatchObject({ plate: "now", press: null, whyNot: { start: ["not yours"] } })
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
    expect(tend.row("THE-2")).toMatchObject({ headline: "Failed 4 times", state: "needs" })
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

  /* THE-4853: a spec landed by an earlier build, at the stamp of the text before its own comment — the file as it stands on disk, read by this build. */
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

  test("held writes stack on a ticket (DAY-03 ruling 2): a second waits beside the first, a spec the worker lands still lands, and each is posted or discarded by its own id", async () => {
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
    expect(spoken(tend).map((event) => event.session)).toEqual(["sess-1"])
    expect(spoken(tend)[0]!.words).toContain("cover the API too")
    await tend.tick()
    expect(started(tend)).toHaveLength(1)
    expect(tend.row("THE-1")).toMatchObject({ headline: "Speccing", isSpecced: false })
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
    expect(tend.row("THE-1")).toMatchObject({ press: "spec", headline: "Failed 4 times", headlineTone: "bad" })
    await tend.tick()
    expect(spoken(tend)).toHaveLength(3)
    await tend.store.actions.spec("THE-1")
    await tend.tick()
    expect(spoken(tend)).toHaveLength(4)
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

describe("starting", () => {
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
    await expect(tend.store.actions.start("THE-1")).rejects.toThrow("Cannot start THE-1: not yours")
    await expect(tend.store.actions.start("THE-2")).rejects.toThrow("Cannot start THE-2: blocked")
    expect(updated(tend)).toEqual([])
    expect(tend.row("THE-1")).toMatchObject({ plate: "next", pending: null })
    expect(tend.row("THE-2")).toMatchObject({ plate: "later", pending: null })
    await tend.tick()
    expect(delegated(tend)).toEqual([])
  })

  // The loop ticks every 30 seconds; Linear is read every minute at best. What Tend wrote between two reads is not in the listing yet.
  test("a press of Start that moved the ticket stands pending behind the read it quickened, and the builder is asked for once that read lands", async () => {
    const tend = await standing([{ id: "THE-1", status: "prioritized" }])
    await tend.store.actions.start("THE-1")
    expect(updated(tend)).toEqual([{ kind: "updated", ticket: "THE-1", patch: { status: "inProgress" } }])
    expect(tend.row("THE-1")).toMatchObject({ plate: "now", pending: "start", headline: "Pending start · the source has not caught up" })
    await tend.tick(0.5)
    expect(delegated(tend)).toMatchObject([{ ticket: "THE-1" }])
    expect(tend.row("THE-1")).toMatchObject({ headline: "Building", pending: null })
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
    await tend.tick(5)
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
    expect(tend.store.isRefreshDue()).toBe(true)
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
    expect(drawn.now.map((node) => node.row.id)).toEqual(["THE-3", "THE-2"])
    expect(drawn.now[0]!.children.map((node) => node.row.id)).toEqual(["THE-4"])
    expect(countOf(drawn.now)).toBe(3)
    expect(countOf(drawn.later)).toBe(2)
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

describe("what is remembered", () => {
  test("the switches and each ticket's memory survive a restart; the tickets themselves do not", async () => {
    const tend = await standing([{ id: "THE-1" }], { speccing: "on" })
    await tend.tick()
    tend.report("sess-1", { kind: "spec", body: "the spec", land: false, why: "it splits the ticket in two" })
    await tend.tick()
    const saved = JSON.parse(tend.persisted()!) as { version: number; switches: unknown; memories: Record<string, { draft: unknown; sessions: unknown }> }
    expect(saved.version).toBe(3)
    expect(saved.switches).toEqual({ speccing: "on", starting: "off" })
    expect(saved.memories["THE-1"]!.draft).toMatchObject({ body: "the spec" })
    expect(saved.memories["THE-1"]!.sessions).toMatchObject({ spec: { id: "sess-1" } })
    expect(Object.keys(saved)).toEqual(["version", "switches", "memories"])
    const again = makeStore(tend.io)
    await again.load()
    expect(again.read().switches).toEqual({ speccing: "on", starting: "off" })
    expect(again.read().subjects).toEqual([])
    expect(again.read().memories.get("THE-1")).toMatchObject({ draft: { body: "the spec" }, landing: { by: "spec", land: false }, sessions: { spec: { id: "sess-1" } } })
  })

  test("a file from before a builder's pull request was kept on the ticket reads back as it meant: specced and started stand, no pull request is remembered; its ask and auto switches read as on; a newer file is refused", async () => {
    const tend = await standing([{ id: "THE-1", status: "inProgress" }])
    tend.onDisk(JSON.stringify({ version: 1, switches: { speccing: "ask", starting: "auto" }, memories: { "THE-1": { sessions: {}, question: null, instruction: null, draft: null, handled: { spec: "abc123", start: "abc123" }, failedAt: null, retriedAt: null, mutedAt: null, pending: null, actionError: null, pressed: false, pressedFor: null, mode: "off", wants: null } } }))
    const again = makeStore(tend.io)
    await again.load()
    await again.refresh()
    expect(again.read().switches).toEqual({ speccing: "on", starting: "on" })
    expect(again.rows().find((row) => row.id === "THE-1")).toMatchObject({ isSpecced: true, refs: [], headline: "Changed since spec" })
    expect(again.memoryOf("THE-1")).toMatchObject({ handled: { spec: "abc123", start: "abc123" }, refs: [], landing: null })
    expect("wants" in again.memoryOf("THE-1")).toBe(false)
    tend.onDisk(JSON.stringify({ version: 4, switches: {}, memories: {} }))
    await expect(makeStore(tend.io).load()).rejects.toThrow("backlog.json is version 4; this build reads 3")
  })

  test("a backlog.json from the three-stop rail reads its switches as on or off, drops the proposal that waited for Go, and reads a spec that waited for Post as held with no reason — the row says Spec ready alone", async () => {
    const tend = await standing([{ id: "THE-1" }, { id: "THE-2" }])
    const resting = { sessions: {}, question: null, instruction: null, handled: {}, refs: [], acted: {}, actedAt: 0, failedAt: null, retriedAt: null, mutedAt: null, watch: null, pending: null, actionError: null, pressed: false, pressedFor: null, mode: "off" }
    tend.onDisk(JSON.stringify({ version: 2, switches: { speccing: "ask", starting: "off" }, memories: {
      "THE-1": { ...resting, draft: null, wants: "spec" },
      "THE-2": { ...resting, draft: { kind: "spec", body: "the spec", by: "spec" }, wants: null },
    } }))
    const again = makeStore(tend.io)
    await again.load()
    await again.refresh()
    expect(again.read().switches).toEqual({ speccing: "on", starting: "off" })
    expect(again.rows().find((row) => row.id === "THE-1")).toMatchObject({ headline: "No spec", press: "spec", landing: null })
    expect(again.memoryOf("THE-2").draft).toEqual({ kind: "spec", body: "the spec", by: "spec", land: false, why: "" })
    expect(again.rows().find((row) => row.id === "THE-2")).toMatchObject({ headline: "Spec ready", press: "post", landing: null })
  })
})
