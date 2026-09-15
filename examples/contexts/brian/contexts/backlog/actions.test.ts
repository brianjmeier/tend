/**
 * The agents' verbs over the world: what a worker is told back, what reached
 * Linear, what waits for Brian on the desk, what the row says. A spec worker
 * under a lane in ask proposes and Brian posts or discards; under auto its
 * writes land at once; Brian, PRs' babysitter and any session of no lane of
 * ours write straight through, whatever the switches say.
 */

import { describe, expect, test } from "bun:test"

import { comment, create, read, search, split, update, type Caller } from "./actions"
import type { Io } from "./lanes"
import type { Mode, Report, Session, SwitchName } from "./memory"
import { DEFAULT_FILTER, type Patch, type Ticket, type TicketComment } from "./sources/contract"
import { makeStore } from "./store"

const ME = "me"
const NOW = Date.parse("2026-09-15T10:00:00Z")
const MINUTE_MS = 60_000

type Given = Partial<Ticket> & { id: string }
type Happened =
  | { kind: "commented"; ticket: string; body: string }
  | { kind: "updated"; ticket: string; patch: Patch }
  | { kind: "created"; id: string; title: string; parent: string | null }

const ticket = (given: Given): Ticket => {
  const title = given.title ?? `Ticket ${given.id}`
  const body = given.body ?? ""
  return {
    title, body, text: `${title}\n\n${body}`, url: `https://linear.app/the/issue/${given.id}`, project: null, parent: null, priority: "none", status: "inProgress", state: "In Progress", cycle: null, blockedBy: [], assignee: ME,
    updatedAt: new Date(NOW - 60 * MINUTE_MS).toISOString(), isGone: false,
    ...given,
  }
}

/** A Backlog over a fake Linear and fake workers, with a spec worker started on a ticket the moment a test asks for one. */
const standing = async (tickets: Given[], switches: Partial<Record<SwitchName, Mode>> = {}, everywhere: Given[] = []) => {
  let now = NOW
  let listed = tickets.map(ticket)
  const happened: Happened[] = []
  const spoken: { session: string; words: string }[] = []
  const roster = new Map<string, Session>()
  const mailbox = new Map<string, Report[]>()
  let sessions = 0
  let file: string | null = null
  const io: Io = {
    settings: { me: ME, capacity: 10, statePath: "backlog.json", branch: "brian", team: "THE", workspaceRepo: "monorepo", productChannel: "product" },
    now: () => now,
    file: { read: async () => file, write: async (_path, text) => { file = text } },
    roster: async () => [...roster.values()],
    filter: () => DEFAULT_FILTER,
    asks: () => [],
    tickets: {
      name: "Linear · THE",
      list: async () => listed,
      read: async (id) => {
        const found = [...listed, ...everywhere.map(ticket)].find((candidate) => candidate.id === id)
        if (found === undefined) throw new Error(`${id} is not on Linear.`)
        return found
      },
      search: async (words) => [...listed, ...everywhere.map(ticket)].filter((candidate) => candidate.text.toLowerCase().includes(words.toLowerCase())),
      facets: async () => ({ members: [], projects: [], cycles: [] }),
      create: async (draft) => {
        const id = `THE-${100 + happened.filter((event) => event.kind === "created").length}`
        listed = [...listed, ticket({ id, title: draft.title, body: draft.body, parent: draft.parent ?? null, priority: draft.priority ?? "none", status: "backlog" })]
        happened.push({ kind: "created", id, title: draft.title, parent: draft.parent ?? null })
        return id
      },
      comment: async (id, body) => { happened.push({ kind: "commented", ticket: id, body }); return `c${happened.length}` },
      update: async (id, patch) => {
        listed = listed.map((candidate) => (candidate.id === id ? { ...candidate, ...patch } : candidate))
        happened.push({ kind: "updated", ticket: id, patch })
      },
    },
    workers: {
      findOrCreate: async (remembered) => {
        if (remembered !== null && roster.has(remembered.id)) return { session: remembered, isNew: false }
        sessions += 1
        const session: Session = { id: `sess-${sessions}`, running: true, checkout: "", startedAt: now, lastActiveAt: now }
        roster.set(session.id, session)
        return { session, isNew: true }
      },
      send: async (session, words) => { spoken.push({ session: session.id, words }) },
      stop: async (session) => { roster.delete(session.id) },
      retire: async (session) => { roster.delete(session.id) },
    },
    builders: {
      delegate: async ({ ticket: id }) => {
        const handle = `start-${id.toLowerCase()}`
        const session: Session = { id: handle, handle, running: true, checkout: "", startedAt: now, lastActiveAt: now }
        roster.set(handle, session)
        return session
      },
    },
    reports: { take: async (session) => mailbox.get(session.id)?.shift() ?? null },
  }
  const store = makeStore(io)
  for (const [name, mode] of Object.entries(switches)) await store.actions.setSwitch(name as SwitchName, mode)
  await store.refresh()
  const world = { store, io }
  const tick = async (minutes = 2) => { now += minutes * MINUTE_MS; await store.tick() }
  const row = (id: string) => {
    const found = store.rows().find((candidate) => candidate.id === id)
    if (found === undefined) throw new Error(`${id} is not on the page.`)
    return found
  }
  return {
    world, happened, spoken, tick, row,
    /** The worker ended its turn, as the brief tells it to after proposing. */
    rests: (caller: Caller) => {
      if (caller.kind !== "agent") return
      const live = roster.get(caller.sessionId)
      if (live !== undefined) roster.set(caller.sessionId, { ...live, running: false })
    },
    /** The spec worker on the ticket, started through the lane under its mode (Go under ask). */
    specWorker: async (id: string): Promise<Caller> => {
      await tick()
      if (store.memoryOf(id).wants === "spec") await store.actions.go(id)
      await tick()
      const session = store.memoryOf(id).sessions.spec
      if (session === undefined) throw new Error(`No spec worker on ${id}.`)
      return { kind: "agent", sessionId: session.id }
    },
    /** The builder Workers launched for the ticket: Brian's press of Start under ask, the lane's own start under auto once the ticket is specced. */
    builder: async (id: string): Promise<Caller> => {
      if (store.read().switches.starting === "auto") {
        await tick()
        const spec = store.memoryOf(id).sessions.spec
        if (spec === undefined) throw new Error(`No spec worker on ${id}.`)
        mailbox.set(spec.id, [{ kind: "spec", body: "the spec" }])
        roster.set(spec.id, { ...spec, running: false })
      } else await store.actions.start(id)
      await tick()
      // The posted spec is an act on the ticket: Start waits for the read that follows.
      await tick()
      const session = store.memoryOf(id).sessions.start
      if (session === undefined) throw new Error(`No builder on ${id}.`)
      const named = `builder-${session.id}`
      roster.delete(session.id)
      roster.set(named, { ...session, id: named })
      await tick()
      return { kind: "agent", sessionId: named }
    },
    report: (caller: Caller, report: Report) => {
      if (caller.kind !== "agent") throw new Error("Only a worker reports.")
      mailbox.set(caller.sessionId, [...(mailbox.get(caller.sessionId) ?? []), report])
      const live = roster.get(caller.sessionId)
      if (live !== undefined) roster.set(caller.sessionId, { ...live, running: false })
    },
    linearComments: (id: string, comments: TicketComment[]) => { listed = listed.map((candidate) => (candidate.id === id ? { ...candidate, comments } : candidate)) },
    post: (id: string) => store.actions.post(id),
    discard: (id: string) => store.actions.discard(id),
  }
}

