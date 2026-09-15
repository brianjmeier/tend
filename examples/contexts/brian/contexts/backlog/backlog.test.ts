/**
 * What the Backlog does on its own as time passes, and what a press or a
 * worker's report leads to — over a Linear that answers tickets and takes
 * comments and updates, spec workers that start, speak and report, and a
 * Workers context that launches the builders it is asked for. Phrased over
 * the world, never over the lane store behind it: what Linear says, what
 * Tend remembers, what Brian sees, what happened.
 */

import { describe, expect, test } from "bun:test"

import type { Io } from "./lanes"
import type { Mode, Report, Session, SwitchName } from "./memory"
import { countOf, flatten, pageOf, PLATES } from "./page"
import type { Plate } from "./view"
import { DEFAULT_FILTER, type Patch, type Ticket } from "./sources/contract"
import { makeStore } from "./store"

const ME = "me"
const MINUTE_MS = 60_000
const HOUR_MS = 60 * MINUTE_MS
const NOW = Date.parse("2026-09-15T10:00:00Z")

type Given = Partial<Ticket> & { id: string }
type Happened =
  | { kind: "started"; ticket: string; session: string; goal: string; branch: string }
  | { kind: "delegated"; ticket: string; handle: string; goal: string; refs: { kind: string; id: string; url?: string }[] }
  | { kind: "spoken"; session: string; words: string }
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
  let listed = tickets.map(ticket)
  const happened: Happened[] = []
  const roster = new Map<string, Session>()
  const mailbox = new Map<string, Report[]>()
  let sessions = 0
  let builders = 0
  let file: string | null = null
  const io: Io = {
    settings: { me: ME, capacity: 10, statePath: "backlog.json", branch: "brian" },
    now: () => now,
    file: { read: async () => file, write: async (_path, text) => { file = text } },
    roster: async () => [...roster.values()],
    filter: () => DEFAULT_FILTER,
    tickets: {
      name: "Linear · THE",
      list: async () => listed,
      read: async (id) => { const found = listed.find((candidate) => candidate.id === id); if (found === undefined) throw new Error(`${id} is not on Linear.`); return found },
      search: async (words) => listed.filter((candidate) => candidate.text.includes(words)),
      facets: async () => ({ members: [], projects: [], cycles: [] }),
      create: async (draft) => { const id = `THE-${100 + listed.length}`; listed = [...listed, ticket({ id, ...draft, parent: draft.parent ?? null, priority: draft.priority ?? "none" })]; return id },
      comment: async (id, body) => { happened.push({ kind: "commented", ticket: id, body }); return `c${happened.length}` },
      update: async (id, patch) => {
        listed = listed.map((candidate) => (candidate.id === id ? { ...candidate, ...patch } : candidate))
        happened.push({ kind: "updated", ticket: id, patch })
      },
    },
    workers: {
      findOrCreate: async (remembered, input) => {
        if (remembered !== null && roster.has(remembered.id)) return { session: remembered, isNew: false }
        sessions += 1
        const session: Session = { id: `sess-${sessions}`, running: true, checkout: "", startedAt: now, lastActiveAt: now }
        roster.set(session.id, session)
        happened.push({ kind: "started", ticket: input.goal.match(/ticket (\S+):/)?.[1] ?? "?", session: session.id, goal: input.goal, branch: input.branch })
        return { session, isNew: true }
      },
      send: async (session, words) => {
        happened.push({ kind: "spoken", session: session.id, words })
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
    linearNow: (next: (Given & { hoursAgo?: number })[]) => { listed = next.map(ticket) },
    /** Someone commented: the ticket's text changes, nothing else. */
    linearComment: (id: string, words: string) => { listed = listed.map((candidate) => (candidate.id === id ? { ...candidate, text: `${candidate.text}\n\n${words}`, updatedAt: new Date(now).toISOString() } : candidate)) },
    wait: (minutes: number) => { now += minutes * MINUTE_MS },
    tick: async (minutes = 2) => { now += minutes * MINUTE_MS; await store.tick() },
    persisted: () => file,
  }
}

type Tend = Awaited<ReturnType<typeof standing>>
const started = (tend: Tend) => tend.happened.filter((event): event is Extract<Happened, { kind: "started" }> => event.kind === "started")
const delegated = (tend: Tend) => tend.happened.filter((event): event is Extract<Happened, { kind: "delegated" }> => event.kind === "delegated")
const spoken = (tend: Tend) => tend.happened.filter((event): event is Extract<Happened, { kind: "spoken" }> => event.kind === "spoken")
const commented = (tend: Tend) => tend.happened.filter((event) => event.kind === "commented")
const updated = (tend: Tend) => tend.happened.filter((event): event is Extract<Happened, { kind: "updated" }> => event.kind === "updated")

/** A ticket specced under auto: the spec posted, the worker gone quiet. */
const specced = async (tend: Tend, id: string) => {
  await tend.store.actions.setSwitch("speccing", "auto")
  await tend.tick()
  const session = started(tend).find((event) => event.ticket === id)!.session
  tend.report(session, { kind: "spec", body: "the spec", findings: [] })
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
    expect(tend.row("THE-2")).toMatchObject({ plate: "now", press: "start", headline: "Specced", isSpecced: true })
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

  test("a row carries the source's status, state, priority and parent, and the ticket's age since it last changed", async () => {
    const tend = await standing([{ id: "THE-1", status: "inReview", state: "In Review", priority: "high", parent: "THE-0", hoursAgo: 30 }])
    expect(tend.row("THE-1")).toMatchObject({ status: "inReview", state: "In Review", priority: "high", parent: "THE-0", headline: "No spec" })
    expect(tend.row("THE-1").ageHours).toBeCloseTo(30, 1)
  })
})

