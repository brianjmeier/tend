import { stationIoFixture } from "../../testing/station-io";
/**
 * The Backlog station as the daemon drives it — through `actions.<name>.run`
 * with the testing kit's sessions and an explicit caller — over a fake
 * Linear, a private state root and the daemon's requests. What is proven: who may
 * call what; a worker's report is filed and a person's refused; Brian's
 * update writes to the source and the draw shows it; the saved filter is a
 * file of its own that the draw reads back; a session's ask goes onto the
 * ticket as a comment and the next comment answers it as mail; the spec
 * session is spawned wearing its ticket; a row says when it needs Brian;
 * a spec conversation opens with him on New ticket, Spec with me or another
 * station's file-and-spec, reads the shared checkout, and writes the ticket
 * and its spec in one step.
 */

import { afterEach, expect, test } from "bun:test"
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { readFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { ActionProps, Tend } from "tend"
import { conversationTestKit, requestTestKit } from "tend/testing"

import { createBacklogStation, type BacklogDraw } from "./station"
import type { ManagedWorkspaces } from "./lib/managed-workspaces"
import type { WorkerCard } from "./lib/worker-delegation"
import { createWorkflowProfile } from "./lib/workflow-profile"
import { EXAMPLE_WORKFLOW_SETTINGS } from "../../example-settings"
import { answerCarried, legacyQueue } from "./lib/legacy-requests"
import { FILE_AND_SPEC, FILE_TICKET, NO_ITEMS, readItems, REBLOCK, RESOLVE_NAME, UNBLOCK, WITHDRAW_TICKET } from "./lib/published-items"
import { PREPARE_REFINEMENT, PROPOSE_ACTION_POINTS, readRefinement, refinementPath } from "./lib/refinement-items"
import type { SharedCheckouts } from "./lib/shared-checkout"
import { APPLY_REPORT } from "./report-apply"
import { DEFAULT_FILTER, type Patch, type Ticket, type TicketComment } from "./sources/contract"

const garbage: string[] = []
afterEach(() => {
  for (const path of garbage.splice(0)) rmSync(path, { recursive: true, force: true })
})
const temp = (prefix: string): string => {
  const path = realpathSync(mkdtempSync(join(tmpdir(), prefix)))
  garbage.push(path)
  return path
}

const NOW = Date.parse("2026-09-15T10:00:00Z")

const ticket = (given: Partial<Ticket> & { id: string }): Ticket => ({
  title: `Ticket ${given.id}`, body: "", text: `Ticket ${given.id}`, url: `https://linear.app/the/issue/${given.id}`, project: "Deadlines", parent: null, priority: "none", status: "inProgress", state: "In Progress", cycle: 42, blockedBy: [], assignee: "me",
  updatedAt: new Date(NOW - 3_600_000).toISOString(), isGone: false,
  ...given,
})

const CHECKOUT = "/state/tend/backlog/checkouts/monorepo"

const fixture = async (tickets: (Partial<Ticket> & { id: string })[] = [{ id: "THE-1", title: "Emit Deadline events" }], source: { create?: () => Promise<string> } = {}, reading: { checkout: string | null } = { checkout: CHECKOUT }) => {
  const state = temp("tend-backlog-state-")
  let clock = NOW
  let listed = tickets.map(ticket)
  const happened: ({ kind: "commented"; ticket: string; body: string } | { kind: "updated"; ticket: string; patch: Patch } | { kind: "removed"; ticket: string } | { kind: "unblocked" | "blocked"; ticket: string; blockedBy: string })[] = []
  const profile = createWorkflowProfile(EXAMPLE_WORKFLOW_SETTINGS, stationIoFixture().io)
  /* A spec session's checkout, named and never cloned: the spawn is what is proven. */
  const workspaces: ManagedWorkspaces = { prepare: async ({ slot, repository, branch }) => ({ slot, repository, branch: branch ?? "main", checkout: `/work/${slot}`, head: "0000000", created: false }), remove: async () => {}, list: async () => [], pruneSpares: async () => {} }
  /* The shared checkout, named and never cloned: which repository each conversation asked for, and whether the tick warmed it. */
  const readied: string[] = []
  const warmed: string[] = []
  const checkouts: SharedCheckouts = { ready: async (repository) => { readied.push(repository); return reading.checkout }, warm: async (repository) => { warmed.push(repository) }, settled: async () => {} }
  const station = createBacklogStation(profile, { me: "me", capacity: 5, statePath: join(state, "tend", "backlog", "backlog.json"), branch: "brian", team: "THE", workspaceRepo: "monorepo", productChannel: "product" }, {
    now: () => clock,
    environment: { XDG_STATE_HOME: state },
    workers: { workspacesFor: () => workspaces },
    checkouts,
    tickets: () => ({
      name: "Linear · THE",
      list: async () => listed,
      read: async (id) => listed.find((candidate) => candidate.id === id)!,
      search: async (words) => listed.filter((candidate) => candidate.text.includes(words)),
      facets: async () => ({ members: [{ id: "u-me", name: "Brian", isMe: true }, { id: "u-alan", name: "Alan", isMe: false }], projects: [{ id: "p1", name: "Deadlines" }], cycles: [{ number: 42, name: "Cycle 42", startsAt: "2026-09-08", endsAt: "2026-09-21", isCurrent: true, isNext: false, isPrevious: false }] }),
      comment: async (id, body) => {
        happened.push({ kind: "commented", ticket: id, body })
        const comment: TicketComment = { id: `c${happened.length}`, body, at: new Date(clock).toISOString() }
        listed = listed.map((candidate) => (candidate.id === id ? { ...candidate, text: `${candidate.text}\n\n${body}`, comments: [...(candidate.comments ?? []), comment] } : candidate))
        return comment.id
      },
      create: source.create ?? (async () => "THE-100"),
      update: async (id, patch) => { listed = listed.map((candidate) => (candidate.id === id ? { ...candidate, ...patch } : candidate)); happened.push({ kind: "updated", ticket: id, patch }) },
      remove: async (id) => { listed = listed.filter((candidate) => candidate.id !== id); happened.push({ kind: "removed", ticket: id }) },
      unblock: async (id, blockedBy) => { happened.push({ kind: "unblocked", ticket: id, blockedBy }) },
      block: async (id, blockedBy) => { happened.push({ kind: "blocked", ticket: id, blockedBy }) },
    }),
  })
  const kit = conversationTestKit()
  /* The daemon's requests, under its own rules: what another station asks Backlog. */
  const requests = requestTestKit({ stations: ["backlog", "day", "workers"] })
  const draws: BacklogDraw[] = []
  const mail: { id: string; body: string }[] = []
  const archived: string[] = []
  const tend = {
    draw: async (draw: BacklogDraw) => { draws.push(draw) },
    manage: () => ({ retire: async () => {} }),
    requests: requests.handle("backlog"),
    sessions: {
      ...kit.sessions,
      send: async (input: { id: string; body: string }) => { kit.get(input.id); mail.push(input) },
      /* Archived: off the board, recorded. */
      archive: async (id: string) => { archived.push(id); await kit.sessions.archive(id) },
      /* Where a session stands: on the board while the kit lists it. */
      await: async ({ session }: { session: { id: string } }) => (kit.props().some((standing) => standing.id === session.id) ? { kind: "timeout" } : { kind: "session", state: "gone" }),
    },
  } as unknown as Tend<BacklogDraw, WorkerCard>
  const machine = "brian@dev.internal"
  const ctx = (caller: ActionProps["caller"]): ActionProps => ({ machine, id: "backlog", title: "Backlog", sessions: kit.props().map((session) => ({ ...session, machine })), ...requests.props("backlog"), fallback: null, caller })
  const invoke = (name: string, input: object, caller: ActionProps["caller"] = { kind: "user" }) => {
    const action = station.actions?.[name]
    if (action === undefined) throw new Error(`No action ${name}`)
    return Promise.resolve(action.run(tend, input as never, ctx(caller)))
  }
  const loop = () => station.loop!.run(tend, ctx({ kind: "user" }))
  const worker = await kit.sessions.spawn({ displayName: "worker:spc · Spec THE-1", conversation: {} })
  return {
    station, kit, requests, draws, mail, happened, archived, invoke, loop, worker, state, workspaces, readied, warmed,
    linearAdd: (given: Partial<Ticket> & { id: string }) => { listed = [...listed, ticket(given)] },
    linearComments: (id: string, comments: TicketComment[]) => { listed = listed.map((candidate) => (candidate.id === id ? { ...candidate, comments } : candidate)) },
    linearText: (id: string, text: string) => { listed = listed.map((candidate) => (candidate.id === id ? { ...candidate, text } : candidate)) },
    pass: (minutes: number) => { clock += minutes * 60_000 },
    lastDraw: () => draws.at(-1)!,
  }
}

test("who may call what: Brian's presses are his; every verb an agent uses — read, search, comment, create, split, update, report, ask — reaches a builder that is Workers' session; every verb an agent can be granted wears a title (DAY-05 answer 5)", async () => {
  const f = await fixture()
  const actions = f.station.actions ?? {}
  const accessOf = (names: string[]) => names.map((name) => actions[name]?.access ?? "missing")
  expect(accessOf(["spec", "start", "open", "post", "keep", "discard", "stop", "notNow", "unmute", "setSwitch", "filters", "saveFilters", "resetFilters", "refresh", "answer"])).toEqual(Array(15).fill("user"))
  expect(Object.fromEntries(["read", "search", "comment", "create", "split", "update", "report", "ask"].map((name) => [name, actions[name]?.access ?? "missing"]))).toEqual({ read: "all", search: "all", comment: "all", create: "all", split: "all", update: "all", report: "all", ask: "all" })
  expect(Object.entries(actions).filter(([, action]) => (action.access === "all" || action.delegable === true) && action.title === undefined).map(([name]) => name)).toEqual([])
  expect(f.station.id).toBe("backlog")
  expect(f.station.machine.transport).toBe("ssh")
})

test("a worker's report is filed for the next tick; a person's is refused; a report missing its field is refused by name", async () => {
  const f = await fixture()
  expect(await f.invoke("report", { kind: "spec", body: "## What…", land: true, why: "the ticket names the file" }, { kind: "agent", sessionId: f.worker.id })).toEqual({ accepted: true })
  await expect(f.invoke("report", { kind: "spec", body: "## What…", land: true, why: "the ticket names the file" })).rejects.toThrow("Only a worker files a report.")
  await expect(f.invoke("report", { kind: "done" }, { kind: "agent", sessionId: f.worker.id })).rejects.toThrow("needs `summary`")
  await expect(f.invoke("report", { kind: "spec", body: "## What…" }, { kind: "agent", sessionId: f.worker.id })).rejects.toThrow("needs `land`")
  await expect(f.invoke("report", { kind: "unclear", questions: [] }, { kind: "agent", sessionId: f.worker.id })).rejects.toThrow("needs `questions`")
})

test("the loop reads the source and draws the page: rows on their plates, the switches, the source's name, the filter with its choices, the read's age", async () => {
  const f = await fixture([{ id: "THE-1", title: "Emit Deadline events" }, { id: "THE-2", status: "prioritized" }])
  await f.loop()
  const drawn = f.lastDraw()
  expect(drawn.rows.map((row) => [row.id, row.plate, row.headline, row.project])).toEqual([["THE-1", "now", "No spec", "Deadlines"], ["THE-2", "next", "No spec", "Deadlines"]])
  expect(drawn.rows[0]).toMatchObject({ refs: [], ask: null, wait: null })
  expect(drawn.switches).toEqual({ speccing: "off", starting: "off" })
  expect(drawn.sources).toEqual(["Linear · THE"])
  expect(drawn.filter).toEqual({
    current: [{ assignee: "me", status: ["triage", "backlog", "prioritized", "inProgress", "inReview"] }, { cycle: "current", status: ["triage", "backlog", "prioritized", "inProgress", "inReview"] }],
    saved: [{ assignee: "me", status: ["triage", "backlog", "prioritized", "inProgress", "inReview"] }, { cycle: "current", status: ["triage", "backlog", "prioritized", "inProgress", "inReview"] }],
    isDefault: true,
    choices: { assignees: [{ id: "u-alan", name: "Alan" }], cycles: [{ number: 42, starts: "2026-09-08", ends: "2026-09-21", relative: "current" }], projects: ["Deadlines"] },
    listed: 2,
    cost: null,
  })
  expect(drawn.readAge).toBe(0)
})

test("Brian's update writes to the source and the draw shows the row where it landed; a lane's switch is drawn as set", async () => {
  const f = await fixture()
  await f.loop()
  expect(await f.invoke("update", { id: "THE-1", patch: { status: "prioritized", priority: "high" } })).toEqual({ waits: false, result: { updated: { status: "prioritized", priority: "high" } } })
  expect(f.happened).toEqual([{ kind: "updated", ticket: "THE-1", patch: { status: "prioritized", priority: "high" } }])
  expect(f.lastDraw().rows[0]).toMatchObject({ id: "THE-1", plate: "next", priority: "high" })
  await expect(f.invoke("update", { id: "THE-1", patch: {} })).rejects.toThrow("An update changes at least one of")
  await f.invoke("setSwitch", { name: "speccing", mode: "on" })
  expect(f.lastDraw().switches).toEqual({ speccing: "on", starting: "off" })
})

test("the saved filter is a file of its own beside the memories: a selection reads back edited, Save makes it the default, Reset returns to it", async () => {
  const f = await fixture()
  await f.loop()
  await f.invoke("filters", { clauses: [{ assignee: "u-alan", cycle: "42", status: ["inProgress"], project: "Deadlines" }] })
  expect(f.lastDraw().filter).toMatchObject({ current: [{ assignee: "u-alan", cycle: "42", status: ["inProgress"], project: "Deadlines" }], isDefault: false })
  expect(f.lastDraw().filter.saved).toHaveLength(2)
  /* Another Backlog over the same state root reads the same selection: the file is the memory. */
  const again = createBacklogStation(createWorkflowProfile(EXAMPLE_WORKFLOW_SETTINGS, stationIoFixture().io), { me: "me", capacity: 5, statePath: join(f.state, "tend", "backlog", "backlog.json"), branch: "brian", team: "THE", workspaceRepo: "monorepo", productChannel: "product" }, { environment: { XDG_STATE_HOME: f.state }, now: () => NOW, tickets: () => ({ name: "L", list: async () => [], read: async () => { throw new Error("none") }, search: async () => [], facets: async () => ({ members: [], projects: [], cycles: [] }), comment: async () => "c", create: async () => "x", update: async () => {}, remove: async () => {}, unblock: async () => {}, block: async () => {} }) })
  const draws: BacklogDraw[] = []
  await again.loop!.run({ draw: async (draw: BacklogDraw) => { draws.push(draw) }, manage: () => ({ retire: async () => {} }), sessions: f.kit.sessions } as unknown as Tend<BacklogDraw, WorkerCard>, { machine: "m", id: "backlog", title: "Backlog", sessions: [], requests: [], asked: [], fallback: null })
  expect(draws.at(-1)!.filter).toMatchObject({ current: [{ assignee: "u-alan", cycle: "42" }], isDefault: false })

  await f.invoke("saveFilters", {})
  expect(f.lastDraw().filter).toMatchObject({ isDefault: true, saved: [{ assignee: "u-alan", cycle: "42", status: ["inProgress"], project: "Deadlines" }] })
  await f.invoke("filters", { clauses: DEFAULT_FILTER.clauses.map((clause) => ({ assignee: clause.assignee as string, cycle: clause.cycle as string, status: [...clause.status] })) })
  expect(f.lastDraw().filter.isDefault).toBe(false)
  await f.invoke("resetFilters", {})
  expect(f.lastDraw().filter).toMatchObject({ current: [{ assignee: "u-alan", cycle: "42" }], isDefault: true })
})

test("a worker's report waits on disk until the tick that takes it: a station built again over the same state root settles it, and the worker is not counted as quit", async () => {
  const f = await fixture()
  await f.loop()
  await f.invoke("spec", { id: "THE-1" })
  await f.loop()
  const spec = f.kit.props().find((session) => session.displayName.includes("Spec ticket THE-1"))!
  await f.invoke("report", { kind: "spec", body: "## The spec", land: true, why: "the ticket names the file" }, { kind: "agent", sessionId: spec.id })
  f.kit.rest(spec.id)
  /* Another Backlog over the same state root reads the report the first one filed: it is on disk beside the state, not in memory. */
  let listed = [ticket({ id: "THE-1", title: "Emit Deadline events" })]
  const again = createBacklogStation(createWorkflowProfile(EXAMPLE_WORKFLOW_SETTINGS, stationIoFixture().io), { me: "me", capacity: 5, statePath: join(f.state, "tend", "backlog", "backlog.json"), branch: "brian", team: "THE", workspaceRepo: "monorepo", productChannel: "product" }, { environment: { XDG_STATE_HOME: f.state }, now: () => NOW,
    workers: { workspacesFor: () => f.workspaces },
    tickets: () => ({
      name: "Linear · THE",
      list: async () => listed,
      read: async () => { throw new Error("none") },
      search: async () => [],
      facets: async () => ({ members: [], projects: [], cycles: [] }),
      comment: async (id, body) => {
        listed = listed.map((candidate) => (candidate.id === id ? { ...candidate, text: `${candidate.text}\n\n${body}`, comments: [...(candidate.comments ?? []), { id: "c1", body, at: new Date(NOW).toISOString() }] } : candidate))
        return "c1"
      },
      create: async () => "x",
      update: async () => {},
      remove: async () => {},
      unblock: async () => {},
      block: async () => {},
    }),
  })
  const draws: BacklogDraw[] = []
  await again.loop!.run({ draw: async (draw: BacklogDraw) => { draws.push(draw) }, manage: () => ({ retire: async () => {} }), sessions: f.kit.sessions } as unknown as Tend<BacklogDraw, WorkerCard>, { machine: "m", id: "backlog", title: "Backlog", sessions: f.kit.props().map((session) => ({ ...session, machine: "m" })), requests: [], asked: [], fallback: null })
  expect(draws.at(-1)!.rows[0]).toMatchObject({ id: "THE-1", headline: "Specced · the ticket names the file" })
  expect(JSON.parse(await readFile(join(f.state, "tend", "backlog", "backlog.reports.json"), "utf8"))).toEqual([])
})

test("a session's ask on a ticket goes onto it as a comment in the session's name; the next comment answers it and reaches the session as mail; the row waits on the ticket meanwhile, with no dot", async () => {
  const f = await fixture()
  await f.loop()
  const asked = (await f.invoke("ask", { to: { kind: "ticket", id: "THE-1" }, question: "Emit only, or emit and deliver?", about: { kind: "ticket", id: "THE-1" } }, { kind: "agent", sessionId: f.worker.id })) as { id: string; words: string }
  expect(asked.words).toContain("Posted on THE-1")
  expect(f.happened).toEqual([{ kind: "commented", ticket: "THE-1", body: "Question from worker:spc · Spec THE-1: Emit only, or emit and deliver?" }])
  expect(f.lastDraw().rows[0]).toMatchObject({ id: "THE-1", wait: "Asked on THE-1", ask: null })
  f.linearComments("THE-1", [{ id: "c1", body: "Question from worker:spc · Spec THE-1: Emit only, or emit and deliver?", at: "2026-09-15T10:00:00.000Z" }, { id: "c2", body: "Emit and deliver.", at: "2026-09-15T10:05:00.000Z" }])
  await f.invoke("refresh", {})
  expect(f.mail).toMatchObject([{ id: f.worker.id, body: `Your ask ${asked.id} — "Emit only, or emit and deliver?"\nAnswer: Emit and deliver.\nAnswered in a comment on THE-1.` }])
  expect(f.lastDraw().rows[0]).toMatchObject({ wait: null })
})

test("a session's ask to Brian stands on the ticket's row as Asks you, with the row's answer; his answer settles it and reaches the session as mail", async () => {
  const f = await fixture()
  await f.loop()
  const asked = (await f.invoke("ask", { to: { kind: "you" }, question: "Split into two PRs?", kind: "confirm", about: { kind: "ticket", id: "THE-1" } }, { kind: "agent", sessionId: f.worker.id })) as { id: string }
  await f.invoke("refresh", {})
  expect(f.lastDraw().rows[0]).toMatchObject({ id: "THE-1", headline: "Asks you · Split into two PRs?", press: "answer", ask: { id: asked.id, from: f.worker.id, question: "Split into two PRs?", kind: "confirm", options: [] } })
  await f.invoke("answer", { sessionId: f.worker.id, requestId: asked.id, confirmed: true })
  expect(f.mail).toMatchObject([{ id: f.worker.id, body: `Your ask ${asked.id} — "Split into two PRs?"\nAnswer: Yes` }])
  await f.invoke("refresh", {})
  expect(f.lastDraw().rows[0]).toMatchObject({ headline: "No spec", ask: null })
})

test("the spec session Brian presses for is spawned wearing its ticket — THE-1, its page, this desk — so the sidebar nests it under the row and an ask of its own is about the ticket unasked", async () => {
  const f = await fixture()
  await f.loop()
  await f.invoke("spec", { id: "THE-1" })
  await f.loop()
  const spec = f.kit.props().find((session) => session.displayName.includes("Spec ticket THE-1"))!
  expect(spec.refs).toEqual([{ kind: "ticket", id: "THE-1", url: "https://linear.app/the/issue/THE-1", target: { station: "backlog", desk: "THE-1" } }])
  expect(f.lastDraw().rows[0]).toMatchObject({ id: "THE-1", headline: "Speccing", sessions: { spec: { id: spec.id } } })
})

test("a spec worker that gave up needs Brian only once it has failed four times, as the row says it", async () => {
  const f = await fixture()
  await f.loop()
  await f.invoke("spec", { id: "THE-1" })
  await f.loop()
  const spec = f.kit.props().find((session) => session.displayName.includes("Spec ticket THE-1"))!
  await f.invoke("report", { kind: "failed", reason: "no access to the repo" }, { kind: "agent", sessionId: spec.id })
  await f.loop()
  expect(f.lastDraw().rows[0]).toMatchObject({ headline: "Speccing", state: "working" })
  for (let failures = 2; failures <= 4; failures += 1) {
    await f.invoke("report", { kind: "failed", reason: "still no access" }, { kind: "agent", sessionId: spec.id })
    await f.loop()
  }
  expect(f.lastDraw().rows[0]).toMatchObject({ id: "THE-1", headline: "Failed 4 times", state: "needs" })
})

test("Spec stands is an action of the station: a ticket changed since its spec is specced at today's text on the press, no worker starts and no comment is written", async () => {
  const f = await fixture()
  await f.loop()
  await f.invoke("spec", { id: "THE-1" })
  await f.loop()
  const spec = f.kit.props().find((session) => session.displayName.includes("Spec ticket THE-1"))!
  await f.invoke("report", { kind: "spec", body: "## The spec", land: true, why: "the ticket is one file" }, { kind: "agent", sessionId: spec.id })
  f.kit.rest(spec.id)
  f.pass(2)
  await f.loop()
  expect(f.lastDraw().rows[0]).toMatchObject({ id: "THE-1", headline: "Specced · the ticket is one file", isSpecced: true, changedSinceSpec: false })
  f.linearText("THE-1", "Ticket THE-1\n\nwhat about the API?")
  f.pass(2)
  await f.loop()
  expect(f.lastDraw().rows[0]).toMatchObject({ headline: "Changed since spec", changedSinceSpec: true })
  const before = { comments: f.happened.filter((event) => event.kind === "commented").length, sessions: f.kit.props().length }
  await f.invoke("keep", { id: "THE-1" })
  f.pass(2)
  await f.loop()
  expect(f.lastDraw().rows[0]).toMatchObject({ id: "THE-1", headline: "Specced", isSpecced: true, changedSinceSpec: false })
  expect(f.happened.filter((event) => event.kind === "commented")).toHaveLength(before.comments)
  expect(f.kit.props()).toHaveLength(before.sessions)
})

test("the draw carries what the desk reads off the ticket: its description and cycle, and — once a spec is posted through the lane — the spec's text and its moment, still there after Spec stands", async () => {
  const f = await fixture([{ id: "THE-1", title: "Emit Deadline events", body: "Emit them on the bus.", text: "Emit Deadline events\n\nEmit them on the bus.", cycle: 42 }])
  await f.loop()
  expect(f.lastDraw().rows[0]).toMatchObject({ id: "THE-1", body: "Emit them on the bus.", cycle: 42, spec: null })
  await f.invoke("spec", { id: "THE-1" })
  await f.loop()
  const spec = f.kit.props().find((session) => session.displayName.includes("Spec ticket THE-1"))!
  f.pass(5)
  await f.invoke("report", { kind: "spec", body: "## The spec\nOne file.", land: true, why: "the ticket is one file" }, { kind: "agent", sessionId: spec.id })
  f.kit.rest(spec.id)
  await f.loop()
  const posted = { body: "## The spec\nOne file.", at: new Date(NOW + 5 * 60_000).toISOString() }
  expect(f.lastDraw().rows[0]).toMatchObject({ headline: "Specced · the ticket is one file", spec: posted })
  f.linearText("THE-1", "Emit Deadline events\n\nEmit them on the bus.\n\n## The spec\nOne file.\n\nwhat about the API?")
  f.pass(2)
  await f.loop()
  expect(f.lastDraw().rows[0]).toMatchObject({ changedSinceSpec: true, spec: posted })
  await f.invoke("keep", { id: "THE-1" })
  f.pass(2)
  await f.loop()
  expect(f.lastDraw().rows[0]).toMatchObject({ changedSinceSpec: false, spec: posted })
})

test("each tick publishes what Backlog holds for another station to name things by — its listed tickets and the source's projects, the source's name, stamped with when the source was read — and nothing before the first read", async () => {
  const f = await fixture([{ id: "THE-1", title: "Emit Deadline events" }, { id: "THE-2", title: "Close the old ones", status: "done" }])
  const path = join(f.state, "tend", "backlog", "items.json")
  expect(await readItems(path)).toEqual(NO_ITEMS)
  await f.loop()
  expect(await readItems(path)).toEqual({
    source: "Linear · THE",
    publishedAt: NOW,
    items: [
      { kind: "project", id: "p1", key: "", title: "Deadlines", isDone: false, url: "", repository: "monorepo", tickets: [{ id: "THE-1", key: "THE-1", title: "Emit Deadline events", isDone: false }, { id: "THE-2", key: "THE-2", title: "Close the old ones", isDone: true }] },
      { kind: "ticket", id: "THE-1", key: "THE-1", title: "Emit Deadline events", isDone: false, url: "https://linear.app/the/issue/THE-1", repository: "monorepo", spec: "none", blockedBy: [] },
      { kind: "ticket", id: "THE-2", key: "THE-2", title: "Close the old ones", isDone: true, url: "https://linear.app/the/issue/THE-2", repository: "monorepo", spec: "none", blockedBy: [] },
    ],
  })
})

test("Apply is one Backlog request: current published tickets get per-item outcomes and the same request id does not write twice", async () => {
  const f = await fixture([{ id: "THE-1", title: "Emit Deadline events" }])
  await f.loop()
  const source = await readItems(join(f.state, "tend", "backlog", "items.json"))
  const input = {
    reportId: "report-1", revision: "rev-1", applyId: "apply-report-1",
    source: { name: source.source, publishedAt: source.publishedAt },
    changes: [
      { id: "change-status", ticketId: "THE-1", kind: "status", value: "done" },
      { id: "change-estimate", ticketId: "THE-1", kind: "estimate", value: 3 },
      { id: "change-hidden", ticketId: "THE-404", kind: "close" },
    ],
  }
  const day = f.requests.handle("day")
  await day.open({ to: "backlog", id: "apply-report-1", kind: APPLY_REPORT, input })
  await f.loop()
  expect(f.happened).toEqual([{ kind: "updated", ticket: "THE-1", patch: { status: "done" } }])
  expect(f.requests.props("day").asked.find((request) => request.id === "apply-report-1")?.outcome).toMatchObject({
    state: "settled",
    result: { applyId: "apply-report-1", outcomes: [
      { changeId: "change-status", status: "applied" },
      { changeId: "change-estimate", status: "refused", detail: "Backlog's ticket source does not support estimates." },
      { changeId: "change-hidden", status: "refused", detail: "This ticket is not among Backlog's currently published tickets." },
    ] },
  })
  await day.open({ to: "backlog", id: "apply-report-1", kind: APPLY_REPORT, input })
  await f.loop()
  expect(f.happened).toHaveLength(1)
})

test("a resolve-name request waiting for Backlog is settled on its tick with Backlog's own source: words naming one of its items answer with it, anything else with none", async () => {
  const f = await fixture([{ id: "THE-1", title: "Emit Deadline events" }])
  const day = f.requests.handle("day")
  await day.open({ to: "backlog", kind: RESOLVE_NAME, input: { words: "emit deadline events" }, id: "resolve-b-1" })
  await day.open({ to: "backlog", kind: RESOLVE_NAME, input: { words: "Close the loop" }, id: "resolve-b-2" })
  await f.loop()
  const outcomeOf = (id: string) => f.requests.props("day").asked.find((request) => request.id === id)?.outcome
  expect(outcomeOf("resolve-b-1")).toMatchObject({ state: "settled", result: { item: { kind: "ticket", id: "THE-1", key: "THE-1", title: "Emit Deadline events", isDone: false, url: "https://linear.app/the/issue/THE-1", repository: "monorepo" }, source: "Linear · THE" } })
  expect(outcomeOf("resolve-b-2")).toMatchObject({ state: "settled", result: { item: null, source: "Linear · THE" } })
})

test("a file-ticket request Brian pressed for in another station is settled on Backlog's tick by filing the ticket with its own source; words that are no title are refused with the reason", async () => {
  const f = await fixture([{ id: "THE-1", title: "Emit Deadline events" }])
  const day = f.requests.handle("day")
  await day.open({ to: "backlog", kind: FILE_TICKET, input: { title: "A richer station layout" }, id: "file-l-1" })
  await day.open({ to: "backlog", kind: FILE_TICKET, input: { title: " " }, id: "file-l-2" })
  await f.loop()
  const outcomeOf = (id: string) => f.requests.props("day").asked.find((request) => request.id === id)?.outcome
  expect(outcomeOf("file-l-1")).toMatchObject({ state: "settled", result: { item: { kind: "ticket", id: "THE-100", key: "THE-100", title: "A richer station layout", isDone: false, url: "", repository: "monorepo" }, source: "Linear · THE" } })
  expect(outcomeOf("file-l-2")).toMatchObject({ state: "refused", refusal: "A ticket's title needs some words." })
})

test("a file-ticket the person refuses by hand while Backlog files it keeps the person's refusal, one refused before its turn is never filed, and the pass goes on to draw", async () => {
  let requests: ReturnType<typeof requestTestKit> | null = null
  let created = 0
  const f = await fixture([{ id: "THE-1", title: "Emit Deadline events" }], {
    create: async () => {
      created += 1
      await requests!.person().settle({ id: "file-l-1", refusal: "Not a ticket after all." })
      await requests!.person().settle({ id: "file-l-2", refusal: "Nor this one." })
      return "THE-100"
    },
  })
  requests = f.requests
  const day = f.requests.handle("day")
  await day.open({ to: "backlog", kind: FILE_TICKET, input: { title: "A richer station layout" }, id: "file-l-1" })
  await day.open({ to: "backlog", kind: FILE_TICKET, input: { title: "A calmer header" }, id: "file-l-2" })
  const drawn = f.draws.length
  await f.loop()
  expect(created).toBe(1)
  const asked = f.requests.props("day").asked
  expect(asked.map((request) => [request.id, request.outcome.state === "refused" ? request.outcome.refusal : request.outcome.state])).toEqual([["file-l-1", "Not a ticket after all."], ["file-l-2", "Nor this one."]])
  expect(f.draws.length).toBe(drawn + 1)
})

test("a file-ticket the old on-disk queue already answered is answered through the verb as its file says once Day re-opens it — no second ticket is filed — and a request of a kind Backlog reads not is refused, saying so", async () => {
  const f = await fixture([{ id: "THE-1", title: "Emit Deadline events" }])
  const filed = { item: { kind: "ticket", id: "THE-7", key: "THE-7", title: "A richer station layout", isDone: false, url: "" }, source: "Linear · THE" }
  const old = join(f.state, "tend", "requests", "backlog")
  mkdirSync(old, { recursive: true })
  writeFileSync(join(old, "file-l-1.json"), JSON.stringify({ id: "file-l-1", kind: FILE_TICKET, from: "day", to: "backlog", input: { title: "A richer station layout" }, openedAt: "2026-09-21T12:00:00.000Z", outcome: { state: "settled", result: filed, at: "2026-09-21T12:01:00.000Z" } }))
  const day = f.requests.handle("day")
  await day.open({ to: "backlog", kind: FILE_TICKET, input: { title: "A richer station layout" }, id: "file-l-1" })
  await day.open({ to: "backlog", kind: "delegate", input: {}, id: "stray-1" })
  await f.loop()
  const asked = f.requests.props("day").asked
  expect(asked.find((request) => request.id === "file-l-1")?.outcome).toMatchObject({ state: "settled", result: filed })
  expect(asked.find((request) => request.id === "stray-1")?.outcome).toMatchObject({ state: "refused", refusal: "Backlog reads no delegate requests." })
  expect(existsSync(join(old, "file-l-1.json"))).toBe(false)
})

test("a builder asked on the old on-disk queue stays on its row through the upgrade's first pass: the carried request stands for it, so Start asks Workers for no second builder", async () => {
  const f = await fixture([{ id: "THE-1", title: "Emit Deadline events" }])
  await f.loop()
  await f.invoke("keep", { id: "THE-1" })
  await f.invoke("start", { id: "THE-1" })
  await f.loop()
  const [asked] = f.requests.props("backlog").asked
  expect(asked).toMatchObject({ kind: "delegate", to: "workers", outcome: { state: "pending" } })
  expect(f.lastDraw().rows[0]).toMatchObject({ id: "THE-1", sessions: { start: { handle: asked!.id } } })
  /* Before the upgrade the ask stood on the old queue, and Workers had launched it into slot-1. */
  const old = join(f.state, "tend", "requests", "workers")
  mkdirSync(old, { recursive: true })
  writeFileSync(join(old, `${asked!.id}.json`), JSON.stringify({ id: asked!.id, kind: "delegate", from: "backlog", to: "workers", input: asked!.input, openedAt: asked!.openedAt, outcome: { state: "settled", result: { slot: "slot-1" }, at: "2026-09-15T10:01:00.000Z" } }))
  /* The upgraded daemon holds no request yet; Backlog, built again over the same state root, carries it. */
  const daemon = requestTestKit({ stations: ["backlog", "workers"] })
  const entries = [{ slot: "slot-1", sessionId: "sess-builder", role: "frontline" as const, supervisor: null, root: "slot-1", origin: { kind: "station" as const, stationId: "backlog", goal: "Build THE-1" }, goal: "Build THE-1" }]
  const listed = [ticket({ id: "THE-1", title: "Emit Deadline events" })]
  const again = createBacklogStation(createWorkflowProfile(EXAMPLE_WORKFLOW_SETTINGS, stationIoFixture().io), { me: "me", capacity: 5, statePath: join(f.state, "tend", "backlog", "backlog.json"), branch: "brian", team: "THE", workspaceRepo: "monorepo", productChannel: "product" }, { environment: { XDG_STATE_HOME: f.state },
    now: () => NOW + 60_000,
    entries: async () => entries,
    workers: { workspacesFor: () => f.workspaces },
    tickets: () => ({ name: "Linear · THE", list: async () => listed, read: async () => listed[0]!, search: async () => [], facets: async () => ({ members: [], projects: [], cycles: [] }), comment: async () => "c1", create: async () => "x", update: async () => {}, remove: async () => {}, unblock: async () => {}, block: async () => {} }),
  })
  const draws: BacklogDraw[] = []
  const tend = { draw: async (draw: BacklogDraw) => { draws.push(draw) }, manage: () => ({ retire: async () => {} }), requests: daemon.handle("backlog"), sessions: f.kit.sessions } as unknown as Tend<BacklogDraw, WorkerCard>
  const ctx = (): ActionProps => ({ machine: "m", id: "backlog", title: "Backlog", sessions: f.kit.props().map((session) => ({ ...session, machine: "m" })), ...daemon.props("backlog"), fallback: null, caller: { kind: "user" } })
  await again.loop!.run(tend, ctx())
  expect(daemon.props("backlog").asked.map((request) => request.id)).toEqual([asked!.id])
  expect(draws.at(-1)!.rows[0]).toMatchObject({ id: "THE-1", sessions: { start: { handle: asked!.id } } })
  /* Workers answers the carried request as its file says; Backlog finds the builder in slot-1, and Start asks for no second one. */
  const workers = { tend: { requests: daemon.handle("workers") }, ctx: { id: "workers", ...daemon.props("workers"), fallback: null } }
  await answerCarried(workers, legacyQueue("workers", join(f.state, "tend", "requests")), ["delegate"])
  await again.loop!.run(tend, ctx())
  expect(draws.at(-1)!.rows[0]).toMatchObject({ id: "THE-1", sessions: { start: { id: "sess-builder", handle: asked!.id } } })
  await expect(Promise.resolve(again.actions!.start!.run(tend, { id: "THE-1" } as never, ctx()))).rejects.toThrow("a builder is on it")
  expect(daemon.props("backlog").asked.map((request) => request.id)).toEqual([asked!.id])
})

/* ——— spec conversations ——— */

const conversationOf = (f: Awaited<ReturnType<typeof fixture>>, id: string) => f.kit.conversations.find((conversation) => conversation.id === id)!

test("New ticket opens a spec conversation of Backlog's own, beside the page: no clone, the shared checkout its working directory, the interview its brief", async () => {
  const f = await fixture()
  await f.loop()
  const opened = await f.invoke("newTicket", {}) as { sessionId: string }
  const conversation = conversationOf(f, opened.sessionId)
  expect(conversation.displayName).toBe("Spec · New ticket")
  expect(conversation.refs).toEqual([{ kind: "spec-conversation", id: `new:${NOW}` }])
  expect(conversation.details.cwd).toBe(CHECKOUT)
  expect(conversation.details.prompt).toContain("Nothing is filed yet")
  expect(conversation.details.prompt).toContain(`monorepo is checked out at ${CHECKOUT}`)
  expect(conversation.details.prompt).toContain("`actions.backlog.writeSpec` with `{title, body?, priority?, spec}`")
  expect(f.readied).toEqual(["monorepo"])
  expect(f.workspaces).toBeDefined()
  expect(f.requests.props("backlog").asked).toEqual([])
})

test("with no shared checkout ready yet the conversation opens anyway, repository-less, and says so", async () => {
  const f = await fixture(undefined, {}, { checkout: null })
  await f.loop()
  const opened = await f.invoke("newTicket", {}) as { sessionId: string }
  const conversation = conversationOf(f, opened.sessionId)
  expect(conversation.details.cwd).toBeUndefined()
  expect(conversation.details.prompt).toContain("No checkout of monorepo is ready yet")
})

test("Spec with me opens the conversation on the ticket, wearing it so the sidebar nests it under the row; pressed again, it is the same conversation", async () => {
  const f = await fixture([{ id: "THE-1", title: "Emit Deadline events", body: "Deadlines never fire." }])
  await f.loop()
  const opened = await f.invoke("specWithMe", { id: "THE-1" }) as { sessionId: string }
  const conversation = conversationOf(f, opened.sessionId)
  expect(conversation.displayName).toBe("Spec · THE-1")
  expect(conversation.refs).toEqual([
    { kind: "spec-conversation", id: "THE-1" },
    { kind: "ticket", id: "THE-1", url: "https://linear.app/the/issue/THE-1", target: { station: "backlog", desk: "THE-1" } },
  ])
  expect(conversation.details.prompt).toContain("The ticket is THE-1: Emit Deadline events.")
  expect(conversation.details.prompt).toContain("Deadlines never fire.")
  expect(conversation.details.prompt).toContain('`actions.backlog.writeSpec` with `{id: "THE-1", spec}`')
  expect(await f.invoke("specWithMe", { id: "THE-1" })).toEqual({ sessionId: opened.sessionId })
  expect(f.kit.conversations.filter((each) => each.displayName.startsWith("Spec ·"))).toHaveLength(1)
})

test("the conversation's one write, once Brian agreed, files the ticket and posts its spec in one step: the ticket is specced, no spec worker starts on it, and the conversation wears it from then on", async () => {
  let f: Awaited<ReturnType<typeof fixture>> | null = null
  f = await fixture([{ id: "THE-1", title: "Emit Deadline events" }], { create: async () => { f!.linearAdd({ id: "THE-100", title: "A calmer header", status: "backlog" }); return "THE-100" } })
  await f.loop()
  await f.invoke("setSwitch", { name: "speccing", mode: "on" })
  const { sessionId } = await f.invoke("newTicket", {}) as { sessionId: string }
  const written = await f.invoke("writeSpec", { title: "A calmer header", body: "The header shouts.", spec: "## The spec\nQuieter." }, { kind: "agent", sessionId })
  expect(written).toMatchObject({ id: "THE-100", specced: true })
  expect(f.happened).toContainEqual({ kind: "commented", ticket: "THE-100", body: "## The spec\nQuieter." })
  expect(conversationOf(f, sessionId)).toMatchObject({ displayName: "Spec · THE-100", subtitle: "A calmer header", refs: [{ kind: "spec-conversation", id: "THE-100" }, { kind: "ticket", id: "THE-100", url: "https://linear.app/the/issue/THE-100", target: { station: "backlog", desk: "THE-100" } }] })
  f.pass(1)
  await f.loop()
  expect(f.lastDraw().rows.find((row) => row.id === "THE-100")).toMatchObject({ isSpecced: true })
  expect(f.kit.conversations.filter((each) => each.displayName.includes("Spec ticket THE-1"))).toHaveLength(1)
  expect(f.kit.conversations.filter((each) => each.displayName.includes("Spec ticket THE-100"))).toEqual([])
})

test("the conversation never starts the ticket: its brief ends at the spec written and visible on the ticket, and the write's answer says to stop there", async () => {
  const f = await fixture()
  await f.loop()
  const { sessionId } = await f.invoke("specWithMe", { id: "THE-1" }) as { sessionId: string }
  const prompt = conversationOf(f, sessionId).details.prompt as string
  expect(prompt).not.toContain("Start")
  expect(prompt).toContain("posted on the ticket")
  const written = await f.invoke("writeSpec", { id: "THE-1", spec: "## Spec" }, { kind: "agent", sessionId }) as { words: string }
  expect(written.words).not.toContain("Start")
  expect(written.words).toContain("posted on THE-1")
})

test("a ticket specced in a conversation is started by the Starting switch like any specced ticket, while the conversation still stands; with Starting off it waits for Brian's Start", async () => {
  const f = await fixture()
  await f.loop()
  const one = await f.invoke("specWithMe", { id: "THE-1" }) as { sessionId: string }
  await f.invoke("writeSpec", { id: "THE-1", spec: "## Spec one" }, { kind: "agent", sessionId: one.sessionId })
  f.pass(1)
  await f.loop()
  f.pass(1)
  await f.loop()
  const delegated = () => f.requests.props("backlog").asked.filter((request) => request.kind === "delegate").map((request) => (request.input as { refs: { id: string }[] }).refs[0]!.id)
  expect(delegated()).toEqual([])
  await f.invoke("setSwitch", { name: "starting", mode: "on" })
  f.pass(1)
  await f.loop()
  expect(delegated()).toEqual(["THE-1"])
  expect(conversationOf(f, one.sessionId)).toBeDefined()
})

test("each ticket Backlog publishes says how far its spec stands — none, Speccing while a conversation or a spec worker is on it, Specced once the spec is written — with the session it is being specced in, and the open tickets that block it", async () => {
  const f = await fixture([{ id: "THE-1", title: "Emit Deadline events" }, { id: "THE-2", title: "Close the old ones", blockedBy: ["THE-1"] }, { id: "THE-3", title: "Quiet the header" }])
  const path = join(f.state, "tend", "backlog", "items.json")
  const ticketOf = async (id: string) => (await readItems(path)).items.find((item) => item.kind === "ticket" && item.id === id)
  await f.loop()
  expect(await ticketOf("THE-1")).toMatchObject({ spec: "none", blockedBy: [] })
  expect(await ticketOf("THE-2")).toMatchObject({ spec: "none", blockedBy: ["THE-1"] })
  const { sessionId } = await f.invoke("specWithMe", { id: "THE-1" }) as { sessionId: string }
  await f.invoke("spec", { id: "THE-3" })
  await f.loop()
  const worker = f.kit.props().find((session) => session.displayName.includes("Spec ticket THE-3"))!
  expect(await ticketOf("THE-1")).toMatchObject({ spec: "speccing", specSessionId: sessionId })
  expect(await ticketOf("THE-3")).toMatchObject({ spec: "speccing", specSessionId: worker.id })
  await f.invoke("writeSpec", { id: "THE-1", spec: "## Spec" }, { kind: "agent", sessionId })
  f.pass(1)
  await f.loop()
  expect(await ticketOf("THE-1")).toMatchObject({ spec: "specced", specSessionId: sessionId })
  await f.kit.sessions.archive(sessionId)
  f.pass(1)
  await f.loop()
  const specced = await ticketOf("THE-1")
  expect(specced).toMatchObject({ spec: "specced" })
  expect(specced).not.toHaveProperty("specSessionId")
})

test("on a filed ticket the write posts the spec on it and specs it; naming both a ticket and a new title is refused", async () => {
  const f = await fixture()
  await f.loop()
  const { sessionId } = await f.invoke("specWithMe", { id: "THE-1" }) as { sessionId: string }
  await expect(f.invoke("writeSpec", { id: "THE-1", title: "Another", spec: "## Spec" }, { kind: "agent", sessionId })).rejects.toThrow("not both")
  expect(await f.invoke("writeSpec", { id: "THE-1", spec: "## Spec" }, { kind: "agent", sessionId })).toMatchObject({ id: "THE-1", specced: true })
  expect(f.happened).toEqual([{ kind: "commented", ticket: "THE-1", body: "## Spec" }])
  expect(f.lastDraw().rows[0]).toMatchObject({ id: "THE-1", isSpecced: true })
})

test("only a spec conversation writes a spec this way: a lane's worker files its report, and Brian posts through his presses", async () => {
  const f = await fixture()
  await f.loop()
  await expect(f.invoke("writeSpec", { id: "THE-1", spec: "## Spec" }, { kind: "agent", sessionId: f.worker.id })).rejects.toThrow("Only a spec conversation writes a spec this way")
  await expect(f.invoke("writeSpec", { id: "THE-1", spec: "## Spec" })).rejects.toThrow("Only a spec conversation writes a spec this way")
  expect(f.happened).toEqual([])
})

test("a spec conversation reaches Backlog's reads and its one write and its own session, and nothing else; every other session is left to the delegation", async () => {
  const f = await fixture()
  await f.loop()
  const { sessionId } = await f.invoke("newTicket", {}) as { sessionId: string }
  const glance = (id: string) => ({ ...f.kit.props().find((session) => session.id === id)!, machine: "m" })
  const ctx = { machine: "m", id: "backlog", title: "Backlog", sessions: [], requests: [], asked: [], fallback: null }
  expect(await f.station.sessionCapabilities!.forSession(glance(sessionId), ctx)).toEqual([
    { operations: ["actions.backlog.read", "actions.backlog.search", "actions.backlog.writeSpec"], resources: ["@action"] },
    { operations: ["sessions.draw", "sessions.messages", "sessions.await"], resources: [sessionId] },
    { operations: ["sessions.await"], resources: ["@tool"] },
  ])
  expect(await f.station.sessionCapabilities!.forSession(glance(f.worker.id), ctx)).toEqual([])
})

test("a file-and-spec request files the ticket as file-ticket does, opens the conversation on it with the notes, and is settled naming both", async () => {
  const f = await fixture()
  const day = f.requests.handle("day")
  await day.open({ to: "backlog", kind: FILE_AND_SPEC, input: { title: "A calmer header", notes: "The header shouts at me every morning." }, id: "spec-h-1" })
  await f.loop()
  const outcome = f.requests.props("day").asked.find((request) => request.id === "spec-h-1")!.outcome
  expect(outcome).toMatchObject({ state: "settled", result: { item: { kind: "ticket", id: "THE-100", key: "THE-100", title: "A calmer header", isDone: false, url: "", repository: "monorepo" }, source: "Linear · THE" } })
  const sessionId = (outcome as { result: { sessionId: string } }).result.sessionId
  const conversation = conversationOf(f, sessionId)
  expect(conversation.refs).toEqual([{ kind: "spec-conversation", id: "THE-100" }, { kind: "ticket", id: "THE-100", target: { station: "backlog", desk: "THE-100" } }])
  expect(conversation.details.prompt).toContain("The header shouts at me every morning.")
  expect(conversation.details.cwd).toBe(CHECKOUT)
})

test("a file-and-spec request that is no request, or names a repository Backlog does not spec in, is refused before anything is filed", async () => {
  let created = 0
  const f = await fixture(undefined, { create: async () => { created += 1; return "THE-100" } })
  const day = f.requests.handle("day")
  await day.open({ to: "backlog", kind: FILE_AND_SPEC, input: { notes: "no title" }, id: "spec-x-1" })
  await day.open({ to: "backlog", kind: FILE_AND_SPEC, input: { title: "A calmer header", repository: "elsewhere" }, id: "spec-x-2" })
  await f.loop()
  const refusalOf = (id: string) => f.requests.props("day").asked.find((request) => request.id === id)!.outcome
  expect(refusalOf("spec-x-1")).toMatchObject({ state: "refused", refusal: "A file-and-spec request carries a title, and at most notes and a repository, within 16 KiB." })
  expect(refusalOf("spec-x-2")).toMatchObject({ state: "refused", refusal: expect.stringContaining("elsewhere is not a repository Backlog specs in; it specs in monorepo") })
  expect(created).toBe(0)
  expect(f.kit.conversations.filter((each) => each.displayName.startsWith("Spec ·"))).toEqual([])
})

const outcomeOf = (f: Awaited<ReturnType<typeof fixture>>, asker: string, id: string) => f.requests.props(asker).asked.find((request) => request.id === id)!.outcome

test("Day's withdraw-ticket deletes a ticket Backlog filed for it through file-and-spec, archives the spec conversation on it, and is settled naming the ticket; asked again, it answers the same and deletes nothing twice", async () => {
  const f = await fixture()
  const day = f.requests.handle("day")
  await day.open({ to: "backlog", kind: FILE_AND_SPEC, input: { title: "A calmer header" }, id: "spec-h-1" })
  await f.loop()
  const { sessionId } = (outcomeOf(f, "day", "spec-h-1") as { result: { sessionId: string } }).result
  await day.open({ to: "backlog", kind: WITHDRAW_TICKET, input: { key: "THE-100" }, id: "undo-h-1" })
  await f.loop()
  expect(outcomeOf(f, "day", "undo-h-1")).toMatchObject({ state: "settled", result: { withdrawn: "THE-100" } })
  expect(f.happened).toEqual([{ kind: "removed", ticket: "THE-100" }])
  expect(f.archived).toEqual([sessionId])
  await day.open({ to: "backlog", kind: WITHDRAW_TICKET, input: { key: "THE-100" }, id: "undo-h-2" })
  await f.loop()
  expect(outcomeOf(f, "day", "undo-h-2")).toMatchObject({ state: "settled", result: { withdrawn: "THE-100" } })
  expect(f.happened).toEqual([{ kind: "removed", ticket: "THE-100" }])
})

test("a ticket Day had filed through file-ticket is withdrawn the same way, with no conversation to archive", async () => {
  const f = await fixture()
  const day = f.requests.handle("day")
  await day.open({ to: "backlog", kind: FILE_TICKET, input: { title: "A thought" }, id: "file-1" })
  await f.loop()
  await day.open({ to: "backlog", kind: WITHDRAW_TICKET, input: { key: "THE-100" }, id: "undo-1" })
  await f.loop()
  expect(outcomeOf(f, "day", "undo-1")).toMatchObject({ state: "settled", result: { withdrawn: "THE-100" } })
  expect(f.happened).toEqual([{ kind: "removed", ticket: "THE-100" }])
  expect(f.archived).toEqual([])
})

test("withdraw-ticket is Day's alone, of a ticket Backlog filed for Day: another station's ask, a ticket Backlog never filed, one it filed for another station, and a shape that is not one are refused saying why, and nothing is deleted", async () => {
  const f = await fixture()
  const day = f.requests.handle("day")
  const workers = f.requests.handle("workers")
  await workers.open({ to: "backlog", kind: FILE_TICKET, input: { title: "Workers' thought" }, id: "file-w" })
  await f.loop()
  await workers.open({ to: "backlog", kind: WITHDRAW_TICKET, input: { key: "THE-100" }, id: "undo-w" })
  await day.open({ to: "backlog", kind: WITHDRAW_TICKET, input: { key: "THE-100" }, id: "undo-other" })
  await day.open({ to: "backlog", kind: WITHDRAW_TICKET, input: { key: "THE-1" }, id: "undo-never" })
  await day.open({ to: "backlog", kind: WITHDRAW_TICKET, input: { id: "THE-1" }, id: "undo-shape" })
  await f.loop()
  expect(outcomeOf(f, "workers", "undo-w")).toMatchObject({ state: "refused", refusal: "Only day withdraws a ticket, on Brian's undo there." })
  expect(outcomeOf(f, "day", "undo-other")).toMatchObject({ state: "refused", refusal: "Backlog withdraws only a ticket it filed for day, and it did not file THE-100 for day." })
  expect(outcomeOf(f, "day", "undo-never")).toMatchObject({ state: "refused", refusal: "Backlog withdraws only a ticket it filed for day, and it did not file THE-1 for day." })
  expect(outcomeOf(f, "day", "undo-shape")).toMatchObject({ state: "refused", refusal: "A withdraw-ticket request names one ticket by its key, { key }." })
  expect(f.happened).toEqual([])
})

test("what Backlog filed for Day is a file of its own: a Backlog built again over the same state root still withdraws it", async () => {
  const f = await fixture()
  const day = f.requests.handle("day")
  await day.open({ to: "backlog", kind: FILE_TICKET, input: { title: "A thought" }, id: "file-1" })
  await f.loop()
  const removed: string[] = []
  const again = createBacklogStation(createWorkflowProfile(EXAMPLE_WORKFLOW_SETTINGS, stationIoFixture().io), { me: "me", capacity: 5, statePath: join(f.state, "tend", "backlog", "backlog.json"), branch: "brian", team: "THE", workspaceRepo: "monorepo", productChannel: "product" }, { environment: { XDG_STATE_HOME: f.state }, now: () => NOW, checkouts: { ready: async () => null, warm: async () => {}, settled: async () => {} }, tickets: () => ({ name: "Linear · THE", list: async () => [], read: async () => { throw new Error("none") }, search: async () => [], facets: async () => ({ members: [], projects: [], cycles: [] }), comment: async () => "c", create: async () => "x", update: async () => {}, remove: async (id) => { removed.push(id) }, unblock: async () => {}, block: async () => {} }) })
  await day.open({ to: "backlog", kind: WITHDRAW_TICKET, input: { key: "THE-100" }, id: "undo-1" })
  await again.loop!.run({ draw: async () => {}, manage: () => ({ retire: async () => {} }), requests: f.requests.handle("backlog"), sessions: f.kit.sessions } as unknown as Tend<BacklogDraw, WorkerCard>, { machine: "m", id: "backlog", title: "Backlog", sessions: [], ...f.requests.props("backlog"), fallback: null })
  expect(outcomeOf(f, "day", "undo-1")).toMatchObject({ state: "settled", result: { withdrawn: "THE-100" } })
  expect(removed).toEqual(["THE-100"])
})

test("each tick keeps the shared checkout of Backlog's repository warm", async () => {
  const f = await fixture()
  await f.loop()
  expect(f.warmed).toEqual(["monorepo"])
})

test("Day's unblock takes away what makes one ticket block another, and its reblock puts it back — each settled naming the ticket; another station's ask and a shape that is not one are refused, and nothing changes", async () => {
  const f = await fixture([{ id: "THE-13", title: "Split the log", blockedBy: ["THE-11"] }])
  const day = f.requests.handle("day")
  await day.open({ to: "backlog", kind: UNBLOCK, input: { key: "THE-13", blockedBy: "THE-11" }, id: "unblock-1" })
  await f.loop()
  expect(outcomeOf(f, "day", "unblock-1")).toMatchObject({ state: "settled", result: { unblocked: "THE-13" } })
  expect(f.happened).toEqual([{ kind: "unblocked", ticket: "THE-13", blockedBy: "THE-11" }])
  await day.open({ to: "backlog", kind: REBLOCK, input: { key: "THE-13", blockedBy: "THE-11" }, id: "reblock-1" })
  await f.loop()
  expect(outcomeOf(f, "day", "reblock-1")).toMatchObject({ state: "settled", result: { reblocked: "THE-13" } })
  expect(f.happened.at(-1)).toEqual({ kind: "blocked", ticket: "THE-13", blockedBy: "THE-11" })

  const before = f.happened.length
  await f.requests.handle("workers").open({ to: "backlog", kind: UNBLOCK, input: { key: "THE-13", blockedBy: "THE-11" }, id: "unblock-w" })
  await day.open({ to: "backlog", kind: UNBLOCK, input: { key: "THE-13" }, id: "unblock-shape" })
  await day.open({ to: "backlog", kind: REBLOCK, input: { key: "THE-13", blockedBy: "THE-13" }, id: "reblock-self" })
  await f.loop()
  expect(outcomeOf(f, "workers", "unblock-w")).toMatchObject({ state: "refused", refusal: "Only day asks Backlog to unblock a ticket, on Brian's word there." })
  expect(outcomeOf(f, "day", "unblock-shape")).toMatchObject({ state: "refused", refusal: "An unblock request names the ticket and the one blocking it, { key, blockedBy }." })
  expect(outcomeOf(f, "day", "reblock-self")).toMatchObject({ state: "refused", refusal: "A reblock request names the ticket and the one blocking it, { key, blockedBy }." })
  expect(f.happened).toHaveLength(before)
})

/* ——— refinement prep (DAY-03) ——— */

const MEETING = { title: "Sprint Grooming", start: NOW + 26 * 3_600_000, end: NOW + 27 * 3_600_000 }
const PREP_TICKETS = [{ id: "THE-1", title: "Emit Deadline events" }, { id: "THE-2", title: "Deadline digest", status: "backlog" as const, assignee: null, cycle: null, blockedBy: ["THE-1"] }, { id: "THE-7", title: "Invoice export", project: "Billing", status: "backlog" as const }]

const prepared = async (projects: string[] = ["Deadlines"]) => {
  const f = await fixture(PREP_TICKETS)
  await f.requests.handle("day").open({ to: "backlog", kind: PREPARE_REFINEMENT, input: { meeting: MEETING, projects }, id: "prep-1" })
  await f.loop()
  const published = await readRefinement(refinementPath({ XDG_STATE_HOME: f.state }, "backlog"))
  const agentOf = (project: string) => published.projects.find((each) => each.name === project)!.agent!.sessionId
  return { ...f, published, agentOf, presenter: published.presenter!.sessionId }
}

test("Day's prepare-refinement, on Brian's press there, sets up the prep he scoped: one agent per project and one presenting agent, each reading the shared checkout; settled naming the projects", async () => {
  const f = await prepared()
  expect(outcomeOf(f, "day", "prep-1")).toMatchObject({ state: "settled", result: { projects: ["Deadlines"] } })
  const agent = conversationOf(f, f.agentOf("Deadlines"))
  expect(agent.refs).toEqual([{ kind: "refinement-agent", id: "project:Deadlines" }])
  expect(agent.displayName).toBe("Refinement · Deadlines")
  expect(agent.details.prompt).toContain('Your project is "Deadlines"')
  expect(agent.details.cwd).toBe(CHECKOUT)
  const presenter = conversationOf(f, f.presenter)
  expect(presenter.refs).toEqual([{ kind: "refinement-agent", id: "presenter" }])
  expect(presenter.details.prompt).toContain("Your board is the meeting's material")
  expect(f.published.meeting).toEqual(MEETING)
  expect(f.published.projects[0]!.tickets.map((ticket) => ticket.key)).toEqual(["THE-1", "THE-2"])
})

test("starting again for the same meeting adds a project and keeps the agents standing; another station's ask, or one that is not one, is refused", async () => {
  const f = await prepared()
  const deadlines = f.agentOf("Deadlines")
  const day = f.requests.handle("day")
  await day.open({ to: "backlog", kind: PREPARE_REFINEMENT, input: { meeting: MEETING, projects: ["Billing"] }, id: "prep-2" })
  await f.requests.handle("workers").open({ to: "backlog", kind: PREPARE_REFINEMENT, input: { meeting: MEETING, projects: ["Billing"] }, id: "prep-w" })
  await day.open({ to: "backlog", kind: PREPARE_REFINEMENT, input: { projects: [] }, id: "prep-x" })
  await f.loop()
  expect(outcomeOf(f, "day", "prep-2")).toMatchObject({ state: "settled", result: { projects: ["Deadlines", "Billing"] } })
  expect(outcomeOf(f, "workers", "prep-w")).toMatchObject({ state: "refused", refusal: "Only day asks Backlog to prepare a refinement, on Brian's press there." })
  expect(outcomeOf(f, "day", "prep-x")).toMatchObject({ state: "refused", refusal: "A prepare-refinement request carries the meeting { title, start, end } and at least one project." })
  const published = await readRefinement(refinementPath({ XDG_STATE_HOME: f.state }, "backlog"))
  expect(published.projects.map((project) => [project.name, project.agent?.sessionId === deadlines])).toEqual([["Deadlines", true], ["Billing", false]])
  expect(f.kit.conversations.filter((each) => each.displayName === "Refinement · Presenter")).toHaveLength(1)
})

test("a project agent's spec goes straight onto the ticket once Brian agreed; its split, move and reassignment stack on the ticket for his Post; the questions it notes are published; nobody else notes questions", async () => {
  const f = await prepared()
  const agent = { kind: "agent" as const, sessionId: f.agentOf("Deadlines") }
  expect(await f.invoke("split", { id: "THE-2", children: [{ title: "Daily digest" }, { title: "Weekly digest" }] }, agent)).toMatchObject({ waits: true })
  expect(await f.invoke("update", { id: "THE-2", patch: { assignee: "u-alan" } }, agent)).toMatchObject({ waits: true })
  expect(await f.invoke("update", { id: "THE-1", patch: { project: "Billing" } }, agent)).toMatchObject({ waits: true })
  expect(f.happened).toEqual([])
  expect(await f.invoke("writeSpec", { id: "THE-2", spec: "## Spec" }, agent)).toMatchObject({ id: "THE-2", specced: true })
  expect(f.happened).toEqual([{ kind: "commented", ticket: "THE-2", body: "## Spec" }])
  expect(await f.invoke("noteQuestions", { id: "THE-2", questions: ["Daily or weekly?"] }, agent)).toEqual({ noted: 1 })
  await expect(f.invoke("noteQuestions", { id: "THE-2", questions: ["?"] }, { kind: "agent", sessionId: f.worker.id })).rejects.toThrow("Only an agent of the refinement prep notes open questions.")
  await f.loop()
  const published = await readRefinement(refinementPath({ XDG_STATE_HOME: f.state }, "backlog"))
  expect(published.projects[0]!.tickets.map((ticket) => [ticket.key, ticket.spec, ticket.proposals, ticket.questions, ticket.assignee])).toEqual([["THE-1", "none", ["move"], [], "Brian"], ["THE-2", "specced", ["split", "assign"], ["Daily or weekly?"], ""]])
  await f.invoke("post", { id: "THE-1" })
  expect(f.happened.at(-1)).toEqual({ kind: "updated", ticket: "THE-1", patch: { project: "Billing" } })
})

test("the agents read the team's members by name and id, to propose who takes a ticket", async () => {
  const f = await prepared()
  const read = await f.invoke("readPrep", {}, { kind: "agent", sessionId: f.presenter }) as { members: { id: string; name: string }[] }
  expect(read.members).toEqual([{ id: "u-me", name: "Brian" }, { id: "u-alan", name: "Alan" }])
})

test("a refinement agent reads its project; the presenting agent reads every project", async () => {
  const f = await prepared(["Deadlines", "Billing"])
  const own = await f.invoke("readPrep", {}, { kind: "agent", sessionId: f.agentOf("Deadlines") }) as { projects: { name: string }[] }
  expect(own.projects.map((project) => project.name)).toEqual(["Deadlines"])
  const every = await f.invoke("readPrep", {}, { kind: "agent", sessionId: f.presenter }) as { projects: { name: string }[] }
  expect(every.projects.map((project) => project.name)).toEqual(["Deadlines", "Billing"])
})

test("half an hour after the meeting ends, the presenting agent is asked once to read its Fireflies transcript into proposals", async () => {
  const f = await prepared()
  f.pass(27 * 60 + 29)
  await f.loop()
  expect(f.mail.filter((each) => each.id === f.presenter)).toEqual([])
  f.pass(1)
  await f.loop()
  await f.loop()
  const told = f.mail.filter((each) => each.id === f.presenter)
  expect(told).toHaveLength(1)
  expect(told[0]!.body).toContain("Fireflies")
  expect((await readRefinement(refinementPath({ XDG_STATE_HOME: f.state }, "backlog"))).isFollowedUp).toBe(true)
})

test("the presenting agent's action points for Brian go to Day as one propose-action-points request; nobody else proposes them", async () => {
  const f = await prepared()
  expect(await f.invoke("proposeActionPoints", { points: [{ title: "Ask Alan about cycle 43", reason: "Brian took it in grooming" }] }, { kind: "agent", sessionId: f.presenter })).toMatchObject({ asked: "Day" })
  const asked = f.requests.props("day").requests.filter((request) => request.kind === PROPOSE_ACTION_POINTS)
  expect(asked.map((request) => request.input)).toEqual([{ meeting: MEETING, points: [{ title: "Ask Alan about cycle 43", reason: "Brian took it in grooming" }] }])
  await expect(f.invoke("proposeActionPoints", { points: [{ title: "x", reason: "y" }] }, { kind: "agent", sessionId: f.agentOf("Deadlines") })).rejects.toThrow("Only the presenting agent of the refinement prep proposes action points.")
})

test("the draw carries the prep for the refinement desk", async () => {
  const f = await prepared()
  expect(f.lastDraw().refinement?.projects.map((project) => project.name)).toEqual(["Deadlines"])
})