const BRIAN: Caller = { kind: "user" }
const BABYSITTER: Caller = { kind: "agent", sessionId: "sess-prs-babysitter" }

const commented = (tend: Awaited<ReturnType<typeof standing>>) => tend.happened.filter((event): event is Extract<Happened, { kind: "commented" }> => event.kind === "commented")
const updated = (tend: Awaited<ReturnType<typeof standing>>) => tend.happened.filter((event): event is Extract<Happened, { kind: "updated" }> => event.kind === "updated")
const created = (tend: Awaited<ReturnType<typeof standing>>) => tend.happened.filter((event): event is Extract<Happened, { kind: "created" }> => event.kind === "created")

describe("read and search", () => {
  test("a worker reads the ticket with its comments, children and blockers, and what Tend remembers of it", async () => {
    const tend = await standing([
      { id: "THE-1", title: "Emit Deadline events", body: "When a deadline lands…", comments: [{ id: "c1", body: "Also the reminder?", at: "2026-09-15T09:00:00Z" }], blockedBy: ["THE-7"] },
      { id: "THE-2", parent: "THE-1" },
    ], { speccing: "auto" })
    const worker = await tend.specWorker("THE-1")
    tend.report(worker, { kind: "spec", body: "the spec" })
    await tend.tick()
    const seen = await read(tend.world, "THE-1")
    expect(seen.ticket).toMatchObject({ id: "THE-1", title: "Emit Deadline events", body: "When a deadline lands…", status: "inProgress", assignee: "me", blockedBy: ["THE-7"], children: ["THE-2"], comments: [{ id: "c1", body: "Also the reminder?" }] })
    expect(seen.tend).toMatchObject({ specced: true, changedSinceSpec: false, proposal: null, wants: null, muted: false, sessions: { spec: { id: worker.kind === "agent" ? worker.sessionId : "", running: false } } })
  })

  test("a ticket the page does not list is read from the source alone, with nothing remembered", async () => {
    const tend = await standing([{ id: "THE-1" }], {}, [{ id: "THE-9", title: "Old duplicate", status: "done" }])
    const seen = await read(tend.world, "THE-9")
    expect(seen.ticket).toMatchObject({ id: "THE-9", title: "Old duplicate", status: "done", children: [] })
    expect(seen.tend).toMatchObject({ specced: false, proposal: null, sessions: {} })
    await expect(read(tend.world, "THE-404")).rejects.toThrow("THE-404 is not on Linear.")
  })

  test("search covers every state and answers compact rows — a duplicate is usually Done", async () => {
    const tend = await standing([{ id: "THE-1", title: "Emit Deadline events" }], {}, [{ id: "THE-9", title: "Deadline events, emitted", status: "done", state: "Done" }])
    expect(await search(tend.world, "deadline")).toEqual([
      expect.objectContaining({ id: "THE-1", status: "inProgress" }),
      expect.objectContaining({ id: "THE-9", status: "done", state: "Done", url: "https://linear.app/the/issue/THE-9" }),
    ])
    await expect(search(tend.world, "  ")).rejects.toThrow("Search with some words.")
  })
})