describe("speccing", () => {
  test("under off, nothing starts by itself; a press starts the spec worker on the ticket", async () => {
    const tend = await standing([{ id: "THE-1", title: "Accept net-new Deadline notifications" }])
    await tend.tick()
    expect(started(tend)).toEqual([])
    await tend.store.actions.spec("THE-1")
    expect(tend.row("THE-1")).toMatchObject({ press: "stop", headline: "Pending", pending: "spec" })
    await tend.tick()
    expect(started(tend)).toMatchObject([{ ticket: "THE-1", session: "sess-1", branch: "brian/the-1" }])
    expect(started(tend)[0]!.goal).toContain("Spec ticket THE-1: Accept net-new Deadline notifications.")
    expect(started(tend)[0]!.goal).toContain("waits for Brian as a draft")
    expect(tend.row("THE-1")).toMatchObject({ plate: "later", press: "stop", headline: "Speccing" })
  })

  test("under ask, the Backlog asks before starting: the row says Wants to spec, and Go starts the worker; its spec waits as a draft and Post puts it on the ticket, specced", async () => {
    const tend = await standing([{ id: "THE-1" }], { speccing: "ask" })
    await tend.tick()
    expect(started(tend)).toEqual([])
    expect(tend.row("THE-1")).toMatchObject({ press: "go", headline: "Wants to spec", wants: "spec" })
    await tend.store.actions.go("THE-1")
    await tend.tick()
    expect(started(tend)).toMatchObject([{ ticket: "THE-1", session: "sess-1" }])
    tend.report("sess-1", { kind: "spec", body: "What: …\nWhere: …", findings: ["duplicate of THE-9?"] })
    await tend.tick()
    expect(commented(tend)).toEqual([])
    expect(tend.row("THE-1")).toMatchObject({ press: "post", headline: "Spec drafted · 1 findings", headlineTone: "warn", isSpecced: false })
    await tend.store.actions.post("THE-1")
    expect(commented(tend)).toEqual([{ kind: "commented", ticket: "THE-1", body: "What: …\nWhere: …" }])
    expect(tend.row("THE-1")).toMatchObject({ headline: "Specced", isSpecced: true, wants: null })
    await tend.tick()
    expect(started(tend)).toHaveLength(1)
  })

  test("a proposal is one per ticket and withdrawn when the switch goes off", async () => {
    const tend = await standing([{ id: "THE-1" }], { speccing: "ask" })
    await tend.tick()
    await tend.tick()
    expect(tend.row("THE-1")).toMatchObject({ headline: "Wants to spec" })
    await tend.store.actions.setSwitch("speccing", "off")
    await tend.tick()
    expect(tend.row("THE-1")).toMatchObject({ headline: "No spec", press: "spec", wants: null })
  })

  test("under auto, the spec goes straight onto the ticket", async () => {
    const tend = await standing([{ id: "THE-1" }], { speccing: "auto" })
    await tend.tick()
    tend.report("sess-1", { kind: "spec", body: "the spec", findings: [] })
    await tend.tick()
    expect(commented(tend)).toEqual([{ kind: "commented", ticket: "THE-1", body: "the spec" }])
    expect(tend.row("THE-1")).toMatchObject({ headline: "Specced", isSpecced: true })
  })

  test("specced is durable: a new comment says changed since spec and never un-specs; a Spec press does, and wakes the spec worker with the words", async () => {
    const tend = await standing([{ id: "THE-1" }])
    await specced(tend, "THE-1")
    tend.linearComment("THE-1", "what about the API?")
    await tend.tick(5)
    expect(tend.row("THE-1")).toMatchObject({ headline: "Changed since spec", isSpecced: true, changedSinceSpec: true })
    await tend.store.actions.setSwitch("speccing", "auto")
    await tend.tick()
    expect(started(tend)).toHaveLength(1)
    expect(spoken(tend)).toEqual([])
    await tend.store.actions.spec("THE-1", "cover the API too")
    expect(tend.row("THE-1")).toMatchObject({ isSpecced: false })
    expect(spoken(tend).map((event) => event.session)).toEqual(["sess-1"])
    expect(spoken(tend)[0]!.words).toContain("cover the API too")
    await tend.tick()
    expect(started(tend)).toHaveLength(1)
    expect(tend.row("THE-1")).toMatchObject({ headline: "Speccing", isSpecced: false })
  })

  test("a spec worker that quits twice at the same text gives the ticket back to Brian; his press re-arms one try", async () => {
    const tend = await standing([{ id: "THE-1" }], { speccing: "auto" })
    await tend.tick()
    tend.report("sess-1", { kind: "failed", reason: "no access" })
    await tend.tick()
    expect(tend.row("THE-1")).toMatchObject({ press: "stop", headline: "Speccing" })
    tend.report("sess-1", { kind: "failed", reason: "still no access" })
    await tend.tick()
    expect(tend.row("THE-1")).toMatchObject({ press: "spec", headline: "Failed twice", headlineTone: "bad" })
    await tend.tick()
    expect(spoken(tend)).toHaveLength(1)
    await tend.store.actions.spec("THE-1")
    await tend.tick()
    expect(spoken(tend)).toHaveLength(2)
  })
})