describe("a spec worker under ask", () => {
  test("its comment waits for Brian as the ticket's one proposal; a second write is refused with guidance; Post lands it on Linear; the worker is told what happened", async () => {
    const tend = await standing([{ id: "THE-1" }, { id: "THE-9", status: "done" }], { speccing: "ask" })
    const worker = await tend.specWorker("THE-1")
    const told = await comment(tend.world, worker, "THE-9", "Duplicate of THE-1 — closing there.")
    expect(told).toEqual({ waits: true, words: "Proposed on THE-1: it waits for Brian on the desk, who posts or discards it. End your turn." })
    expect(commented(tend)).toEqual([])
    expect(tend.row("THE-1")).toMatchObject({ press: "post", headline: "Proposes a comment", headlineTone: "warn", draft: { kind: "comment", id: "THE-9", text: "Duplicate of THE-1 — closing there.", by: "spec" } })
    await expect(update(tend.world, worker, "THE-1", { priority: "high" })).rejects.toThrow("A proposal (comment) already waits on THE-1; Brian posts or discards it first.")
    tend.rests(worker)
    await tend.tick()
    expect(tend.row("THE-1")).toMatchObject({ press: "post", headline: "Proposes a comment" })
    await tend.post("THE-1")
    expect(commented(tend)).toEqual([{ kind: "commented", ticket: "THE-9", body: "Duplicate of THE-1 — closing there." }])
    expect(tend.row("THE-1")).toMatchObject({ draft: null, isSpecced: false })
    /* The worker hears what became of it, and goes on. */
    expect(tend.spoken.at(-1)).toEqual({ session: (worker as { sessionId: string }).sessionId, words: "Brian posted your comment on THE-1; it is on Linear · THE now." })
  })

  test("its update waits as a proposal Brian may discard, and Linear never hears of it", async () => {
    const tend = await standing([{ id: "THE-1" }], { speccing: "ask" })
    const worker = await tend.specWorker("THE-1")
    expect(await update(tend.world, worker, "THE-1", { priority: "urgent", title: "Emit Deadline events (renamed)" })).toMatchObject({ waits: true })
    expect(tend.row("THE-1")).toMatchObject({ press: "post", headline: "Proposes an update to THE-1", priority: "none" })
    tend.rests(worker)
    await tend.discard("THE-1")
    expect(updated(tend)).toEqual([])
    expect(tend.row("THE-1")).toMatchObject({ draft: null, priority: "none" })
    expect(tend.spoken.at(-1)).toEqual({ session: (worker as { sessionId: string }).sessionId, words: "Brian discarded your update on THE-1." })
  })

  test("its split waits as one proposal of several tickets; Post creates them under the parent, assigned to Brian, and the page lists them", async () => {
    const tend = await standing([{ id: "THE-1" }], { speccing: "ask" })
    const worker = await tend.specWorker("THE-1")
    expect(await split(tend.world, worker, "THE-1", [{ title: "Emit the event" }, { title: "Deliver the notification", body: "Second PR." }])).toMatchObject({ waits: true })
    expect(tend.row("THE-1")).toMatchObject({ headline: "Proposes 2 tickets", press: "post" })
    expect(created(tend)).toEqual([])
    await tend.post("THE-1")
    expect(created(tend)).toEqual([{ kind: "created", id: "THE-100", title: "Emit the event", parent: "THE-1" }, { kind: "created", id: "THE-101", title: "Deliver the notification", parent: "THE-1" }])
    await tend.tick()
    expect(tend.row("THE-100")).toMatchObject({ parent: "THE-1", plate: "later" })
    await expect(split(tend.world, worker, "THE-1", [])).rejects.toThrow("at least one sub-issue")
  })

  test("a create proposes a ticket; a title is required", async () => {
    const tend = await standing([{ id: "THE-1" }], { speccing: "ask" })
    const worker = await tend.specWorker("THE-1")
    expect(await create(tend.world, worker, { title: "Reminder deadlines", priority: "low" })).toMatchObject({ waits: true })
    expect(tend.row("THE-1")).toMatchObject({ headline: "Proposes a ticket", draft: { kind: "create", tickets: [{ title: "Reminder deadlines", body: "", priority: "low" }] } })
    await expect(create(tend.world, worker, { title: " " })).rejects.toThrow("A ticket's title needs some words.")
  })
})