describe("starting", () => {
  test("Start on auto requires a spec: an unspecced Now ticket is specced first, in auto whatever the speccing switch says, then a builder is asked of Workers with the ticket's ref", async () => {
    const tend = await standing([{ id: "THE-1", status: "inProgress", title: "Emit Deadline events" }], { starting: "auto" })
    await tend.tick()
    expect(started(tend)).toMatchObject([{ ticket: "THE-1", session: "sess-1" }])
    expect(started(tend)[0]!.goal).toContain("posted to the ticket as filed")
    expect(delegated(tend)).toEqual([])
    tend.report("sess-1", { kind: "spec", body: "the spec", findings: [] })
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
    const tend = await standing([{ id: "THE-1", status: "inProgress" }], { starting: "auto" })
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
    expect(tend.row("THE-1")).toMatchObject({ headline: "Specced", press: "start" })
  })

  test("under starting ask, a specced Now ticket says Wants to build, and Go asks Workers for the builder", async () => {
    const tend = await standing([{ id: "THE-1", status: "inProgress" }], { starting: "ask" })
    await specced(tend, "THE-1")
    await tend.tick()
    expect(delegated(tend)).toEqual([])
    expect(tend.row("THE-1")).toMatchObject({ press: "go", headline: "Wants to build", wants: "start" })
    await tend.store.actions.go("THE-1")
    await tend.tick()
    expect(delegated(tend)).toMatchObject([{ ticket: "THE-1" }])
    expect(tend.row("THE-1")).toMatchObject({ headline: "Building", wants: null })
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

  test("a builder's unclear sends the ticket back to Spec: no longer specced, the builder forgotten, and the spec worker woken with the questions under its mode", async () => {
    const tend = await standing([{ id: "THE-1", status: "inProgress" }], { starting: "auto" })
    await specced(tend, "THE-1")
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
    tend.report("sess-1", { kind: "spec", body: "the spec, with answers", findings: [] })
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
    const tend = await standing([{ id: "THE-1", status: "inProgress" }], { starting: "auto" })
    await specced(tend, "THE-1")
    await tend.tick()
    const builder = tend.workersLaunch(delegated(tend)[0]!.handle)
    tend.report(builder, { kind: "done", summary: "PR open", pr: "#12" })
    await tend.tick()
    tend.workersDismiss(builder)
    tend.linearComment("THE-1", "looks good")
    await tend.tick(5)
    expect(delegated(tend)).toHaveLength(1)
  })

  test("a parent with open sub-issues is startable like any ticket", async () => {
    const tend = await standing([{ id: "THE-1", status: "inProgress" }, { id: "THE-2", status: "inProgress", parent: "THE-1" }], { starting: "auto" })
    await specced(tend, "THE-1")
    await tend.tick()
    expect(delegated(tend)).toMatchObject([{ ticket: "THE-1" }])
  })

  test("a ticket that leaves Linear while workers are on it stays until they are settled: the spec worker is retired, the builder is only forgotten", async () => {
    const tend = await standing([{ id: "THE-1", status: "inProgress" }], { starting: "auto" })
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
    const tend = await standing([{ id: "THE-1" }], { speccing: "ask" })
    await tend.tick()
    await tend.store.actions.go("THE-1")
    await tend.tick()
    tend.report("sess-1", { kind: "spec", body: "the spec", findings: ["one"] })
    await tend.tick()
    const saved = JSON.parse(tend.persisted()!) as { version: number; switches: unknown; memories: Record<string, { draft: unknown; sessions: unknown }> }
    expect(saved.version).toBe(1)
    expect(saved.switches).toEqual({ speccing: "ask", starting: "off" })
    expect(saved.memories["THE-1"]!.draft).toMatchObject({ body: "the spec" })
    expect(saved.memories["THE-1"]!.sessions).toMatchObject({ spec: { id: "sess-1" } })
    expect(Object.keys(saved)).toEqual(["version", "switches", "memories"])
    const again = makeStore(tend.io)
    await again.load()
    expect(again.read().switches).toEqual({ speccing: "ask", starting: "off" })
    expect(again.read().subjects).toEqual([])
    expect(again.read().memories.get("THE-1")).toMatchObject({ draft: { body: "the spec" }, sessions: { spec: { id: "sess-1" } } })
  })
})