describe("a spec worker under auto", () => {
  test("its writes land on Linear at once, and the worker hears what landed", async () => {
    const tend = await standing([{ id: "THE-1" }], { speccing: "auto" })
    const worker = await tend.specWorker("THE-1")
    expect(await comment(tend.world, worker, "THE-1", "Linked the Slack thread: https://slack/…")).toEqual({ waits: false, result: { commentId: "c1" } })
    expect(await update(tend.world, worker, "THE-1", { priority: "high" })).toEqual({ waits: false, result: { updated: { priority: "high" } } })
    expect(await create(tend.world, worker, { title: "Reminder deadlines" })).toEqual({ waits: false, result: { ids: ["THE-100"] } })
    expect(commented(tend)).toEqual([{ kind: "commented", ticket: "THE-1", body: "Linked the Slack thread: https://slack/…" }])
    expect(tend.row("THE-1")).toMatchObject({ priority: "high", draft: null })
  })
})

describe("a builder", () => {
  test("under starting ask its comment waits on its ticket as a proposal; under auto it lands", async () => {
    const asked = await standing([{ id: "THE-1" }], { starting: "ask" })
    const builder = await asked.builder("THE-1")
    expect(await comment(asked.world, builder, "THE-1", "Taking the queue approach.")).toMatchObject({ waits: true, words: expect.stringContaining("Proposed on THE-1") })
    expect(asked.row("THE-1")).toMatchObject({ headline: "Proposes a comment" })
    expect(commented(asked)).toEqual([])

    const auto = await standing([{ id: "THE-1" }], { starting: "auto" })
    const second = await auto.builder("THE-1")
    expect(await comment(auto.world, second, "THE-1", "Taking the queue approach.")).toMatchObject({ waits: false })
    expect(commented(auto).at(-1)).toEqual({ kind: "commented", ticket: "THE-1", body: "Taking the queue approach." })
  })
})

describe("everyone else writes straight through", () => {
  test("PRs' babysitter marks the ticket done on merge whatever the switches say; the row moves with it", async () => {
    const tend = await standing([{ id: "THE-1" }], { speccing: "ask", starting: "ask" })
    expect(await update(tend.world, BABYSITTER, "THE-1", { status: "done" })).toEqual({ waits: false, result: { updated: { status: "done" } } })
    expect(updated(tend)).toEqual([{ kind: "updated", ticket: "THE-1", patch: { status: "done" } }])
    expect(tend.row("THE-1")).toMatchObject({ status: "done", draft: null })
  })

  test("Brian's update — a drag between plates, the priority menu, an assignee, a parent — writes at once; an empty string clears; a bad field is refused by name; an empty patch is refused", async () => {
    const tend = await standing([{ id: "THE-1" }, { id: "THE-2" }], { speccing: "ask" })
    await update(tend.world, BRIAN, "THE-1", { status: "prioritized", priority: "medium" })
    await update(tend.world, BRIAN, "THE-2", { assignee: "", parent: "THE-1" })
    await update(tend.world, BRIAN, "THE-2", { parent: "" })
    expect(updated(tend)).toEqual([
      { kind: "updated", ticket: "THE-1", patch: { status: "prioritized", priority: "medium" } },
      { kind: "updated", ticket: "THE-2", patch: { assignee: null, parent: "THE-1" } },
      { kind: "updated", ticket: "THE-2", patch: { parent: null } },
    ])
    expect(tend.row("THE-1")).toMatchObject({ plate: "next", priority: "medium" })
    await expect(update(tend.world, BRIAN, "THE-1", { status: "soon" })).rejects.toThrow('The status is one of triage, backlog, prioritized, inProgress, inReview, done, not "soon".')
    await expect(update(tend.world, BRIAN, "THE-1", { priority: "top" })).rejects.toThrow("The priority is one of urgent, high, medium, low, none")
    await expect(update(tend.world, BRIAN, "THE-1", {})).rejects.toThrow("An update changes at least one of")
    await expect(update(tend.world, BRIAN, "THE-1", { title: " " })).rejects.toThrow("The title needs some words.")
  })
})
