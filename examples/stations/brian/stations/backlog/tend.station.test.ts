import { asksPath, asksRecord } from "./lib/asks-record"
import { FOLLOW_UP_QUEUE } from "./follow-up-queue"
import { stationIoFixture } from "../../testing/station-io";
import { settleCallsIn } from "../../testing/settle-call"
import { validateActionInput } from "../../../../../packages/tend/src/action-schema"

import { afterEach, expect, test } from "bun:test"
import { DUE_DATES } from "./due-dates"
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs"
import { readFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { RefOutOfReach, RunningNeedsSteer, SessionNotFound, TurnNotRunning, type ActionProps, type SessionAsk, type SessionAskRequest, type SessionMailAmongMessage, type SessionPeer, type SessionPeerRef, type SessionRef, type Tend } from "tend"
import { conversationTestKit, requestTestKit, agentCaller } from "tend/testing"

import { createBacklogStation, type BacklogDraw } from "./station"
import { hoverVerbsOf } from "./verbs"
import type { ManagedWorkspaces } from "./lib/managed-workspaces"
import type { WorkerCard } from "./lib/worker-delegation"
import { createWorkerRoster, defaultRosterRoot } from "./lib/worker-roster"
import { createWorkflowProfile } from "./lib/workflow-profile"
import { EXAMPLE_WORKFLOW_SETTINGS } from "../../example-settings"
import { answerCarried, legacyQueue } from "./lib/legacy-requests"
import { FILE_AND_SPEC, FILE_TICKET, NO_ITEMS, readItems, RESOLVE_NAME, type TicketIndex } from "./lib/published-items"
import { NO_PROJECTS, projectIndexOf, projectIndexOfTickets, wornOnTicket } from "./lib/projects"
import { launchRequested } from "./lib/delegate-requests"
import type { RosterEntry, WorkerLaunch } from "./lib/worker-roster"
import type { SharedCheckouts } from "./lib/shared-checkout"
import { APPLY_REPORT } from "./report-apply"
import { TICKET_NOTE } from "./ticket-note"
import { prsPath, publishPrs } from "./lib/published-prs"
import { specBodyOf } from "./rules"
import { SCHEDULED_SEND_GRANTS } from "./lib/scheduled-send-words"
import { DEFAULT_FILTER, TicketNotFound, type Draft, type Filter, type Patch, type Ticket, type TicketComment } from "./sources/contract"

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

const ticket = (given: Partial<Ticket> & { id: string }): Ticket => {
  const title = given.title ?? `Ticket ${given.id}`
  const body = given.body ?? ""
  return {
    title, body, text: `${title}\n\n${body}`, url: `https://linear.app/the/issue/${given.id}`, project: { id: "p1", name: "Deadlines" }, parent: null, estimate: 1, labels: [], priority: "none", status: "inProgress", state: "In Progress", cycle: 42, blockedBy: [], sortOrder: 0, assignee: "me",
    updatedAt: new Date(NOW - 3_600_000).toISOString(), isGone: false, duplicateOf: null,
    ...given,
  }
}

const CHECKOUT = "/state/tend/backlog/checkouts/monorepo"
const DEADLINES = { kind: "project", id: "p1", target: { station: "backlog", desk: "project:p1" } }
const AT_BACKLOG = (id: string) => ({ kind: "ticket", id, target: { station: "backlog", desk: id } })
const INDEX: TicketIndex = { prefixes: ["THE"], projects: [{ id: "p1", name: "Deadlines" }, { id: "p0", name: "Shipped" }], tickets: [{ key: "THE-1", project: "p1" }, { key: "THE-80", project: "p0" }] }

const fixture = async (tickets: (Partial<Ticket> & { id: string })[] = [{ id: "THE-1", title: "Emit Deadline events" }], source: { create?: (draft: Draft) => Promise<string>; beforeUpdate?: (id: string, patch: Patch) => Promise<void> } = {}, reading: { checkout: string | null } = { checkout: CHECKOUT }) => {
  const state = temp("tend-backlog-state-")
  let clock = NOW
  let listed = tickets.map(ticket)
  const filteredOut = new Set<string>()
  const trashed = new Set<string>()
  const unreadable = new Set<string>()
  let loseCommentReceipt = false
  let readFailure: Error | null = null
  let duringRead: (() => unknown) | null = null
  let commentFailure: string | null = null
  const happened: ({ kind: "created"; id: string; draft: Draft } | { kind: "commented"; ticket: string; body: string } | { kind: "updated"; ticket: string; patch: Patch })[] = []
  const profile = createWorkflowProfile(EXAMPLE_WORKFLOW_SETTINGS, stationIoFixture().io)
  const workspaces: ManagedWorkspaces = { prepare: async ({ slot, repository, branch }) => ({ slot, repository, branch: branch ?? "main", checkout: `/work/${slot}`, head: "0000000", created: false }), remove: async () => {}, list: async () => [], pruneSpares: async () => {} }
  const readied: string[] = []
  const warmed: string[] = []
  const checkouts: SharedCheckouts = { ready: async (repository) => { readied.push(repository); return reading.checkout }, warm: async (repository) => { warmed.push(repository) }, settled: async () => {} }
  const listAsked: Filter[] = []
  const deskAsked: { project: string; standing: "open" | "closed" }[] = []
  const make = () => createBacklogStation(profile, { me: "me", capacity: 5, statePath: join(state, "tend", "backlog", "backlog.json"), branch: "brian", team: "THE", workspaceRepo: "monorepo", productChannel: "product", dueDates: DUE_DATES, followUpQueue: FOLLOW_UP_QUEUE }, {
    now: () => clock,
    checkoutExists: async () => true,
    environment: { XDG_STATE_HOME: state },
    workers: { workspacesFor: () => workspaces },
    checkouts,
    tickets: () => ({
      name: "Linear · THE",
      list: async (filter) => {
        listAsked.push(filter)
        return listed.filter((candidate) => !filteredOut.has(candidate.id) && !trashed.has(candidate.id))
      },
      read: async (id) => {
        if (unreadable.has(id)) throw new Error("Linear could not be reached")
        if (readFailure !== null) throw readFailure
        const hook = duringRead
        duringRead = null
        await hook?.()
        const found = listed.find((candidate) => candidate.id === id)
        if (found === undefined) throw new TicketNotFound("Linear refused: Entity not found: Issue")
        return { ...found, isGone: trashed.has(id) }
      },
      search: async (words) => listed.filter((candidate) => candidate.text.includes(words)),
      dueDates: async () => [],
      projectTickets: async (project, standing) => {
        deskAsked.push({ project, standing })
        return listed.filter((candidate) => candidate.project?.id === project && (candidate.status === "done") === (standing === "closed"))
      },
      facets: async () => ({ members: [{ id: "u-me", name: "Brian", isMe: true }, { id: "u-alan", name: "Alan", isMe: false }], projects: [{ id: "p1", name: "Deadlines" }], cycles: [{ number: 42, name: "Cycle 42", startsAt: "2026-09-08", endsAt: "2026-09-21", isCurrent: true, isNext: false, isPrevious: false }] }),
      index: async () => INDEX,
      comment: async (id, body) => {
        if (commentFailure !== null) throw new Error(commentFailure)
        happened.push({ kind: "commented", ticket: id, body })
        const comment: TicketComment = { id: `c${happened.length}`, body, at: new Date(clock).toISOString() }
        listed = listed.map((candidate) => (candidate.id === id ? { ...candidate, text: `${candidate.text}\n\n${body}`, comments: [...(candidate.comments ?? []), comment] } : candidate))
        if (loseCommentReceipt) {
          loseCommentReceipt = false
          throw new Error("Linear posted the spec but its response was lost")
        }
        return comment.id
      },
      create: async (draft) => {
        const id = await (source.create ?? (async () => "THE-100"))(draft)
        listed = [...listed, ticket({ id, title: draft.title, body: draft.body, priority: draft.priority ?? "none", status: "backlog" })]
        happened.push({ kind: "created", id, draft })
        return id
      },
      update: async (id, patch) => { await source.beforeUpdate?.(id, patch); listed = listed.map((candidate) => (candidate.id === id ? { ...candidate, ...patch, project: patch.project === undefined ? candidate.project : patch.project === null ? null : { id: `project-${patch.project}`, name: patch.project } } : candidate)); happened.push({ kind: "updated", ticket: id, patch }) },
    }),
  })
  let station = make()
  const kit = conversationTestKit()
  const requests = requestTestKit({ stations: ["backlog", "asker", "workers"] })
  const draws: BacklogDraw[] = []
  const mail: { id: string; body: string; delivery?: string; requestId?: string }[] = []
  const elsewhere: SessionPeer[] = []
  const among: SessionMailAmongMessage[] = []
  const amongAsked: unknown[] = []
  const spokenThrough = new Map<string, number>()
  const trimmed = new Set<object>()
  const deleted = new Set<string>()
  const withdrawn: { id: string; requestId: string }[] = []
  const turnWaiters: { id: string; resolve: (answer: unknown) => void }[] = []
  let onSent: (() => void) | null = null
  let beforeSpawn: (() => unknown) | null = null
  const mailboxOf = (id: string) => mail.filter((held) => held.id === id).flatMap((held, index) => (trimmed.has(held) ? [] : [{ ...held, revision: index + 1, spoken: index < (spokenThrough.get(id) ?? 0) }]))
  let peersFailure: Error | null = null
  let beforeSend: (() => unknown) | null = null
  const unsteerable = new Set<string>()
  const carries = (refs: readonly SessionPeerRef[] | undefined, ref: SessionPeerRef) => (refs ?? []).some((carried) => carried.kind === ref.kind && carried.id === ref.id)
  const pointsAtBacklog = (refs: readonly SessionRef[] | undefined, ref: SessionPeerRef) => (refs ?? []).some((carried) => carried.kind === ref.kind && carried.id === ref.id && carried.target?.station === "backlog")
  const peers = async (ref: SessionPeerRef) => {
    if (peersFailure !== null) throw peersFailure
    if (![...kit.conversations, ...elsewhere].some((session) => pointsAtBacklog(session.refs, ref)) && !kit.conversations.some((lane) => carries(lane.refs, ref))) throw new RefOutOfReach(ref, `A station asks only for a ref its sessions carry or one that points at it: no session of "backlog" carries the ref ${ref.kind} "${ref.id}".`)
    const standing = new Set(kit.props().map((session) => session.id))
    const own = kit.conversations.filter((lane) => carries(lane.refs, ref)).map((lane): SessionPeer => ({ id: lane.id, callsign: `called-${lane.id}`, displayName: lane.displayName, subtitle: null, refs: lane.refs ?? [], station: { id: "backlog", name: "Backlog" }, archived: !standing.has(lane.id), glance: { ...lane.glance } }))
    return { sessions: [...own, ...elsewhere.filter((peer) => carries(peer.refs, ref))] }
  }
  const minted: { sessionId: string; operations: readonly string[] }[] = []
  const tend = {
    draw: async (draw: BacklogDraw) => { draws.push(draw) },
    grants: { mint: async (grant: { sessionId: string; operations: readonly string[] }) => { minted.push(grant) } },
    manage: () => ({ retire: async () => {} }),
    requests: requests.handle("backlog"),
    sessions: {
      ...kit.sessions,
      spawn: async (input: Parameters<typeof kit.sessions.spawn>[0]) => {
        const hook = beforeSpawn
        beforeSpawn = null
        await hook?.()
        return kit.sessions.spawn(input)
      },
      send: async (input: { id: string; body: string; when: "now" | "running"; requestId?: string }) => {
        const hook = beforeSend
        beforeSend = null
        await hook?.()
        if (input.requestId !== undefined && mail.some((held) => held.id === input.id && held.requestId === input.requestId)) return { delivery: "steer" }
        const peer = elsewhere.find((candidate) => candidate.id === input.id)
        const lane = kit.conversations.find((candidate) => candidate.id === input.id)
        const isRunning = peer === undefined ? lane !== undefined && lane.alive && lane.glance.status === "running" : !peer.archived && peer.glance?.status === "running"
        if (input.when === "running" && !isRunning) throw new TurnNotRunning(input.id)
        if (input.when === "running" && unsteerable.has(input.id)) throw new RunningNeedsSteer(input.id, "unsteerable")
        mail.push(input)
        onSent?.()
        return { delivery: "steer" }
      },
      peers,
      prompt: (input: Parameters<typeof kit.sessions.prompt>[0]) => kit.sessions.prompt(input),
      withdrawMail: async ({ id, requestId }: { id: string; requestId: string }) => {
        const held = mail.filter((each) => each.id === id).find((each, index) => each.requestId === requestId && !trimmed.has(each) && index >= (spokenThrough.get(id) ?? 0))
        if (held === undefined) return { withdrawn: false }
        trimmed.add(held)
        withdrawn.push({ id, requestId })
        return { withdrawn: true }
      },
      mailAmong: async (input: { ref: SessionPeerRef; before: string | null; limit: number }) => {
        amongAsked.push(input)
        await peers(input.ref)
        return { messages: among.slice(-input.limit), older: null }
      },
      messages: async ({ id, afterRevision }: { id: string; afterRevision: number }) => {
        if (deleted.has(id)) throw new SessionNotFound(id)
        const messages = mailboxOf(id).filter((held) => held.revision > afterRevision)
        return { messages, nextRevision: messages.at(-1)?.revision ?? afterRevision }
      },
      await: async ({ session }: { session: { id: string; until: string } }) => {
        if (session.until === "running") return new Promise((resolve) => { turnWaiters.push({ id: session.id, resolve }) })
        return kit.props().some((standing) => standing.id === session.id) ? { kind: "timeout" } : { kind: "session", state: "gone" }
      },
    },
  } as unknown as Tend<BacklogDraw, WorkerCard>
  const machine = "brian@dev.internal"
  const lastActive = new Map<string, string>()
  const ctx = (caller: ActionProps["caller"]): ActionProps => ({ machine, id: "backlog", title: "Backlog", sessions: kit.props().map((session) => ({ ...session, machine, ...(lastActive.has(session.id) ? { lastActiveAt: lastActive.get(session.id)! } : {}) })), ...requests.props("backlog"), fallback: null, signal: new AbortController().signal, caller, checked: null, agentChoice: { kind: "not-requested" } })
  const invoke = (name: string, input: object, caller: ActionProps["caller"] = { kind: "user" }) => {
    const action = station.actions?.[name]
    if (action === undefined) throw new Error(`No action ${name}`)
    return Promise.resolve(action.run(tend, input as never, ctx(caller)))
  }
  const loop = () => station.loop!.run(tend, ctx({ kind: "user" }))
  const worker = await kit.sessions.spawn({ displayName: "worker:spc · Spec THE-1", conversation: { keepAlive: false } })
  return {
    get station() { return station },
    kit, requests, draws, mail, happened, minted, invoke, loop, worker, state, lastActive, workspaces, readied, warmed, tend, profile, ctx, elsewhere, among, amongAsked, listAsked, deskAsked,
    linearAdd: (given: Partial<Ticket> & { id: string }) => { listed = [...listed, ticket(given)] },
    linearSet: (id: string, change: Partial<Ticket>) => { listed = listed.map((candidate) => (candidate.id === id ? { ...candidate, ...change } : candidate)) },
    linearDelete: (id: string) => { trashed.add(id) },
    linearFilterOut: (id: string) => { filteredOut.add(id) },
    failComments: (reason: string) => { commentFailure = reason },
    linearPurge: (id: string) => { listed = listed.filter((candidate) => candidate.id !== id) },
    linearUnreadable: (id: string, isUnreadable: boolean) => { if (isUnreadable) unreadable.add(id); else unreadable.delete(id) },
    linearComments: (id: string, comments: TicketComment[]) => { listed = listed.map((candidate) => (candidate.id === id ? { ...candidate, comments } : candidate)) },
    linearText: (id: string, text: string) => { listed = listed.map((candidate) => (candidate.id === id ? { ...candidate, text } : candidate)) },
    pass: (minutes: number) => { clock += minutes * 60_000 },
    restart: () => { station = make() },
    loseNextCommentReceipt: () => { loseCommentReceipt = true },
    failPeers: (failure: Error | null) => { peersFailure = failure },
    failReads: (failure: Error | null) => { readFailure = failure },
    onNextRead: (hook: () => unknown) => { duringRead = hook },
    onNextSend: (hook: () => unknown) => { beforeSend = hook },
    unsteerable,
    speak: (id: string) => { spokenThrough.set(id, mail.filter((held) => held.id === id).length) },
    deleteSession: (id: string) => { deleted.add(id) },
    startTurn: (id: string) => {
      const at = elsewhere.findIndex((peer) => peer.id === id)
      elsewhere.splice(at, 1, { ...elsewhere[at]!, glance: { ...elsewhere[at]!.glance!, status: "running" } })
      for (const waiter of turnWaiters.filter((each) => each.id === id)) waiter.resolve({ kind: "session", state: "running" })
    },
    onNextSpawn: (hook: () => unknown) => { beforeSpawn = hook },
    nextSend: () => new Promise<void>((resolve) => { onSent = () => { onSent = null; resolve() } }),
    turnWatches: (id: string) => turnWaiters.filter((each) => each.id === id).length,
    mailboxOf,
    withdrawn,
    trim: (id: string) => { for (const held of mail.filter((each) => each.id === id).slice(0, spokenThrough.get(id) ?? 0)) trimmed.add(held) },
    lastDraw: () => draws.at(-1)!,
  }
}

test("a backlog.json an older Tend wrote, without a rules ledger, leaves the board unreadable with the way back and starts nothing, until it is renamed away", async () => {
  const f = await fixture([{ id: "THE-1", status: "inProgress" }])
  const statePath = join(f.state, "tend", "backlog", "backlog.json")
  mkdirSync(dirname(statePath), { recursive: true, mode: 0o700 })
  writeFileSync(statePath, JSON.stringify({ version: 4, switches: { speccing: "on", starting: "on" }, memories: {} }))
  const sentence = "backlog.json was written by an older Tend and carries no rules ledger. Stop its workers in that build, then rename backlog.json away and start this one again."
  await f.loop()
  expect(f.lastDraw()).toMatchObject({ unreadable: sentence, rows: [] })
  await expect(f.invoke("spec", { id: "THE-1" })).rejects.toThrow(sentence)
  await f.loop()
  expect(f.lastDraw()).toMatchObject({ unreadable: sentence, rows: [] })
  expect(f.happened).toEqual([])
  expect(f.kit.props()).toHaveLength(1)
  renameSync(statePath, `${statePath}.pre-rules`)
  await f.loop()
  expect(f.lastDraw()).toMatchObject({ unreadable: null, rows: [{ id: "THE-1" }], switches: { speccing: "off", starting: "off" } })
  expect(f.happened).toEqual([])
  expect(f.kit.props()).toHaveLength(1)
})

const visibleHappened = (f: Awaited<ReturnType<typeof fixture>>) => f.happened.map((event) => event.kind === "commented" ? { ...event, body: specBodyOf(event.body) } : event)

test("who may call what: Brian's presses are his; every verb an agent uses reaches a builder that is Workers' session; every verb an agent can be granted wears a title", async () => {
  const f = await fixture()
  const actions = f.station.actions ?? {}
  const accessOf = (names: string[]) => names.map((name) => actions[name]?.access ?? "missing")
  expect(accessOf(["spec", "start", "open", "post", "keep", "discard", "stop", "notNow", "unmute", "setSwitch", "filters", "refresh", "answer", "buildOnceSpecced", "retrySpec", "retry"])).toEqual(Array(16).fill("user"))
  expect([actions.start?.delegable, actions.buildOnceSpecced?.delegable]).toEqual([true, true])
  expect(Object.fromEntries(["read", "search", "comment", "create", "collaborate", "split", "update", "report", "ask", "ticketNote"].map((name) => [name, actions[name]?.access ?? "missing"]))).toEqual({ read: "all", search: "all", comment: "all", create: "all", collaborate: "all", split: "all", update: "all", report: "all", ask: "all", ticketNote: "all" })
  expect(Object.entries(actions).filter(([, action]) => (action.access === "all" || action.delegable === true) && action.title === undefined).map(([name]) => name)).toEqual([])
  expect(f.station.id).toBe("backlog")
  expect(f.station.machine.transport).toBe("ssh")
})

test("the settleEffect description's example can be called as written", async () => {
  const action = (await fixture()).station.actions!.settleEffect!
  const calls = settleCallsIn(action.description ?? "")
  expect(calls.map(({ station }) => station)).toEqual(["backlog"])
  expect(validateActionInput(action.input ?? {}, calls[0]!.input)).toEqual(calls[0]!.input)
})

test("the Backlog lead opens once beside the page in Backlog's checkout, wears only its own ref, and is granted only Backlog's reads", async () => {
  const f = await fixture()
  await f.loop()
  const opened = await f.invoke("lead", {}) as { sessionId: string }
  expect(await f.invoke("lead", {})).toEqual(opened)
  const lead = f.kit.props().find((session) => session.id === opened.sessionId)!
  expect(lead).toMatchObject({ displayName: "Backlog lead", refs: [{ kind: "backlog-lead", id: "lead" }] })
  expect(f.readied).toContain("monorepo")
  expect(f.minted).toEqual([expect.objectContaining({ sessionId: opened.sessionId, operations: ["read", "explain", "search", "inspectTicket"].map((action) => `actions.backlog.${action}`) })])
  const granted = f.station.sessionCapabilities!.forSession(lead, f.ctx({ kind: "user" })) as readonly { operations: readonly string[] }[]
  expect(granted[0]!.operations).toEqual(expect.arrayContaining(["actions.backlog.read", "actions.backlog.inspectTicket", "actions.backlog.watch"]))
  expect(granted.flatMap((grant) => grant.operations)).not.toContain("actions.backlog.start")
  expect(await f.invoke("inspectTicket", { id: "THE-1" }, agentCaller(opened.sessionId))).toMatchObject({ row: { id: "THE-1" }, workers: [], worker: null })
})

test("an agent can collaborate with Backlog: file a ticket, start speccing it, and arm Starting for the green spec", async () => {
  const f = await fixture()
  await f.loop()
  expect(await f.invoke("collaborate", { title: "Teach Workers to file follow-ups", body: "Worker-found work should enter Backlog.", notes: "Spec the smallest user-visible loop.", priority: "high" }, agentCaller(f.worker.id))).toEqual({ id: "THE-100", speccing: true, startWhenSpecced: true })
  expect(f.happened).toContainEqual({ kind: "created", id: "THE-100", draft: { title: "Teach Workers to file follow-ups", body: "Worker-found work should enter Backlog.", priority: "high" } })
  expect(f.lastDraw().switches).toEqual({ speccing: "off", starting: "on" })
  await f.loop()
  const spec = f.kit.props().find((session) => session.displayName.includes("Spec ticket THE-100"))!
  expect(spec).toBeDefined()
  expect(spec.refs).toEqual([{ kind: "ticket", id: "THE-100", url: "https://linear.app/the/issue/THE-100", target: { station: "backlog", desk: "THE-100" } }, DEADLINES])
  expect(f.lastDraw().rows.find((row) => row.id === "THE-100")).toMatchObject({ headline: "Speccing", sessions: { spec: { id: spec.id } } })
})

test("a Backlog collaboration can leave Starting off when the caller asks for a person to review the spec first", async () => {
  const f = await fixture()
  await f.loop()
  expect(await f.invoke("collaborate", { title: "Hold this for review", startWhenSpecced: false }, agentCaller(f.worker.id))).toEqual({ id: "THE-100", speccing: true, startWhenSpecced: false })
  expect(f.lastDraw().switches).toEqual({ speccing: "off", starting: "off" })
})

test("only the active assignment's worker can file a report; a session with none is refused without asking for an id", async () => {
  const f = await fixture()
  await expect(f.invoke("report", { kind: "spec", body: "## What…", land: true, why: "the ticket names the file" }, agentCaller(f.worker.id))).rejects.toThrow("No current Backlog assignment")
  await expect(f.invoke("report", { kind: "spec", body: "## What…", land: true, why: "the ticket names the file" }, agentCaller(f.worker.id))).rejects.not.toThrow(/\bID\b|assignmentId/)
  await f.loop()
  await f.invoke("spec", { id: "THE-1" })
  await f.loop()
  const spec = f.kit.props().find((session) => session.displayName.includes("Spec ticket THE-1"))!
  const valid = { kind: "spec", body: "## What…", land: true, why: "the ticket names the file" }
  await expect(f.invoke("report", { kind: "done", summary: "A PR", why: "built" }, agentCaller(spec.id))).rejects.toThrow("cannot file done from the spec assignment")
  await expect(f.invoke("report", { kind: "unclear", questions: ["what scope?"] }, agentCaller(spec.id))).rejects.toThrow("cannot file unclear from the spec assignment")
  expect(await f.invoke("report", { ...valid }, agentCaller(spec.id))).toEqual({ accepted: true })
  await expect(f.invoke("report", valid)).rejects.toThrow("Only a worker files a report.")
  await expect(f.invoke("report", { kind: "done" }, agentCaller(spec.id))).rejects.toThrow("needs `summary`")
  await expect(f.invoke("report", { kind: "spec", body: "## What…" }, agentCaller(spec.id))).rejects.toThrow("needs `land`")
  await expect(f.invoke("report", { kind: "unclear", questions: [] }, agentCaller(spec.id))).rejects.toThrow("needs `questions`")
})

test("the same read-only explanation reaches a person and an authorized agent", async () => {
  const f = await fixture([{ id: "THE-1", blockedBy: ["THE-2"] }])
  await f.loop()
  const drawCount = f.draws.length
  const asPerson = await f.invoke("explain", { id: "THE-1" })
  const asAgent = await f.invoke("explain", { id: "THE-1" }, agentCaller(f.worker.id))
  expect(f.station.actions?.explain?.access).toBe("all")
  expect(asPerson).toEqual(asAgent)
  expect(asPerson).toMatchObject({ start: { decision: { kind: "refused", reason: "blocked" } }, spec: { outstanding: [{ id: "spec:THE-1" }] } })
  expect(f.draws).toHaveLength(drawCount)
  expect(f.happened).toEqual([])
})

test("the loop recovers a posted spec with its native comment ID without a press", async () => {
  const f = await fixture()
  await f.loop()
  const { sessionId } = await f.invoke("specWithMe", { id: "THE-1" }) as { sessionId: string }
  f.loseNextCommentReceipt()
  await expect(f.invoke("writeSpec", { id: "THE-1", spec: "## Recovery spec" }, agentCaller(sessionId))).rejects.toThrow("response was lost")
  expect(f.station.actions?.verifyOutcome).toBeUndefined()
  f.pass(2)
  await f.loop()
  expect(f.lastDraw().rows[0]).toMatchObject({ actionError: null, isSpecced: true, spec: { body: "## Recovery spec" } })
  expect(f.happened.filter((event) => event.kind === "commented")).toHaveLength(1)
})

test("the loop reads the source and draws the page: rows on their plates, the switches, the source's name, the filter with its choices, the read's age", async () => {
  const f = await fixture([{ id: "THE-1", title: "Emit Deadline events" }, { id: "THE-2", status: "prioritized" }])
  await f.loop()
  const drawn = f.lastDraw()
  expect(drawn.rows.map((row) => [row.id, row.plate, row.headline, row.project])).toEqual([["THE-1", "now", "No spec", { id: "p1", name: "Deadlines" }], ["THE-2", "next", "No spec", { id: "p1", name: "Deadlines" }]])
  expect(drawn.rows[0]).toMatchObject({ refs: [], askedOn: null, wait: null })
  expect(drawn.switches).toEqual({ speccing: "off", starting: "off" })
  expect(drawn.sources).toEqual(["Linear · THE"])
  expect(drawn.filter).toEqual({
    current: [{ assignee: "me", status: ["triage", "backlog", "prioritized", "inProgress", "inReview"] }, { cycle: "current", status: ["triage", "backlog", "prioritized", "inProgress", "inReview"] }],
    choices: { assignees: [{ id: "u-alan", name: "Alan" }], cycles: [{ number: 42, starts: "2026-09-08", ends: "2026-09-21", relative: "current" }], projects: [{ id: "p1", name: "Deadlines" }] },
    listed: 2,
    cost: null,
  })
  expect(drawn.readAge).toBe(0)
})

test("a filter naming a project Backlog knows by its id asks the source for that one project; any other word is a project's name", async () => {
  const f = await fixture()
  await f.loop()
  f.listAsked.length = 0
  await f.invoke("filters", { clauses: [{ project: "p1" }] })
  await f.invoke("filters", { clauses: [{ project: "Deadlines" }] })
  expect(f.listAsked.map((filter) => filter.clauses.map((clause) => clause.project))).toEqual([[[{ id: "p1" }]], [["Deadlines"]]])
  expect(f.lastDraw().filter.current).toEqual([{ project: "Deadlines", status: [] }])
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

test("a loop pass and an action running at once each read the ticket source through their own activation, never the other's", async () => {
  const state = temp("tend-backlog-activations-")
  const kit = conversationTestKit()
  const tendOf = (name: string) => ({ name, draw: async () => {}, manage: () => ({ retire: async () => {} }), sessions: kit.sessions }) as unknown as Tend<BacklogDraw, WorkerCard> & { name: string }
  const pass = tendOf("pass")
  const action = tendOf("action")
  const indexedBy: string[] = []
  const passFacets = Promise.withResolvers<void>()
  const passMayGoOn = Promise.withResolvers<void>()
  const station = createBacklogStation(createWorkflowProfile(EXAMPLE_WORKFLOW_SETTINGS, stationIoFixture().io), { me: "me", capacity: 5, statePath: join(state, "tend", "backlog", "backlog.json"), branch: "brian", team: "THE", workspaceRepo: "monorepo", productChannel: "product", dueDates: DUE_DATES, followUpQueue: FOLLOW_UP_QUEUE }, {
    environment: { XDG_STATE_HOME: state }, checkoutExists: async () => true, now: () => NOW,
    checkouts: { ready: async () => CHECKOUT, warm: async () => {}, settled: async () => {} },
    tickets: (tend) => ({
      name: "Linear · THE",
      list: async () => [],
      read: async () => { throw new Error("none") },
      search: async () => [],
      projectTickets: async () => [], dueDates: async () => [],
      facets: async () => {
        if (tend === pass) { passFacets.resolve(); await passMayGoOn.promise }
        return { members: [], projects: [], cycles: [] }
      },
      index: async () => { indexedBy.push((tend as unknown as { name: string }).name); return { prefixes: [], projects: [], tickets: [] } },
      comment: async () => "c", create: async () => "x", update: async () => {},
    }),
  })
  const props = { machine: "m", id: "backlog", title: "Backlog", sessions: [], requests: [], asked: [], fallback: null }
  const passing = station.loop!.run(pass, { ...props, signal: new AbortController().signal })
  await passFacets.promise
  await station.actions!.refresh!.run(action, {} as never, { ...props, signal: new AbortController().signal, caller: { kind: "user" }, checked: null, agentChoice: { kind: "not-requested" } })
  passMayGoOn.resolve()
  await passing
  expect(indexedBy).toEqual(["pass"])
})

const reloadedListing = async (state: string): Promise<{ readonly listed: Filter[]; readonly actions: readonly string[] }> => {
  const listed: Filter[] = []
  const again = createBacklogStation(createWorkflowProfile(EXAMPLE_WORKFLOW_SETTINGS, stationIoFixture().io), { me: "me", capacity: 5, statePath: join(state, "tend", "backlog", "backlog.json"), branch: "brian", team: "THE", workspaceRepo: "monorepo", productChannel: "product", dueDates: DUE_DATES, followUpQueue: FOLLOW_UP_QUEUE }, { environment: { XDG_STATE_HOME: state }, checkoutExists: async () => true, now: () => NOW, tickets: () => ({ name: "L", list: async (filter: Filter) => { listed.push(filter); return [] }, read: async () => { throw new Error("none") }, search: async () => [], projectTickets: async () => [], dueDates: async () => [], facets: async () => ({ members: [], projects: [], cycles: [] }), index: async () => ({ prefixes: [], projects: [], tickets: [] }), comment: async () => "c", create: async () => "x", update: async () => {} }) })
  await again.loop!.run({ draw: async () => {}, manage: () => ({ retire: async () => {} }), sessions: conversationTestKit().sessions } as unknown as Tend<BacklogDraw, WorkerCard>, { machine: "m", id: "backlog", title: "Backlog", sessions: [], requests: [], asked: [], fallback: null, signal: new AbortController().signal })
  return { listed, actions: Object.keys(again.actions ?? {}) }
}

const scopePath = (state: string): string => join(state, "tend", "backlog", "backlog.filters.json")

test("the view's filters press is the ticket scope's only writer: the scope is kept on disk, and a reloaded station with no page open lists tickets with it", async () => {
  const f = await fixture()
  await f.loop()
  await f.invoke("filters", { clauses: [{ assignee: "u-alan", cycle: "42", status: ["inProgress"] }] })
  expect(f.lastDraw().filter.current).toEqual([{ assignee: "u-alan", cycle: "42", status: ["inProgress"] }])
  const scope: Filter = { clauses: [{ assignee: { id: "u-alan" }, cycle: { number: 42 }, status: ["inProgress"], project: [] }] }
  expect(JSON.parse(readFileSync(scopePath(f.state), "utf8"))).toEqual({ version: 2, scope })
  const { listed, actions } = await reloadedListing(f.state)
  expect(listed.at(-1)).toEqual(scope)
  expect(listed).not.toContainEqual(DEFAULT_FILTER)
  expect(actions).toContain("filters")
  expect(actions).not.toContain("saveFilters")
  expect(actions).not.toContain("resetFilters")
  expect(f.lastDraw().filter).not.toHaveProperty("saved")
  expect(f.lastDraw().filter).not.toHaveProperty("isDefault")
})

test("a scope file from before keeps its selection as the scope, reshaped in place; its saved default is left to the filter library", async () => {
  const state = temp("tend-backlog-scope-")
  const selected: Filter = { clauses: [{ assignee: "unassigned", cycle: "next", status: ["backlog"], project: [{ id: "p1" }] }] }
  mkdirSync(dirname(scopePath(state)), { recursive: true, mode: 0o700 })
  writeFileSync(scopePath(state), JSON.stringify({ version: 1, selected, saved: DEFAULT_FILTER }))
  const { listed } = await reloadedListing(state)
  expect(listed.at(-1)).toEqual(selected)
  expect(JSON.parse(readFileSync(scopePath(state), "utf8"))).toEqual({ version: 2, scope: selected })
})

test.each([
  ["as written", (_path: string) => {}],
  ["torn by a kill mid-write, NUL bytes after its JSON", (path: string) => { appendFileSync(path, "\0".repeat(10790)) }],
])("a worker's report waits on disk until the tick that takes it: a station built again over the same state root settles it %s, and the worker is not counted as quit", async (_case, tear) => {
  const f = await fixture()
  await f.loop()
  await f.invoke("spec", { id: "THE-1" })
  await f.loop()
  const spec = f.kit.props().find((session) => session.displayName.includes("Spec ticket THE-1"))!
  await f.invoke("report", { kind: "spec", body: "## The spec", land: true, why: "the ticket names the file" }, agentCaller(spec.id))
  f.kit.rest(spec.id)
  tear(join(f.state, "tend", "backlog", "backlog.reports.json"))
  let listed = [ticket({ id: "THE-1", title: "Emit Deadline events" })]
  const again = createBacklogStation(createWorkflowProfile(EXAMPLE_WORKFLOW_SETTINGS, stationIoFixture().io), { me: "me", capacity: 5, statePath: join(f.state, "tend", "backlog", "backlog.json"), branch: "brian", team: "THE", workspaceRepo: "monorepo", productChannel: "product", dueDates: DUE_DATES, followUpQueue: FOLLOW_UP_QUEUE }, { environment: { XDG_STATE_HOME: f.state }, checkoutExists: async () => true, now: () => NOW,
    workers: { workspacesFor: () => f.workspaces },
    tickets: () => ({
      name: "Linear · THE",
      list: async () => listed,
      read: async () => { throw new Error("none") },
      search: async () => [],
      projectTickets: async () => [], dueDates: async () => [],
      facets: async () => ({ members: [], projects: [], cycles: [] }),
      index: async () => ({ prefixes: [], projects: [], tickets: [] }),
      comment: async (id, body) => {
        listed = listed.map((candidate) => (candidate.id === id ? { ...candidate, text: `${candidate.text}\n\n${body}`, comments: [...(candidate.comments ?? []), { id: "c1", body, at: new Date(NOW).toISOString() }] } : candidate))
        return "c1"
      },
      create: async () => "x",
      update: async () => {},
    }),
  })
  const draws: BacklogDraw[] = []
  await again.loop!.run({ draw: async (draw: BacklogDraw) => { draws.push(draw) }, manage: () => ({ retire: async () => {} }), sessions: f.kit.sessions } as unknown as Tend<BacklogDraw, WorkerCard>, { machine: "m", id: "backlog", title: "Backlog", sessions: f.kit.props().map((session) => ({ ...session, machine: "m" })), requests: [], asked: [], fallback: null, signal: new AbortController().signal })
  expect(draws.at(-1)!.rows[0]).toMatchObject({ id: "THE-1", headline: "Specced · the ticket names the file" })
  expect(JSON.parse(await readFile(join(f.state, "tend", "backlog", "backlog.reports.json"), "utf8"))).toEqual([])
})

test("a session's ask on a ticket goes onto it as a comment in the session's name; the next comment answers it and reaches the session as mail; the row waits on the ticket meanwhile, with no dot", async () => {
  const f = await fixture()
  await f.loop()
  const asked = (await f.invoke("ask", { to: { kind: "ticket", id: "THE-1" }, question: "Emit only, or emit and deliver?", about: { kind: "ticket", id: "THE-1" } }, agentCaller(f.worker.id))) as { id: string; words: string }
  expect(asked.words).toContain("Posted on THE-1")
  expect(f.happened).toEqual([{ kind: "commented", ticket: "THE-1", body: "Question from worker:spc · Spec THE-1: Emit only, or emit and deliver?" }])
  expect(f.lastDraw().rows[0]).toMatchObject({ id: "THE-1", wait: "Asked on THE-1", askedOn: null })
  f.linearComments("THE-1", [{ id: "c1", body: "Question from worker:spc · Spec THE-1: Emit only, or emit and deliver?", at: "2026-09-15T10:00:00.000Z" }, { id: "c2", body: "Emit and deliver.", at: "2026-09-15T10:05:00.000Z" }])
  await f.invoke("refresh", {})
  expect(f.mail).toMatchObject([{ id: f.worker.id, body: `Your ask ${asked.id} — "Emit only, or emit and deliver?"\nAnswer: Emit and deliver.\nAnswered in a comment on THE-1.` }])
  expect(f.lastDraw().rows[0]).toMatchObject({ wait: null })
})

test("a session's Slack ask names the message link: the station records the parsed thread and comments the link onto the ticket once", async () => {
  const f = await fixture()
  await f.loop()
  const link = "https://acme.slack.com/archives/C0123456789/p1700000000123456"
  const asked = (await f.invoke("ask", { to: { kind: "slack", link }, question: "Which export format?", about: { kind: "ticket", id: "THE-1" } }, agentCaller(f.worker.id))) as { id: string; to: unknown }
  expect(asked.to).toEqual({ kind: "slack", channel: "C0123456789", thread: "1700000000.123456" })
  expect(f.happened).toEqual([{ kind: "commented", ticket: "THE-1", body: `Asked in Slack: ${link}` }])
  await expect(f.invoke("ask", { to: { kind: "slack", link: "https://acme.slack.com/archives/C0123456789" }, question: "Which export format?", about: { kind: "ticket", id: "THE-1" } }, agentCaller(f.worker.id))).rejects.toThrow("not to a channel")
  expect(f.happened).toHaveLength(1)
})

test("a Slack ask whose ticket comment fails still stands: the ask is recorded and the failure is logged, not thrown", async () => {
  const f = await fixture()
  await f.loop()
  f.failComments("Linear is down")
  const link = "https://acme.slack.com/archives/C0123456789/p1700000000123456"
  const lines: string[] = []
  const original = console.error
  console.error = (...parts: unknown[]) => { lines.push(parts.join(" ")) }
  try {
    const asked = (await f.invoke("ask", { to: { kind: "slack", link }, question: "Which export format?", about: { kind: "ticket", id: "THE-1" } }, agentCaller(f.worker.id))) as { id: string }
    expect(asked.id).toMatch(/^ask:/)
  } finally { console.error = original }
  expect(lines.join("\n")).toContain("Linear is down")
  const aboutNothing = (await f.invoke("ask", { to: { kind: "slack", link }, question: "And the colour?" }, agentCaller(f.worker.id))) as { id: string }
  expect(aboutNothing.id).toMatch(/^ask:/)
})

test("the spec worker's question on its board stands on the ticket's row as Asks you with its options and what each does, refuses another spec while it stands, opens that session, and clears when the answer lands; asking `to: you` here is refused", async () => {
  const f = await fixture()
  await f.loop()
  await f.invoke("spec", { id: "THE-1" })
  await f.loop()
  const spec = f.kit.props().find((session) => session.displayName.includes("Spec ticket THE-1"))!
  await expect(f.invoke("ask", { to: { kind: "you" }, question: "Split into two PRs?", kind: "confirm", about: { kind: "ticket", id: "THE-1" } }, agentCaller(spec.id))).rejects.toThrow("Ask the person with sessions_ask; it puts your question on your board.")
  const lane = f.kit.get(spec.id)
  const asked: SessionAsk = {
    id: "ask:core-1", askedAt: "2026-10-21T14:02:00.000Z", raisedBy: { kind: "agent" }, context: "Speccing THE-1",
    questions: [{ question: "Split into two PRs?", options: [{ label: "Yes", consequence: "Two smaller reviews" }, { label: "No", consequence: "One large review" }], answer: { kind: "words" } }],
    wait: { waits: true }, answer: null,
  }
  lane.asks.push(asked)
  await f.invoke("refresh", {})
  expect(f.lastDraw().rows[0]).toMatchObject({ id: "THE-1", headline: "Asks you · Split into two PRs?", press: "answer", askedOn: spec.id, questions: [{ text: "Split into two PRs?", options: [{ label: "Yes", consequence: "Two smaller reviews" }, { label: "No", consequence: "One large review" }] }] })
  expect(f.lastDraw().rows[0]!.whyNot.spec.join(" ")).toContain("asks you")
  lane.asks.splice(0, 1, { ...asked, answer: { at: "2026-10-21T14:05:00.000Z", by: { kind: "person" }, values: ["Yes"], delivery: { kind: "delivered", at: "2026-10-21T14:05:01.000Z" } } })
  await f.invoke("refresh", {})
  expect(f.lastDraw().rows[0]).toMatchObject({ askedOn: null, questions: [] })
  expect(f.lastDraw().rows[0]!.headline).not.toContain("Asks you")
})

test("an open question to Brian that an older build left in the record moves onto the spec worker's board when Backlog starts, once: the record is marked moved and a second pass asks nothing", async () => {
  const f = await fixture()
  await f.loop()
  await f.invoke("spec", { id: "THE-1" })
  await f.loop()
  const spec = f.kit.props().find((session) => session.displayName.includes("Spec ticket THE-1"))!
  const record = asksRecord({ path: asksPath({ XDG_STATE_HOME: f.state }), now: () => "2026-09-15T10:00:00.000Z" })
  record.open({ id: "ask:old", from: { kind: "session", id: spec.id }, about: { kind: "ticket", id: "THE-1" }, to: { kind: "you" }, question: "Split into two PRs?", kind: "confirm", options: [] })
  const lane = f.kit.get(spec.id)
  const sessions = { ...f.kit.sessions, ask: async (id: string, request: SessionAskRequest): Promise<SessionAsk> => {
    const raised: SessionAsk = { id: `ask:core-${lane.asks.length + 1}`, askedAt: "2026-10-21T14:02:00.000Z", raisedBy: { kind: "station", stationId: "backlog" }, context: request.context, questions: request.questions.map((question) => ({ question: question.question, options: question.options, answer: { kind: "words" } })), wait: { waits: true }, answer: null }
    lane.asks.push(raised)
    return raised
  } }
  const again = createBacklogStation(createWorkflowProfile(EXAMPLE_WORKFLOW_SETTINGS, stationIoFixture().io), { me: "me", capacity: 5, statePath: join(f.state, "tend", "backlog", "backlog.json"), branch: "brian", team: "THE", workspaceRepo: "monorepo", productChannel: "product", dueDates: DUE_DATES, followUpQueue: FOLLOW_UP_QUEUE }, { environment: { XDG_STATE_HOME: f.state }, checkoutExists: async () => true, now: () => NOW, tickets: () => ({ name: "L", list: async () => [], read: async () => { throw new Error("none") }, search: async () => [], projectTickets: async () => [], dueDates: async () => [], facets: async () => ({ members: [], projects: [], cycles: [] }), index: async () => ({ prefixes: [], projects: [], tickets: [] }), comment: async () => "c", create: async () => "x", update: async () => {} }) })
  const pass = () => again.loop!.run({ draw: async () => {}, manage: () => ({ retire: async () => {} }), sessions } as unknown as Tend<BacklogDraw, WorkerCard>, { machine: "m", id: "backlog", title: "Backlog", sessions: f.kit.props(), requests: [], asked: [], fallback: null, signal: new AbortController().signal })
  await pass()
  expect(lane.asks.map((ask) => [ask.raisedBy, ask.context, ask.questions[0]!.question, ask.questions[0]!.options.map((option) => option.label), ask.wait])).toEqual([[{ kind: "station", stationId: "backlog" }, "Moved from Backlog's earlier question.", "Split into two PRs?", ["Yes", "No"], { waits: true }]])
  expect(record.find("ask:old")?.movedTo).toBe("ask:core-1")
  expect(record.openAsks()).toEqual([])
  await pass()
  expect(lane.asks).toHaveLength(1)
})

test("a spec worker's open question on its board holds Start through the station: Start names the question and delegates nothing while it stands, and delegates once it is answered", async () => {
  const f = await fixture()
  await f.loop()
  await f.invoke("spec", { id: "THE-1" })
  await f.loop()
  const spec = f.kit.props().find((session) => session.displayName.includes("Spec ticket THE-1"))!
  await f.invoke("report", { kind: "spec", body: "## The spec", land: true, why: "the ticket is one file" }, agentCaller(spec.id))
  f.kit.rest(spec.id)
  f.pass(2)
  await f.loop()
  const lane = f.kit.get(spec.id)
  const asked: SessionAsk = {
    id: "ask:core-1", askedAt: "2026-10-21T14:02:00.000Z", raisedBy: { kind: "agent" }, context: "Speccing THE-1",
    questions: [{ question: "Split into two PRs?", options: [], answer: { kind: "words" } }], wait: { waits: false, assumption: "No" }, answer: null,
  }
  lane.asks.push(asked)
  await f.invoke("refresh", {})
  expect(f.lastDraw().rows[0]!.whyNot.start.join(" ")).toContain("asks you")
  await expect(f.invoke("start", { id: "THE-1" })).rejects.toThrow(/Cannot start THE-1: .*asks you/)
  await f.loop()
  expect(f.requests.props("backlog").asked).toEqual([])
  lane.asks.splice(0, 1, { ...asked, answer: { at: "2026-10-21T14:05:00.000Z", by: { kind: "person" }, values: ["Yes"], delivery: { kind: "delivered", at: "2026-10-21T14:05:01.000Z" } } })
  await f.invoke("refresh", {})
  expect(f.lastDraw().rows[0]!.whyNot.start.join(" ")).not.toContain("asks you")
  await f.invoke("start", { id: "THE-1" })
  await f.loop()
  expect(f.requests.props("backlog").asked).toHaveLength(1)
})

test("the spec session Brian presses for is spawned wearing its ticket — THE-1, its page, this desk — so the sidebar nests it under the row and an ask of its own is about the ticket unasked", async () => {
  const f = await fixture()
  await f.loop()
  await f.invoke("spec", { id: "THE-1" })
  await f.loop()
  const spec = f.kit.props().find((session) => session.displayName.includes("Spec ticket THE-1"))!
  expect(spec.refs).toEqual([{ kind: "ticket", id: "THE-1", url: "https://linear.app/the/issue/THE-1", target: { station: "backlog", desk: "THE-1" } }, DEADLINES])
  expect(f.lastDraw().rows[0]).toMatchObject({ id: "THE-1", headline: "Speccing", sessions: { spec: { id: spec.id } } })
})

test("a builder Backlog asks Workers for wears its ticket's project beside the ticket, opening the project's desk here; a ticket in no project joins none", async () => {
  const f = await fixture([{ id: "THE-1", title: "Emit Deadline events" }, { id: "THE-2", title: "Loose end", project: null }])
  await f.loop()
  for (const id of ["THE-1", "THE-2"]) {
    await f.invoke("keep", { id })
    await f.invoke("start", { id })
  }
  await f.loop()
  const asked = f.requests.props("backlog").asked.filter((request) => request.kind === "delegate").map((request) => (request.input as { refs: unknown[] }).refs)
  expect(asked).toEqual([
    [{ kind: "ticket", id: "THE-1", url: "https://linear.app/the/issue/THE-1", target: { station: "backlog", desk: "THE-1" } }, DEADLINES],
    [{ kind: "ticket", id: "THE-2", url: "https://linear.app/the/issue/THE-2", target: { station: "backlog", desk: "THE-2" } }],
  ])
})

test("Brian's words on Spec are not the station's brief: the spec worker is briefed by Backlog, then hears his words as his own turn", async () => {
  const f = await fixture()
  await f.loop()
  await f.invoke("spec", { id: "THE-1", instruction: "Prefer the existing queue." })
  await f.loop()
  const spec = f.kit.props().find((session) => session.displayName.includes("Spec ticket THE-1"))!
  const brief = String(f.kit.conversations.find((conversation) => conversation.id === spec.id)?.details.prompt)
  expect(brief).toContain("Spec ticket THE-1")
  expect(brief).not.toContain("Prefer the existing queue.")
  expect(f.kit.get(spec.id).prompts.slice(1)).toEqual([{ delivery: "steer", message: "Prefer the existing queue.", recall: "Prefer the existing queue." }])
})

test("Brian's words on Start are not the builder's brief: the delegation carries them beside it, for Workers to say as his own turn", async () => {
  const f = await fixture([{ id: "THE-1", title: "Emit Deadline events" }])
  await f.loop()
  await f.invoke("keep", { id: "THE-1" })
  await f.invoke("start", { id: "THE-1", instruction: "Start on the decoder first." })
  await f.loop()
  const [asked] = f.requests.props("backlog").asked
  const input = asked!.input as { goal: string; instruction?: string }
  expect(input.goal).toContain("Build ticket THE-1")
  expect(input.goal).not.toContain("Start on the decoder first.")
  expect(input.instruction).toBe("Start on the decoder first.")
})

test("a spec worker the person stops from the chat failed nothing: Backlog's roster carries the turn end, and the row never counts his stops as failures", async () => {
  const f = await fixture()
  await f.loop()
  await f.invoke("spec", { id: "THE-1" })
  await f.loop()
  const spec = f.kit.props().find((session) => session.displayName.includes("Spec ticket THE-1"))!
  for (let turns = 1; turns <= 5; turns += 1) {
    f.kit.rest(spec.id)
    const lane = f.kit.get(spec.id)
    lane.glance = { ...lane.glance, turnEnd: { kind: "interrupted", by: "person" } }
    f.pass(1)
    await f.loop()
  }
  expect(f.lastDraw().rows[0]?.headline).not.toMatch(/^Failed/)
})

test("a spec worker that gave up needs Brian only once it has failed four times, as the row says it", async () => {
  const f = await fixture()
  await f.loop()
  await f.invoke("spec", { id: "THE-1" })
  await f.loop()
  const spec = f.kit.props().find((session) => session.displayName.includes("Spec ticket THE-1"))!
  await f.invoke("report", { kind: "failed", reason: "no access to the repo" }, agentCaller(spec.id))
  await f.loop()
  expect(f.lastDraw().rows[0]).toMatchObject({ headline: "Speccing", state: "working" })
  for (let failures = 2; failures <= 4; failures += 1) {
    await f.invoke("report", { kind: "failed", reason: "still no access" }, agentCaller(spec.id))
    await f.loop()
  }
  expect(f.lastDraw().rows[0]).toMatchObject({ id: "THE-1", headline: "Failed 4 times · still no access", state: "needs" })
})

test("Spec stands is an action of the station: a ticket changed since its spec is specced at today's text on the press, no worker starts and no comment is written", async () => {
  const f = await fixture()
  await f.loop()
  await f.invoke("spec", { id: "THE-1" })
  await f.loop()
  const spec = f.kit.props().find((session) => session.displayName.includes("Spec ticket THE-1"))!
  await f.invoke("report", { kind: "spec", body: "## The spec", land: true, why: "the ticket is one file" }, agentCaller(spec.id))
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
  await f.invoke("report", { kind: "spec", body: "## The spec\nOne file.", land: true, why: "the ticket is one file" }, agentCaller(spec.id))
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
    index: INDEX,
  })
})

test("beside its items each tick publishes the source's index, whatever the filter: a ticket the filter leaves out — done, or a teammate's — still names its project, and with no file there is no index", async () => {
  const f = await fixture([{ id: "THE-1", title: "Emit Deadline events" }])
  const path = join(f.state, "tend", "backlog", "items.json")
  expect(projectIndexOf(await readItems(path))).toBe(NO_PROJECTS)
  await f.loop()
  const index = projectIndexOf(await readItems(path))
  expect(index.prefixes).toEqual(["THE"])
  expect(index.projects).toEqual([{ id: "p1", name: "Deadlines" }, { id: "p0", name: "Shipped" }])
  expect(index.projectOf("THE-80")).toEqual({ kind: "project", project: { id: "p0", name: "Shipped" } })
  expect(index.projectOf("THE-1")).toEqual({ kind: "project", project: { id: "p1", name: "Deadlines" } })
  expect(index.projectOf("THE-81")).toEqual({ kind: "unknown" })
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
  const asker = f.requests.handle("asker")
  await asker.open({ to: "backlog", id: "apply-report-1", kind: APPLY_REPORT, input })
  await f.loop()
  expect(f.happened).toEqual([{ kind: "updated", ticket: "THE-1", patch: { status: "done" } }])
  expect(f.requests.props("asker").asked.find((request) => request.id === "apply-report-1")?.outcome).toMatchObject({
    state: "settled",
    result: { applyId: "apply-report-1", outcomes: [
      { changeId: "change-status", status: "applied" },
      { changeId: "change-estimate", status: "refused", detail: "Backlog's ticket source does not support estimates." },
      { changeId: "change-hidden", status: "refused", detail: "This ticket is not among Backlog's currently published tickets." },
    ] },
  })
  await asker.open({ to: "backlog", id: "apply-report-1", kind: APPLY_REPORT, input })
  await f.loop()
  expect(f.happened).toHaveLength(1)
})

test("a resolve-name request waiting for Backlog is settled on its tick with Backlog's own source: words naming one of its items answer with it, anything else with none", async () => {
  const f = await fixture([{ id: "THE-1", title: "Emit Deadline events" }])
  const asker = f.requests.handle("asker")
  await asker.open({ to: "backlog", kind: RESOLVE_NAME, input: { words: "emit deadline events" }, id: "resolve-b-1" })
  await asker.open({ to: "backlog", kind: RESOLVE_NAME, input: { words: "Close the loop" }, id: "resolve-b-2" })
  await f.loop()
  const outcomeOf = (id: string) => f.requests.props("asker").asked.find((request) => request.id === id)?.outcome
  expect(outcomeOf("resolve-b-1")).toMatchObject({ state: "settled", result: { item: { kind: "ticket", id: "THE-1", key: "THE-1", title: "Emit Deadline events", isDone: false, url: "https://linear.app/the/issue/THE-1", repository: "monorepo" }, source: "Linear · THE" } })
  expect(outcomeOf("resolve-b-2")).toMatchObject({ state: "settled", result: { item: null, source: "Linear · THE" } })
})

test("a file-ticket request Brian pressed for in another station is settled on Backlog's tick by filing the ticket with its own source; words that are no title are refused with the reason", async () => {
  const f = await fixture([{ id: "THE-1", title: "Emit Deadline events" }])
  const asker = f.requests.handle("asker")
  await asker.open({ to: "backlog", kind: FILE_TICKET, input: { title: "A richer station layout" }, id: "file-l-1" })
  await asker.open({ to: "backlog", kind: FILE_TICKET, input: { title: " " }, id: "file-l-2" })
  await f.loop()
  const outcomeOf = (id: string) => f.requests.props("asker").asked.find((request) => request.id === id)?.outcome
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
  const asker = f.requests.handle("asker")
  await asker.open({ to: "backlog", kind: FILE_TICKET, input: { title: "A richer station layout" }, id: "file-l-1" })
  await asker.open({ to: "backlog", kind: FILE_TICKET, input: { title: "A calmer header" }, id: "file-l-2" })
  const drawn = f.draws.length
  await f.loop()
  expect(created).toBe(1)
  const asked = f.requests.props("asker").asked
  expect(asked.map((request) => [request.id, request.outcome.state === "refused" ? request.outcome.refusal : request.outcome.state])).toEqual([["file-l-1", "Not a ticket after all."], ["file-l-2", "Nor this one."]])
  expect(f.draws.length).toBe(drawn + 1)
})

test("a file-ticket the old on-disk queue already answered is answered through the verb as its file says once its asker re-opens it — no second ticket is filed — and a request of a kind Backlog reads not is refused, saying so", async () => {
  const f = await fixture([{ id: "THE-1", title: "Emit Deadline events" }])
  const filed = { item: { kind: "ticket", id: "THE-7", key: "THE-7", title: "A richer station layout", isDone: false, url: "" }, source: "Linear · THE" }
  const old = join(f.state, "tend", "requests", "backlog")
  mkdirSync(old, { recursive: true })
  writeFileSync(join(old, "file-l-1.json"), JSON.stringify({ id: "file-l-1", kind: FILE_TICKET, from: "asker", to: "backlog", input: { title: "A richer station layout" }, openedAt: "2026-09-21T12:00:00.000Z", outcome: { state: "settled", result: filed, at: "2026-09-21T12:01:00.000Z" } }))
  const asker = f.requests.handle("asker")
  await asker.open({ to: "backlog", kind: FILE_TICKET, input: { title: "A richer station layout" }, id: "file-l-1" })
  await asker.open({ to: "backlog", kind: "delegate", input: {}, id: "stray-1" })
  await f.loop()
  const asked = f.requests.props("asker").asked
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
  const old = join(f.state, "tend", "requests", "workers")
  mkdirSync(old, { recursive: true })
  writeFileSync(join(old, `${asked!.id}.json`), JSON.stringify({ id: asked!.id, kind: "delegate", from: "backlog", to: "workers", input: asked!.input, openedAt: asked!.openedAt, outcome: { state: "settled", result: { slot: "slot-1" }, at: "2026-09-15T10:01:00.000Z" } }))
  const daemon = requestTestKit({ stations: ["backlog", "workers"] })
  const entries = [{ slot: "slot-1", sessionId: "sess-builder", role: "frontline" as const, supervisor: null, root: "slot-1", origin: { kind: "station" as const, stationId: "backlog", goal: "Build THE-1" }, goal: "Build THE-1" }]
  const listed = [ticket({ id: "THE-1", title: "Emit Deadline events" })]
  const again = createBacklogStation(createWorkflowProfile(EXAMPLE_WORKFLOW_SETTINGS, stationIoFixture().io), { me: "me", capacity: 5, statePath: join(f.state, "tend", "backlog", "backlog.json"), branch: "brian", team: "THE", workspaceRepo: "monorepo", productChannel: "product", dueDates: DUE_DATES, followUpQueue: FOLLOW_UP_QUEUE }, { environment: { XDG_STATE_HOME: f.state },
    checkoutExists: async () => true,
    now: () => NOW + 60_000,
    entries: async () => entries,
    workers: { workspacesFor: () => f.workspaces },
    tickets: () => ({ name: "Linear · THE", list: async () => listed, read: async () => listed[0]!, search: async () => [], projectTickets: async () => [], dueDates: async () => [], facets: async () => ({ members: [], projects: [], cycles: [] }), index: async () => ({ prefixes: [], projects: [], tickets: [] }), comment: async () => "c1", create: async () => "x", update: async () => {} }),
  })
  const draws: BacklogDraw[] = []
  const tend = { draw: async (draw: BacklogDraw) => { draws.push(draw) }, manage: () => ({ retire: async () => {} }), requests: daemon.handle("backlog"), sessions: f.kit.sessions } as unknown as Tend<BacklogDraw, WorkerCard>
  const ctx = (): ActionProps => ({ machine: "m", id: "backlog", title: "Backlog", sessions: f.kit.props().map((session) => ({ ...session, machine: "m" })), ...daemon.props("backlog"), fallback: null, signal: new AbortController().signal, caller: { kind: "user" }, checked: null, agentChoice: { kind: "not-requested" } })
  await again.loop!.run(tend, ctx())
  expect(daemon.props("backlog").asked.map((request) => request.id)).toEqual([asked!.id])
  expect(draws.at(-1)!.rows[0]).toMatchObject({ id: "THE-1", sessions: { start: { handle: asked!.id } } })
  const workers = { tend: { requests: daemon.handle("workers") }, ctx: { id: "workers", ...daemon.props("workers"), fallback: null, signal: new AbortController().signal } }
  await answerCarried(workers, legacyQueue("workers", join(f.state, "tend", "requests")), ["delegate"])
  await again.loop!.run(tend, ctx())
  expect(draws.at(-1)!.rows[0]).toMatchObject({ id: "THE-1", sessions: { start: { id: "sess-builder", handle: asked!.id } } })
  await expect(Promise.resolve(again.actions!.start!.run(tend, { id: "THE-1" } as never, ctx()))).rejects.toThrow("a builder is on it")
  expect(daemon.props("backlog").asked.map((request) => request.id)).toEqual([asked!.id])
})


test("a started ticket files under the project Linear names for it now, though its builder's session still wears the project the ticket left", async () => {
  const state = temp("tend-backlog-state-")
  const daemon = requestTestKit({ stations: ["backlog", "workers"] })
  let entries: RosterEntry[] = []
  const listed = [ticket({ id: "THE-1", title: "Emit Deadline events" }), ticket({ id: "THE-2", title: "Read the deadline" })]
  const workspaces: ManagedWorkspaces = { prepare: async ({ slot, repository, branch }) => ({ slot, repository, branch: branch ?? "main", checkout: `/work/${slot}`, head: "0000000", created: false }), remove: async () => {}, list: async () => [], pruneSpares: async () => {} }
  const station = createBacklogStation(createWorkflowProfile(EXAMPLE_WORKFLOW_SETTINGS, stationIoFixture().io), { me: "me", capacity: 5, statePath: join(state, "tend", "backlog", "backlog.json"), branch: "brian", team: "THE", workspaceRepo: "monorepo", productChannel: "product", dueDates: DUE_DATES, followUpQueue: FOLLOW_UP_QUEUE }, {
    environment: { XDG_STATE_HOME: state },
    checkoutExists: async () => true,
    now: () => NOW,
    entries: async () => entries,
    workers: { workspacesFor: () => workspaces },
    tickets: () => ({ name: "Linear · THE", list: async () => listed, read: async (id) => listed.find((candidate) => candidate.id === id)!, search: async () => [], projectTickets: async () => [], dueDates: async () => [], facets: async () => ({ members: [], projects: [{ id: "p1", name: "Deadlines" }, { id: "p0", name: "Shipped" }], cycles: [] }), index: async () => INDEX, comment: async () => "c1", create: async () => "x", update: async () => {} }),
  })
  const kit = conversationTestKit()
  const draws: BacklogDraw[] = []
  const tend = { draw: async (draw: BacklogDraw) => { draws.push(draw) }, manage: () => ({ retire: async () => {} }), requests: daemon.handle("backlog"), sessions: kit.sessions } as unknown as Tend<BacklogDraw, WorkerCard>
  const ctx = (): ActionProps => ({ machine: "m", id: "backlog", title: "Backlog", sessions: kit.props().map((session) => ({ ...session, machine: "m" })), ...daemon.props("backlog"), fallback: null, signal: new AbortController().signal, caller: { kind: "user" }, checked: null, agentChoice: { kind: "not-requested" } })
  await station.loop!.run(tend, ctx())
  await station.actions!.keep!.run(tend, { id: "THE-1" } as never, ctx())
  await station.actions!.start!.run(tend, { id: "THE-1" } as never, ctx())
  await station.loop!.run(tend, ctx())
  await launchRequested({ tend: { requests: daemon.handle("workers") }, ctx: { id: "workers", ...daemon.props("workers") } }, async (request) => {
    entries = [{ slot: "slot-1", sessionId: "sess-builder", role: "frontline", supervisor: null, root: "slot-1", origin: { kind: "station", stationId: "backlog", goal: request.input.goal }, goal: request.input.goal, launch: { workspace: request.input.workspace as WorkerLaunch["workspace"], refs: [...(request.input.refs ?? []).filter((ref) => ref.kind !== "project"), { kind: "project", id: "p0" }] } }]
    return { slot: "slot-1" }
  })
  await station.loop!.run(tend, ctx())
  const drawn = draws.at(-1)!
  expect(drawn.rows.map((row) => [row.id, row.project?.name ?? null])).toEqual([["THE-1", "Deadlines"], ["THE-2", "Deadlines"]])
  expect(drawn.projects).toEqual([{ id: "p1", name: "Deadlines" }])
})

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
    DEADLINES,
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
  const written = await f.invoke("writeSpec", { title: "A calmer header", body: "The header shouts.", spec: "## The spec\nQuieter." }, agentCaller(sessionId))
  expect(written).toMatchObject({ id: "THE-100", specced: true })
  expect(visibleHappened(f)).toContainEqual({ kind: "commented", ticket: "THE-100", body: "## The spec\nQuieter." })
  expect(conversationOf(f, sessionId)).toMatchObject({ displayName: "Spec · THE-100", subtitle: "A calmer header", refs: [{ kind: "spec-conversation", id: "THE-100" }, { kind: "ticket", id: "THE-100", url: "https://linear.app/the/issue/THE-100", target: { station: "backlog", desk: "THE-100" } }, DEADLINES] })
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
  const written = await f.invoke("writeSpec", { id: "THE-1", spec: "## Spec" }, agentCaller(sessionId)) as { words: string }
  expect(written.words).not.toContain("Start")
  expect(written.words).toContain("posted on THE-1")
})

test("a ticket specced in a conversation is started by the Starting switch like any specced ticket, while the conversation still stands; with Starting off it waits for Brian's Start", async () => {
  const f = await fixture()
  await f.loop()
  const one = await f.invoke("specWithMe", { id: "THE-1" }) as { sessionId: string }
  await f.invoke("writeSpec", { id: "THE-1", spec: "## Spec one" }, agentCaller(one.sessionId))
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
  await f.invoke("writeSpec", { id: "THE-1", spec: "## Spec" }, agentCaller(sessionId))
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

test("a spec conversation that wrote its spec leaves the board once its program rests; mid-turn, or idle with its program still up, it stays", async () => {
  const f = await fixture()
  await f.loop()
  const { sessionId } = await f.invoke("specWithMe", { id: "THE-1" }) as { sessionId: string }
  await f.invoke("writeSpec", { id: "THE-1", spec: "## Spec" }, agentCaller(sessionId))
  f.pass(1)
  await f.loop()
  expect(f.kit.props().map((session) => session.id)).toContain(sessionId)
  f.kit.settle(sessionId)
  f.pass(1)
  await f.loop()
  expect(f.kit.props().map((session) => session.id)).toContain(sessionId)
  f.kit.rest(sessionId)
  f.pass(1)
  await f.loop()
  expect(f.kit.props().map((session) => session.id)).not.toContain(sessionId)
})

test("a Backlog builder untouched for three days leaves the board; the Backlog lead, untouched as long, stays", async () => {
  const f = await fixture()
  await f.loop()
  const { sessionId: lead } = await f.invoke("lead", {}) as { sessionId: string }
  const roster = createWorkerRoster({ root: defaultRosterRoot({ XDG_STATE_HOME: f.state }, f.profile.state.namespace("backlog")), catalog: f.profile.repositories.catalog, upkeep: { now: () => 0, warn: () => {} } })
  await roster.mutate(() => ({ entries: [{ slot: "spc", role: "background", origin: { kind: "station", stationId: "backlog", goal: "Spec THE-1" }, supervisor: null, root: "spc", goal: "Spec THE-1", sessionId: f.worker.id, workspace: { mode: "conversation" }, createdAt: new Date(NOW).toISOString() }], result: undefined }))
  f.kit.rest(f.worker.id)
  f.kit.rest(lead)
  const longAgo = new Date(NOW - 3 * 24 * 60 * 60_000).toISOString()
  f.lastActive.set(f.worker.id, longAgo)
  f.lastActive.set(lead, longAgo)
  await f.loop()
  expect(f.kit.props().map((session) => session.id)).not.toContain(f.worker.id)
  expect(f.kit.props().map((session) => session.id)).toContain(lead)
})

test("a spec conversation whose ticket has no spec yet stays on the board when its turn ends", async () => {
  const f = await fixture()
  await f.loop()
  const { sessionId } = await f.invoke("specWithMe", { id: "THE-1" }) as { sessionId: string }
  f.kit.settle(sessionId)
  f.pass(1)
  await f.loop()
  expect(f.kit.props().map((session) => session.id)).toContain(sessionId)
})

test("on a filed ticket the write posts the spec on it and specs it; naming both a ticket and a new title is refused", async () => {
  const f = await fixture()
  await f.loop()
  const { sessionId } = await f.invoke("specWithMe", { id: "THE-1" }) as { sessionId: string }
  await expect(f.invoke("writeSpec", { id: "THE-1", title: "Another", spec: "## Spec" }, agentCaller(sessionId))).rejects.toThrow("not both")
  expect(await f.invoke("writeSpec", { id: "THE-1", spec: "## Spec" }, agentCaller(sessionId))).toMatchObject({ id: "THE-1", specced: true })
  expect(visibleHappened(f)).toEqual([{ kind: "commented", ticket: "THE-1", body: "## Spec" }])
  expect(f.lastDraw().rows[0]).toMatchObject({ id: "THE-1", isSpecced: true })
})

test("only a spec conversation writes a spec this way: a lane's worker files its report, and Brian posts through his presses", async () => {
  const f = await fixture()
  await f.loop()
  await expect(f.invoke("writeSpec", { id: "THE-1", spec: "## Spec" }, agentCaller(f.worker.id))).rejects.toThrow("Only a spec conversation writes a spec this way")
  await expect(f.invoke("writeSpec", { id: "THE-1", spec: "## Spec" })).rejects.toThrow("Only a spec conversation writes a spec this way")
  expect(f.happened).toEqual([])
})

test("a spec conversation changes the ticket's body and project when the person asks, straight to the source: it is the person's word, not a held proposal", async () => {
  const f = await fixture()
  await f.loop()
  const { sessionId } = await f.invoke("specWithMe", { id: "THE-1" }) as { sessionId: string }
  expect(conversationOf(f, sessionId).details.prompt).toContain("`actions.backlog.update` and `{id, patch}`")
  await f.invoke("writeSpec", { id: "THE-1", spec: "## Spec" }, agentCaller(sessionId))
  expect(await f.invoke("update", { id: "THE-1", patch: { body: "## Spec", project: "Roles for Managing Widgets" } }, agentCaller(sessionId))).toMatchObject({ waits: false })
  expect(f.happened).toContainEqual({ kind: "updated", ticket: "THE-1", patch: { body: "## Spec", project: "Roles for Managing Widgets" } })
})

test("a spec conversation reaches Backlog's reads, its spec, the ticket's fields, notes for other tickets and its own session, and nothing else; every other session is left to the delegation", async () => {
  const f = await fixture()
  await f.loop()
  const { sessionId } = await f.invoke("newTicket", {}) as { sessionId: string }
  const glance = (id: string) => ({ ...f.kit.props().find((session) => session.id === id)!, machine: "m" })
  const ctx = { machine: "m", id: "backlog", title: "Backlog", sessions: [], requests: [], asked: [], fallback: null, signal: new AbortController().signal }
  expect(await f.station.sessionCapabilities!.forSession(glance(sessionId), ctx)).toEqual([
    { operations: ["actions.backlog.read", "actions.backlog.search", "actions.backlog.writeSpec", "actions.backlog.update", "actions.backlog.ticketNote", ...SCHEDULED_SEND_GRANTS], resources: ["@action"] },
    { operations: ["sessions.draw", "sessions.messages", "sessions.await"], resources: [sessionId] },
    { operations: ["sessions.await"], resources: ["@tool"] },
  ])
  expect(await f.station.sessionCapabilities!.forSession(glance(f.worker.id), ctx)).toEqual([])
})

const FILED = { placement: { kind: "backlog-default" }, flow: { kind: "file" } } as const

test("a file-and-spec request in the file flow files the ticket with its notes as the body, opens no conversation, and is settled as filed: the spec waits for a Spec press", async () => {
  const f = await fixture()
  const asker = f.requests.handle("asker")
  await asker.open({ to: "backlog", kind: FILE_AND_SPEC, input: { title: "A calmer header", notes: "The header shouts at me every morning.", ...FILED }, id: "spec-h-1" })
  for (let passes = 0; passes < 3; passes += 1) {
    f.pass(5)
    await f.loop()
  }
  const outcome = f.requests.props("asker").asked.find((request) => request.id === "spec-h-1")!.outcome
  expect(outcome).toMatchObject({ state: "settled", result: { item: { kind: "ticket", id: "THE-100", key: "THE-100", title: "A calmer header", isDone: false, url: "", repository: "monorepo" }, source: "Linear · THE", spec: { kind: "filed" } } })
  expect(f.happened.filter((event) => event.kind === "updated")).toEqual([{ kind: "updated", ticket: "THE-100", patch: { body: "The header shouts at me every morning." } }])
  expect(f.kit.conversations.filter((session) => session.displayName.includes("THE-100"))).toEqual([])
  const pressed = await f.invoke("specWithMe", { id: "THE-100" }) as { sessionId: string }
  expect(conversationOf(f, pressed.sessionId).displayName).toBe("Spec · THE-100")
})

test("a request an older sender stored in the interview flow files like the file flow and opens no conversation", async () => {
  const f = await fixture()
  await f.requests.handle("asker").open({ to: "backlog", kind: FILE_AND_SPEC, input: { title: "Flaky: e2e", placement: { kind: "backlog-default" }, flow: { kind: "interview" } }, id: "spec-old-1" })
  f.pass(1)
  await f.loop()
  expect(f.requests.props("asker").asked.find((request) => request.id === "spec-old-1")!.outcome).toMatchObject({ state: "settled", result: { item: { id: "THE-100" }, spec: { kind: "filed" } } })
  expect(f.happened.filter((event) => event.kind === "updated")).toEqual([])
  expect(f.kit.conversations.filter((session) => session.displayName.includes("THE-100"))).toEqual([])
})

test("an automated file-and-spec builds itself: an agent specs the ticket in its project, no interview, the ticket goes into Now, and once the spec lands a Worker starts on that ticket only — an unrelated specced ticket in Now waits, and Starting stays off", async () => {
  const f = await fixture()
  await f.loop()
  const one = await f.invoke("specWithMe", { id: "THE-1" }) as { sessionId: string }
  await f.invoke("writeSpec", { id: "THE-1", spec: "## Spec one" }, agentCaller(one.sessionId))
  f.pass(1)
  await f.loop()
  const asker = f.requests.handle("asker")
  await asker.open({ to: "backlog", kind: FILE_AND_SPEC, input: { title: "Flaky: e2e / checkout.spec.ts", notes: "It passed on rerun.", placement: { kind: "project", team: "the", project: "Deadlines" }, flow: { kind: "build" } }, id: "spec-flake-1" })
  f.pass(1)
  await f.loop()
  expect(f.requests.props("asker").asked.find((request) => request.id === "spec-flake-1")!.outcome).toMatchObject({ state: "settled", result: { item: { id: "THE-100" }, spec: { kind: "build" } } })
  expect(f.happened.filter((event) => event.kind === "updated")).toEqual([
    { kind: "updated", ticket: "THE-100", patch: { project: "Deadlines", body: "It passed on rerun.", status: "inProgress" } },
  ])
  expect(f.kit.conversations.filter((each) => each.displayName === "Spec · THE-100")).toEqual([])
  f.pass(1)
  await f.loop()
  const spec = f.kit.props().find((session) => session.displayName.includes("Spec ticket THE-100"))!
  expect(spec).toBeDefined()
  await f.invoke("report", { kind: "spec", body: "## Make checkout.spec.ts reliable", land: true, why: "the run names the test" }, agentCaller(spec.id))
  f.kit.rest(spec.id)
  for (let passes = 0; passes < 3; passes += 1) {
    f.pass(1)
    await f.loop()
  }
  const delegated = f.requests.props("backlog").asked.filter((request) => request.kind === "delegate").map((request) => (request.input as { refs: { id: string }[] }).refs[0]!.id)
  expect(delegated).toEqual(["THE-100"])
  expect(f.lastDraw().switches).toEqual({ speccing: "off", starting: "off" })
})

test("a follow-up filed to build no longer starts on its own: Backlog files it, and its next pass collects it onto a collecting ticket, closed as that ticket's duplicate", async () => {
  let made = 99
  const f = await fixture([{ id: "THE-1", title: "Emit Deadline events" }], { create: async () => `THE-${made += 1}` })
  await f.loop()
  await f.requests.handle("asker").open({ to: "backlog", kind: FILE_AND_SPEC, input: { title: "[Follow-up from THE-1] Add X", notes: "Add X to the export.\n\nDone when: the export has X.", relatedTo: "THE-1", placement: { kind: "backlog-default" }, flow: { kind: "build" } }, id: "spec-followup-queue-1" })
  for (let passes = 0; passes < 3; passes += 1) {
    f.pass(1)
    await f.loop()
  }
  expect(f.requests.props("asker").asked.find((request) => request.id === "spec-followup-queue-1")!.outcome).toMatchObject({ state: "settled", result: { item: { id: "THE-100" }, spec: { kind: "filed" } } })
  expect(f.happened.filter((event) => event.kind === "updated" && event.patch.status === "inProgress")).toEqual([])
  expect(f.happened).toContainEqual({ kind: "created", id: "THE-101", draft: { title: "Follow-ups batch 1", body: expect.any(String), labels: ["follow-up-batch"] } })
  expect(f.happened).toContainEqual({ kind: "updated", ticket: "THE-100", patch: { duplicate: "THE-101" } })
  const batchBody = f.happened.filter((event) => event.kind === "updated" && event.ticket === "THE-101").map((event) => (event as { patch: { body?: string } }).patch.body).at(-1)!
  expect(batchBody).toContain("## THE-100 · [Follow-up from THE-1] Add X\n\nAdd X to the export.\n\n**Done when:** the export has X.")
  expect(f.lastDraw().followUps).toMatchObject({ collecting: { id: "THE-101", count: 1 } })
})

test("a file-and-spec related to another ticket files it with that relation for the source to make", async () => {
  const f = await fixture()
  await f.loop()
  await f.requests.handle("asker").open({ to: "backlog", kind: FILE_AND_SPEC, input: { title: "[Follow-up from THE-1] Add X", relatedTo: "THE-1", placement: { kind: "backlog-default" }, flow: { kind: "build" } }, id: "spec-related-1" })
  f.pass(1)
  await f.loop()
  expect(f.happened).toContainEqual({ kind: "created", id: "THE-100", draft: { title: "[Follow-up from THE-1] Add X", body: "", relatedTo: "THE-1" } })
})

test("a file-and-spec filed as a follow-up keeps that on its ticket, publishes it with the ticket for the PRs its builders open, and lets it go once the ticket is done", async () => {
  const filedAs = { kind: "followup" as const, fromPr: 3900, generation: 1 }
  const f = await fixture()
  const path = join(f.state, "tend", "backlog", "items.json")
  const published = async () => (await readItems(path)).items.find((item) => item.kind === "ticket" && item.id === "THE-100")
  await f.loop()
  await f.requests.handle("asker").open({ to: "backlog", kind: FILE_AND_SPEC, input: { title: "Add X", placement: { kind: "backlog-default" }, flow: { kind: "build" }, filedAs }, id: "spec-followup-1" })
  f.pass(1)
  await f.loop()
  f.pass(1)
  await f.loop()
  expect(await published()).toMatchObject({ filedAs })
  expect(JSON.parse(readFileSync(join(f.state, "tend", "backlog", "backlog.filed-as.json"), "utf8"))).toEqual([{ ticket: "THE-100", filedAs }])
  f.linearSet("THE-100", { status: "done", state: "Done" })
  for (let passes = 0; passes < 2; passes += 1) {
    f.pass(10)
    await f.loop()
  }
  expect(JSON.parse(readFileSync(join(f.state, "tend", "backlog", "backlog.filed-as.json"), "utf8"))).toEqual([])
})

const buildsOf = (f: Awaited<ReturnType<typeof fixture>>): unknown => {
  try { return (JSON.parse(readFileSync(join(f.state, "tend", "backlog", "backlog.builds-once-specced.json"), "utf8")) as { ticket: string }[]).map((build) => build.ticket) } catch { return [] }
}
const builtFlake = async (id: string) => {
  const f = await fixture()
  await f.loop()
  await f.requests.handle("asker").open({ to: "backlog", kind: FILE_AND_SPEC, input: { title: "Flaky: e2e", notes: "It passed on rerun.", placement: { kind: "backlog-default" }, flow: { kind: "build" } }, id })
  f.pass(1)
  await f.loop()
  return f
}

test("a build intent is kept until its ticket is done, canceled or deleted, then dropped, so the intents file stays bounded", async () => {
  for (const finish of ["done", "deleted"] as const) {
    const f = await builtFlake(`spec-bound-${finish}`)
    expect(buildsOf(f)).toEqual(["THE-100"])
    if (finish === "done") f.linearSet("THE-100", { status: "done", state: "Canceled" })
    else f.linearDelete("THE-100")
    for (let passes = 0; passes < 2; passes += 1) {
      f.pass(10)
      await f.loop()
    }
    expect(buildsOf(f)).toEqual([])
  }
})

test("a build intent whose ticket leaves the filter is read on its own: the ticket stays on the board with its spec session, and only done drops the intent", async () => {
  const f = await builtFlake("spec-filtered-1")
  f.pass(1)
  await f.loop()
  const spec = f.kit.props().find((session) => session.displayName.includes("Spec ticket THE-100"))!
  expect(buildsOf(f)).toEqual(["THE-100"])
  f.linearFilterOut("THE-100")
  for (let passes = 0; passes < 2; passes += 1) {
    f.pass(10)
    await f.loop()
  }
  expect(buildsOf(f)).toEqual(["THE-100"])
  expect(f.lastDraw().rows.find((row) => row.id === "THE-100")).toMatchObject({ sessions: { spec: { id: spec.id } } })
  expect(f.kit.props().some((session) => session.id === spec.id)).toBe(true)
  f.linearSet("THE-100", { status: "done", state: "Done" })
  for (let passes = 0; passes < 2; passes += 1) {
    f.pass(10)
    await f.loop()
  }
  expect(buildsOf(f)).toEqual([])
})

test("a ticket out of the filter that cannot be read keeps its intent and its spec session, as last read", async () => {
  const f = await builtFlake("spec-unread-1")
  f.pass(1)
  await f.loop()
  const spec = f.kit.props().find((session) => session.displayName.includes("Spec ticket THE-100"))!
  f.linearFilterOut("THE-100")
  f.linearUnreadable("THE-100", true)
  for (let passes = 0; passes < 2; passes += 1) {
    f.pass(10)
    await f.loop()
  }
  expect(buildsOf(f)).toEqual(["THE-100"])
  expect(f.kit.props().some((session) => session.id === spec.id)).toBe(true)
  expect(f.lastDraw().rows.find((row) => row.id === "THE-100")).toMatchObject({ sessions: { spec: { id: spec.id } } })
})

test("a ticket Linear no longer has reads gone once three reads in a row find nothing: its intent drops and it leaves the board", async () => {
  const f = await builtFlake("spec-purged-1")
  f.pass(1)
  await f.loop()
  f.linearFilterOut("THE-100")
  f.linearPurge("THE-100")
  for (let passes = 0; passes < 2; passes += 1) {
    f.pass(10)
    await f.loop()
  }
  expect(buildsOf(f)).toEqual(["THE-100"])
  for (let passes = 0; passes < 2; passes += 1) {
    f.pass(10)
    await f.loop()
  }
  expect(buildsOf(f)).toEqual([])
  expect(f.lastDraw().rows.find((row) => row.id === "THE-100")).toBeUndefined()
})

const buildRecordsOf = (f: Awaited<ReturnType<typeof fixture>>): unknown => {
  try { return JSON.parse(readFileSync(join(f.state, "tend", "backlog", "backlog.builds-once-specced.json"), "utf8")) } catch { return [] }
}

test("build once specced is turned on and off from a ticket's row with a glyph, an agent can set it too, and the row shows it", async () => {
  const f = await fixture()
  await f.loop()
  const rowOf = () => f.lastDraw().rows.find((row) => row.id === "THE-1")!
  expect(rowOf().buildsOnceSpecced).toBe(false)
  const on = hoverVerbsOf(rowOf()).find((verb) => verb.action === "buildOnceSpecced")!
  expect(on).toMatchObject({ label: "Build once specced", icon: "wrench", input: { id: "THE-1", on: true } })
  await f.invoke(on.action, on.input)
  expect(rowOf().buildsOnceSpecced).toBe(true)
  expect(buildRecordsOf(f)).toEqual([{ ticket: "THE-1", since: NOW, by: "person" }])
  const off = hoverVerbsOf(rowOf()).find((verb) => verb.action === "buildOnceSpecced")!
  expect(off).toMatchObject({ label: "Don't build once specced", icon: "hand", input: { id: "THE-1", on: false } })
  await f.invoke(off.action, off.input)
  expect(rowOf().buildsOnceSpecced).toBe(false)
  expect(buildRecordsOf(f)).toEqual([])
  await f.invoke("buildOnceSpecced", { id: "THE-1", on: true }, agentCaller(f.worker.id))
  expect(buildRecordsOf(f)).toEqual([{ ticket: "THE-1", since: NOW, by: "agent" }])
})

test("a flake filed to build carries build once specced on its row without anyone setting it", async () => {
  const f = await builtFlake("spec-flake-mark")
  f.pass(1)
  await f.loop()
  expect(f.lastDraw().rows.find((row) => row.id === "THE-100")).toMatchObject({ buildsOnceSpecced: true })
  expect(buildRecordsOf(f)).toEqual([{ ticket: "THE-100", since: expect.any(Number), by: "filing" }])
})

test("a build intent outlives a builder that failed: Workers refusing the builder leaves the ticket to build, and a new builder is asked for it", async () => {
  const f = await builtFlake("spec-retry-1")
  f.pass(1)
  await f.loop()
  const spec = f.kit.props().find((session) => session.displayName.includes("Spec ticket THE-100"))!
  await f.invoke("report", { kind: "spec", body: "## Make e2e reliable", land: true, why: "the run names the test" }, agentCaller(spec.id))
  f.kit.rest(spec.id)
  for (let passes = 0; passes < 3; passes += 1) {
    f.pass(1)
    await f.loop()
  }
  const delegates = () => f.requests.props("backlog").asked.filter((request) => request.kind === "delegate")
  const [first] = delegates()
  expect(first).toBeDefined()
  await f.requests.person().settle({ id: first!.id, refusal: "Workers is full." })
  for (let passes = 0; passes < 4; passes += 1) {
    f.pass(1)
    await f.loop()
  }
  expect(buildsOf(f)).toEqual(["THE-100"])
  expect(delegates().filter((request) => request.id !== first!.id).length).toBeGreaterThan(0)
})

test("once the ticket is created a file-and-spec request is settled with it: a later step that fails answers spec not started, and Backlog finishes the build on that same ticket on a later tick", async () => {
  let failing = true
  const f = await fixture(undefined, { beforeUpdate: async () => { if (failing) throw new Error("Linear is down") } })
  await f.loop()
  const asker = f.requests.handle("asker")
  await asker.open({ to: "backlog", kind: FILE_AND_SPEC, input: { title: "Flaky: e2e / checkout.spec.ts", notes: "It passed on rerun.", placement: { kind: "project", team: "THE", project: "Deadlines" }, flow: { kind: "build" } }, id: "spec-flake-2" })
  f.pass(1)
  await f.loop()
  expect(f.requests.props("asker").asked.find((request) => request.id === "spec-flake-2")!.outcome).toMatchObject({ state: "settled", result: { item: { id: "THE-100" }, spec: { kind: "not-started", why: expect.stringContaining("Linear is down") } } })
  failing = false
  for (let passes = 0; passes < 3; passes += 1) {
    f.pass(1)
    await f.loop()
  }
  expect(f.happened.filter((event) => event.kind === "created")).toHaveLength(1)
  expect(f.happened.filter((event) => event.kind === "updated").map((event) => event.kind === "updated" && event.patch)).toContainEqual(expect.objectContaining({ project: "Deadlines", status: "inProgress" }))
  expect(f.kit.props().filter((session) => session.displayName.includes("Spec ticket THE-100"))).toHaveLength(1)
})

test("a spec that did not start is owed durably: a restarted Backlog still specs the ticket it filed", async () => {
  let failing = true
  const f = await fixture(undefined, { beforeUpdate: async () => { if (failing) throw new Error("Linear is down") } })
  await f.loop()
  await f.requests.handle("asker").open({ to: "backlog", kind: FILE_AND_SPEC, input: { title: "Flaky: e2e", placement: { kind: "backlog-default" }, flow: { kind: "build" } }, id: "spec-restart-1" })
  f.pass(1)
  await f.loop()
  expect(f.requests.props("asker").asked.find((request) => request.id === "spec-restart-1")!.outcome).toMatchObject({ result: { spec: { kind: "not-started" } } })
  f.restart()
  failing = false
  for (let passes = 0; passes < 3; passes += 1) {
    f.pass(5)
    await f.loop()
  }
  expect(f.happened.filter((event) => event.kind === "updated").map((event) => event.kind === "updated" && event.patch)).toContainEqual(expect.objectContaining({ status: "inProgress" }))
  expect(buildsOf(f)).toEqual(["THE-100"])
})

test("a spec that never starts is tried a bounded number of times, further apart each time, then the ticket needs you with the reason", async () => {
  let tries = 0
  const f = await fixture(undefined, { beforeUpdate: async (_id, patch) => { if (patch.status === "inProgress") { tries += 1; throw new Error("Linear is down") } } })
  await f.loop()
  await f.requests.handle("asker").open({ to: "backlog", kind: FILE_AND_SPEC, input: { title: "Flaky: e2e", placement: { kind: "backlog-default" }, flow: { kind: "build" } }, id: "spec-stuck-1" })
  f.pass(1)
  await f.loop()
  expect(tries).toBe(1)
  f.pass(0.5)
  await f.loop()
  expect(tries).toBe(1)
  for (let passes = 0; passes < 40; passes += 1) {
    f.pass(10)
    await f.loop()
  }
  expect(tries).toBe(5)
  expect(f.lastDraw().rows.find((row) => row.id === "THE-100")).toMatchObject({ state: "needs", headline: expect.stringContaining("Linear is down") })
})

const stalledFlake = async (refusal: () => string | null) => {
  const f = await fixture(undefined, { beforeUpdate: async (_id, patch) => { const why = refusal(); if (patch.status === "inProgress" && why !== null) throw new Error(why) } })
  await f.loop()
  await f.requests.handle("asker").open({ to: "backlog", kind: FILE_AND_SPEC, input: { title: "Flaky: e2e", placement: { kind: "backlog-default" }, flow: { kind: "build" } }, id: "spec-stalled-1" })
  for (let passes = 0; passes < 40; passes += 1) {
    f.pass(10)
    await f.loop()
  }
  return f
}

test("Retry on a spec that did not start tries the owed flow again from the start, and a later give-up shows its own reason", async () => {
  let why: string | null = "Linear is down"
  const f = await stalledFlake(() => why)
  const rowOf = () => f.lastDraw().rows.find((row) => row.id === "THE-100")!
  expect(rowOf()).toMatchObject({ state: "needs", press: "retrySpec", headline: expect.stringContaining("Linear is down") })
  why = "Linear refused the status"
  await f.invoke("retrySpec", { id: "THE-100" })
  for (let passes = 0; passes < 40; passes += 1) {
    f.pass(10)
    await f.loop()
  }
  expect(rowOf()).toMatchObject({ state: "needs", press: "retrySpec", headline: "Spec did not start · Linear refused the status" })
})

test("Retry is refused while the owed spec is still being tried, so its tries never stretch past the limit", async () => {
  const f = await fixture(undefined, { beforeUpdate: async (_id, patch) => { if (patch.status === "inProgress") throw new Error("Linear is down") } })
  await f.loop()
  await f.requests.handle("asker").open({ to: "backlog", kind: FILE_AND_SPEC, input: { title: "Flaky: e2e", placement: { kind: "backlog-default" }, flow: { kind: "build" } }, id: "spec-early-retry" })
  f.pass(1)
  await f.loop()
  await expect(f.invoke("retrySpec", { id: "THE-100" })).rejects.toThrow("THE-100's spec is still being tried")
  await expect(f.invoke("retrySpec", { id: "THE-1" })).rejects.toThrow("No spec is owed on THE-1")
})

test("Retry on a spec that did not start resumes the build flow: the ticket goes to In progress, keeps build once specced, and a builder follows its spec", async () => {
  let why: string | null = "Linear is down"
  const f = await stalledFlake(() => why)
  why = null
  await f.invoke("retrySpec", { id: "THE-100" })
  for (let passes = 0; passes < 2; passes += 1) {
    f.pass(1)
    await f.loop()
  }
  expect(f.happened.filter((event) => event.kind === "updated").map((event) => event.kind === "updated" && event.patch)).toContainEqual(expect.objectContaining({ status: "inProgress" }))
  expect(f.lastDraw().rows.find((row) => row.id === "THE-100")).toMatchObject({ buildsOnceSpecced: true })
  const spec = f.kit.props().find((session) => session.displayName.includes("Spec ticket THE-100"))!
  await f.invoke("report", { kind: "spec", body: "## Make e2e reliable", land: true, why: "the run names the test" }, agentCaller(spec.id))
  f.kit.rest(spec.id)
  for (let passes = 0; passes < 3; passes += 1) {
    f.pass(1)
    await f.loop()
  }
  const delegated = f.requests.props("backlog").asked.filter((request) => request.kind === "delegate").map((request) => (request.input as { refs: { id: string }[] }).refs[0]!.id)
  expect(delegated).toEqual(["THE-100"])
})

test("a file-and-spec request for another team is refused before anything is filed: Backlog files in its own team", async () => {
  let created = 0
  const f = await fixture(undefined, { create: async () => { created += 1; return "THE-100" } })
  const asker = f.requests.handle("asker")
  await asker.open({ to: "backlog", kind: FILE_AND_SPEC, input: { title: "Flaky: e2e", placement: { kind: "project", team: "OPS", project: "Flakes" }, flow: { kind: "build" } }, id: "spec-ops-1" })
  await f.loop()
  expect(f.requests.props("asker").asked.find((request) => request.id === "spec-ops-1")!.outcome).toMatchObject({ state: "refused", refusal: "Backlog files in THE, not OPS." })
  expect(created).toBe(0)
  expect(f.lastDraw().switches.starting).toBe("off")
})

test("a file-and-spec request that is no request, or names a repository Backlog does not spec in, is refused before anything is filed", async () => {
  let created = 0
  const f = await fixture(undefined, { create: async () => { created += 1; return "THE-100" } })
  const asker = f.requests.handle("asker")
  await asker.open({ to: "backlog", kind: FILE_AND_SPEC, input: { notes: "no title", ...FILED }, id: "spec-x-1" })
  await asker.open({ to: "backlog", kind: FILE_AND_SPEC, input: { title: "A calmer header", repository: "elsewhere", ...FILED }, id: "spec-x-2" })
  await f.loop()
  const refusalOf = (id: string) => f.requests.props("asker").asked.find((request) => request.id === id)!.outcome
  expect(refusalOf("spec-x-1")).toMatchObject({ state: "refused", refusal: "A file-and-spec request carries a title, a placement and a flow, and at most notes and a repository, within 16 KiB." })
  expect(refusalOf("spec-x-2")).toMatchObject({ state: "refused", refusal: expect.stringContaining("elsewhere is not a repository Backlog specs in; it specs in monorepo") })
  expect(created).toBe(0)
  expect(f.kit.conversations.filter((each) => each.displayName.startsWith("Spec ·"))).toEqual([])
})

test("each tick keeps the shared checkout of Backlog's repository warm", async () => {
  const f = await fixture()
  await f.loop()
  expect(f.warmed).toEqual(["monorepo"])
})

test("a spec worker that could not be archived shows on its ticket with Retry, and Retry archives it", async () => {
  const f = await fixture([{ id: "THE-1", status: "inProgress" }])
  const roster = createWorkerRoster({ root: defaultRosterRoot({ XDG_STATE_HOME: f.state }, f.profile.state.namespace("backlog")), catalog: f.profile.repositories.catalog, upkeep: { now: () => 0, warn: () => {} } })
  await roster.mutate(() => ({ entries: [{
    slot: "spc", role: "background", origin: { kind: "station", stationId: "backlog", goal: "Spec THE-1" }, supervisor: null, root: "spc", goal: "Spec THE-1",
    sessionId: f.worker.id, workspace: { mode: "conversation" }, recipe: { workspace: { mode: "conversation" }, refs: [{ kind: "ticket", id: "THE-1" }] },
    createdAt: new Date(NOW).toISOString(), leaving: { at: new Date(NOW).toISOString(), reach: "worker", end: "archive", by: { kind: "user" } },
    leavingFailure: { at: new Date(NOW).toISOString(), message: "the clone was busy" },
  }], result: undefined }))
  const archived: string[] = []
  Object.assign(f.tend, { manage: () => new Promise(() => {}) })
  Object.assign(f.tend.sessions, { messages: async () => ({ messages: [], nextRevision: 0 }), archive: async (id: string) => {
    archived.push(id)
    await f.station.sessionLifecycle!.remove!(f.tend, { reason: "archive", session: { id, displayName: "worker:spc · Spec THE-1", alive: false } }, f.ctx({ kind: "user" }))
  } })
  await f.loop()
  expect(f.lastDraw().rows.find((row) => row.id === "THE-1")).toMatchObject({ press: "retry", state: "broken", headline: "Couldn't archive its spec worker · the clone was busy" })
  await f.invoke("retry", {})
  expect(archived).toEqual([f.worker.id])
  expect((await roster.entries())[0]).toMatchObject({ archived: true })
  expect(f.lastDraw().rows.find((row) => row.id === "THE-1")?.press).not.toBe("retry")
})

test("a session moved into Backlog wearing a ticket of a project is stamped with it on arrival, every ref kept; one on no ticket is left as it is", async () => {
  const f = await fixture()
  await f.loop()
  const tend = { sessions: f.kit.sessions } as unknown as Tend<BacklogDraw, WorkerCard>
  const ctx = { machine: "m", id: "backlog", title: "Backlog", sessions: [], requests: [], asked: [], fallback: null, signal: new AbortController().signal }
  const arrive = async (refs: { kind: string; id: string }[]) => {
    const { id } = await f.kit.sessions.spawn({ displayName: "Moved in", refs, conversation: { keepAlive: false } })
    await f.station.arrival!.run(tend, { id, displayName: "Moved in", refs, alive: true }, ctx)
    return f.kit.get(id).refs
  }
  expect(await arrive([{ kind: "ticket", id: "THE-80" }])).toEqual([AT_BACKLOG("THE-80"), { kind: "project", id: "p0", target: { station: "backlog", desk: "project:p0" } }])
  expect(await arrive([{ kind: "ticket", id: "THE-1" }, DEADLINES])).toEqual([AT_BACKLOG("THE-1"), DEADLINES])
  expect(await arrive([{ kind: "pr", id: "#7" }])).toEqual([{ kind: "pr", id: "#7" }])
})

test("a session on Backlog's board whose ticket ref a project holds wears it on the next pass, once; a ticket in no project joins none", async () => {
  const f = await fixture([{ id: "THE-1", title: "Emit Deadline events" }, { id: "THE-2", title: "Loose end", project: null }])
  const late = await f.kit.sessions.spawn({ displayName: "Spec ticket THE-80", refs: [{ kind: "ticket", id: "THE-80" }], conversation: { keepAlive: false } })
  const loose = await f.kit.sessions.spawn({ displayName: "Spec ticket THE-2", refs: [{ kind: "ticket", id: "THE-2" }], conversation: { keepAlive: false } })
  await f.loop()
  await f.loop()
  expect(f.kit.get(late.id).refs).toEqual([AT_BACKLOG("THE-80"), { kind: "project", id: "p0", target: { station: "backlog", desk: "project:p0" } }])
  expect(f.kit.get(loose.id).refs).toEqual([AT_BACKLOG("THE-2")])
})

test("a session whose ticket moved to another project in Linear wears the new project on the next pass, not the old, and the ticket's row files under the new one", async () => {
  const f = await fixture()
  const SHIPPED = { kind: "project", id: "p0", target: { station: "backlog", desk: "project:p0" } }
  const moved = await f.kit.sessions.spawn({ displayName: "Spec ticket THE-1", refs: [AT_BACKLOG("THE-1"), SHIPPED], conversation: { keepAlive: false } })
  await f.loop()
  expect(f.kit.get(moved.id).refs).toEqual([AT_BACKLOG("THE-1"), DEADLINES])
  expect(f.lastDraw().rows.map((row) => [row.id, row.project?.name ?? null])).toEqual([["THE-1", "Deadlines"]])
})

const SENDER = agentCaller("s-sender")
const NOTE = "The deadline payload moved to ISO dates; parse them as such."
const onTicket = (id: string) => [{ kind: "ticket", id }, DEADLINES]
const workerOn = (id: string, ticket: string, status: "running" | "idle"): SessionPeer => ({
  id, callsign: `called-${id}`, displayName: `Build ${ticket}`, subtitle: null, refs: onTicket(ticket), station: { id: "workers", name: "Workers" }, archived: false,
  glance: { program: "pi", status, revision: 1, epoch: 1, pendingRequests: 0, asks: { waiting: 0, open: 0 } },
})

test("a note for a ticket a working session holds reaches it as a steer in the sender's name, and no comment is written", async () => {
  const f = await fixture()
  const { id } = await f.kit.sessions.spawn({ displayName: "Spec · THE-1", refs: onTicket("THE-1"), conversation: { keepAlive: false, prompt: "Spec THE-1." } })
  expect(await f.invoke("ticketNote", { ticket: "THE-1", body: NOTE }, SENDER)).toEqual({ outcome: "sent", to: [`called-${id}`], for: [] })
  expect(f.mail).toEqual([expect.objectContaining({ id, delivery: "steer", body: expect.stringContaining(NOTE) })])
  expect(f.mail[0]!.body).toContain("called-s-sender")
  expect(f.happened.filter((event) => event.kind === "commented")).toEqual([])
})

test("every session working on the ticket hears the note, each once, and one compacting holds it; the sender does not mail itself", async () => {
  const f = await fixture()
  const spec = await f.kit.sessions.spawn({ displayName: "Spec · THE-1", refs: onTicket("THE-1"), conversation: { keepAlive: false, prompt: "Spec THE-1." } })
  f.elsewhere.push(workerOn("w-builder", "THE-1", "running"), { ...workerOn("w-reviewer", "THE-1", "running"), glance: { program: "pi", status: "compacting", revision: 1, epoch: 1, pendingRequests: 0, asks: { waiting: 0, open: 0 } } }, workerOn("s-sender", "THE-1", "running"))
  expect(await f.invoke("ticketNote", { ticket: "THE-1", body: NOTE }, SENDER)).toEqual({ outcome: "sent", to: [`called-${spec.id}`, "called-w-builder"], for: ["called-w-reviewer"] })
  await f.loop()
  expect(f.mail.map((sent) => sent.id)).toEqual([spec.id, "w-builder"])
  expect(commentBodies(f)).toEqual([])
})

test("a Worker Workers started on the ticket and a PR lane on it, wearing the ticket ref their stations stamp, each hear the note while running, with no Backlog session on the ticket", async () => {
  const f = await fixture()
  const index = projectIndexOfTickets([{ id: "p1", name: "Deadlines" }], [["THE-1", { id: "p1", name: "Deadlines" }]])
  const worker = { ...workerOn("w-branch", "THE-1", "running"), refs: wornOnTicket([], "THE-1", index, "backlog") }
  const lane = { ...workerOn("p-review", "THE-1", "running"), station: { id: "fixers", name: "Pull Requests" }, refs: wornOnTicket([{ kind: "pr", id: "#7", url: "https://github.com/acme/repo/pull/7" }], "THE-1", index, "backlog") }
  f.elsewhere.push(worker, lane)
  expect(await f.invoke("ticketNote", { ticket: "THE-1", body: NOTE }, SENDER)).toEqual({ outcome: "sent", to: ["called-w-branch", "called-p-review"], for: [] })
  expect(f.mail.map((sent) => sent.id)).toEqual(["w-branch", "p-review"])
  expect(commentBodies(f)).toEqual([])
})

test("a Worker building the ticket holds it: the note reaches the Worker, not the spec session that rests", async () => {
  const f = await fixture()
  const spec = await f.kit.sessions.spawn({ displayName: "Spec · THE-1", refs: onTicket("THE-1"), conversation: { keepAlive: false } })
  await f.kit.sessions.archive(spec.id)
  f.elsewhere.push(workerOn("w-builder", "THE-1", "running"))
  expect(await f.invoke("ticketNote", { ticket: "the-1", body: NOTE }, SENDER)).toEqual({ outcome: "sent", to: ["called-w-builder"], for: [] })
  expect(f.mail.map((sent) => sent.id)).toEqual(["w-builder"])
})

const SHIPPED = { kind: "project", id: "p0", target: { station: "backlog", desk: "project:p0" } }
const commentBodies = (f: Awaited<ReturnType<typeof fixture>>) => f.happened.flatMap((event) => (event.kind === "commented" ? [event.body] : []))

test("a note for a ticket nobody holds lands on it in Linear, signed with the sender's callsign and the sender's own project", async () => {
  const f = await fixture()
  await f.loop()
  f.elsewhere.push({ ...workerOn("s-sender", "THE-80", "running"), refs: [{ kind: "ticket", id: "THE-80" }, SHIPPED] })
  expect(await f.invoke("ticketNote", { ticket: "THE-1", body: NOTE }, SENDER)).toEqual({ outcome: "commented", ticket: "THE-1" })
  expect(f.happened.filter((event) => event.kind === "commented")).toEqual([{ kind: "commented", ticket: "THE-1", body: expect.stringContaining(NOTE) }])
  expect(commentBodies(f)[0]).toContain("— called-s-sender, on Shipped, through Tend")
  expect(f.mail).toEqual([])
})

test("a sender on no project signs a note with its callsign alone, never with the ticket's project", async () => {
  const f = await fixture()
  await f.loop()
  await f.invoke("ticketNote", { ticket: "THE-1", body: NOTE }, SENDER)
  expect(commentBodies(f)[0]).toContain("— called-s-sender, through Tend")
  expect(commentBodies(f)[0]).not.toContain("Deadlines")
})

test("a builder Backlog started on a ticket it never specced holds it through the ref pointing at Backlog: the note reaches it as a steer, and no comment is written", async () => {
  const f = await fixture()
  f.elsewhere.push({ ...workerOn("w-unspecced", "THE-1", "running"), refs: [{ kind: "ticket", id: "THE-1", target: { station: "backlog", desk: "THE-1" } }, DEADLINES] })
  expect(await f.invoke("ticketNote", { ticket: "THE-1", body: NOTE }, SENDER)).toEqual({ outcome: "sent", to: ["called-w-unspecced"], for: [] })
  expect(f.mail).toEqual([expect.objectContaining({ id: "w-unspecced", delivery: "steer" })])
  expect(commentBodies(f)).toEqual([])
})

test("a note for a ticket whose holders all rest, idle or wait waits on them: the action says so, and no one is mailed or woken and nothing is commented, pass after pass", async () => {
  const f = await fixture()
  const rested = await f.kit.sessions.spawn({ displayName: "Spec · THE-1", refs: onTicket("THE-1"), conversation: { keepAlive: false, prompt: "Spec THE-1." } })
  f.kit.rest(rested.id)
  const idle = await f.kit.sessions.spawn({ displayName: "Spec with me · THE-1", refs: onTicket("THE-1"), conversation: { keepAlive: false } })
  f.elsewhere.push(workerOn("w-parked", "THE-1", "idle"), { ...workerOn("w-asking", "THE-1", "idle"), glance: { program: "pi", status: "waiting", revision: 1, epoch: 1, pendingRequests: 1, asks: { waiting: 0, open: 0 } } }, { ...workerOn("w-compacting", "THE-1", "idle"), glance: { program: "pi", status: "compacting", revision: 1, epoch: 1, pendingRequests: 0, asks: { waiting: 0, open: 0 } } })
  expect(await f.invoke("ticketNote", { ticket: "THE-1", body: NOTE }, SENDER)).toEqual({ outcome: "held", for: [`called-${rested.id}`, `called-${idle.id}`, "called-w-parked", "called-w-asking", "called-w-compacting"] })
  await f.loop()
  await f.loop()
  expect(f.mail).toEqual([])
  expect([f.kit.get(rested.id).revives, f.kit.get(idle.id).revives]).toEqual([[], []])
  expect(commentBodies(f)).toEqual([])
  expect(f.requests.standing.filter((request) => request.kind === TICKET_NOTE)).toHaveLength(1)
})

test("a session with no conversation on the ticket, like a terminal, holds nothing: with no agent holding it the note lands on the ticket, and nobody is mailed", async () => {
  const f = await fixture()
  f.elsewhere.push({ ...workerOn("t-shell", "THE-1", "idle"), glance: null, refs: [AT_BACKLOG("THE-1"), DEADLINES] })
  expect(await f.invoke("ticketNote", { ticket: "THE-1", body: NOTE }, SENDER)).toEqual({ outcome: "commented", ticket: "THE-1" })
  expect(commentBodies(f)).toEqual([expect.stringContaining(NOTE)])
  expect(f.mail).toEqual([])
})

test("a holder that stops running while Backlog reads the ticket is not mailed: the note waits for it", async () => {
  const f = await fixture()
  const builder = (status: "running" | "idle"): SessionPeer => ({ ...workerOn("w-builder", "THE-1", status), refs: [AT_BACKLOG("THE-1"), DEADLINES] })
  f.elsewhere.push(builder("running"))
  f.onNextRead(() => { f.elsewhere.splice(0, 1, builder("idle")) })
  expect(await f.invoke("ticketNote", { ticket: "THE-1", body: NOTE }, SENDER)).toEqual({ outcome: "held", for: ["called-w-builder"] })
  expect(f.mail).toEqual([])
  expect(commentBodies(f)).toEqual([])
})

test("a holder whose turn ends after Backlog last looked is not woken: the daemon refuses the send, nothing is written, and the note is held for it", async () => {
  const f = await fixture()
  const builder = (status: "running" | "idle"): SessionPeer => ({ ...workerOn("w-builder", "THE-1", status), refs: [AT_BACKLOG("THE-1"), DEADLINES] })
  f.elsewhere.push(builder("running"))
  f.onNextSend(() => { f.elsewhere.splice(0, 1, builder("idle")) })
  expect(await f.invoke("ticketNote", { ticket: "THE-1", body: NOTE }, SENDER)).toEqual({ outcome: "held", for: ["called-w-builder"] })
  expect(f.mail).toEqual([])
  expect(commentBodies(f)).toEqual([])
  expect(f.requests.standing.filter((request) => request.kind === TICKET_NOTE)).toHaveLength(1)
  f.elsewhere.splice(0, 1, builder("running"))
  await f.loop()
  expect(f.mail).toEqual([expect.objectContaining({ id: "w-builder", delivery: "steer", when: "running" })])
})

test("of two working holders, the action names the one sent the note, and one whose turn ends before its send holds it; when it next runs it hears the note, and each holder hears it exactly once", async () => {
  const f = await fixture()
  const holder = (id: string, status: "running" | "idle"): SessionPeer => ({ ...workerOn(id, "THE-1", status), refs: [AT_BACKLOG("THE-1"), DEADLINES] })
  f.elsewhere.push(holder("w-builder", "running"), holder("w-reviewer", "running"))
  f.onNextSend(() => { f.elsewhere.splice(0, 1, holder("w-builder", "idle")) })
  expect(await f.invoke("ticketNote", { ticket: "THE-1", body: NOTE }, SENDER)).toEqual({ outcome: "sent", to: ["called-w-reviewer"], for: ["called-w-builder"] })
  expect(f.mail.map((sent) => sent.id)).toEqual(["w-reviewer"])
  f.speak("w-reviewer")
  await f.loop()
  expect(f.requests.standing.filter((request) => request.kind === TICKET_NOTE)).toHaveLength(1)
  f.elsewhere.splice(0, 1, holder("w-builder", "running"))
  await f.loop()
  f.speak("w-builder")
  await f.loop()
  expect(f.mail.map((sent) => sent.id)).toEqual(["w-reviewer", "w-builder"])
  expect(commentBodies(f)).toEqual([])
  expect(f.requests.standing.filter((request) => request.kind === TICKET_NOTE)).toEqual([])
})

test("a note a pass takes up while the sender's call still works on it is said once", async () => {
  const f = await fixture()
  await f.loop()
  let pass: Promise<unknown> = Promise.resolve()
  f.onNextRead(async () => {
    const passRead = new Promise<void>((reached) => f.onNextRead(reached))
    pass = Promise.resolve(f.loop())
    await Promise.race([passRead, pass])
  })
  expect(await f.invoke("ticketNote", { ticket: "THE-1", body: NOTE }, SENDER)).toEqual({ outcome: "commented", ticket: "THE-1" })
  await pass
  await f.loop()
  expect(commentBodies(f)).toHaveLength(1)
})

test("a held note reaches its holder when the holder next runs on its own, once, and is then forgotten", async () => {
  const f = await fixture()
  const parked = (status: "running" | "idle"): SessionPeer => ({ ...workerOn("w-parked", "THE-1", status), refs: [{ kind: "ticket", id: "THE-1", target: { station: "backlog", desk: "THE-1" } }, DEADLINES] })
  f.elsewhere.push(parked("idle"))
  expect(await f.invoke("ticketNote", { ticket: "THE-1", body: NOTE }, SENDER)).toEqual({ outcome: "held", for: ["called-w-parked"] })
  await f.loop()
  expect(f.mail).toEqual([])
  f.elsewhere.splice(0, 1, parked("running"))
  await f.loop()
  f.speak("w-parked")
  await f.loop()
  expect(f.mail).toEqual([expect.objectContaining({ id: "w-parked", delivery: "steer", body: expect.stringContaining(NOTE) })])
  expect(commentBodies(f)).toEqual([])
  expect(f.requests.standing.filter((request) => request.kind === TICKET_NOTE)).toEqual([])
})

test("a held note reaches its holder as the holder's turn starts, within that turn, with no pass between", async () => {
  const f = await fixture()
  await f.loop()
  f.elsewhere.push({ ...workerOn("w-parked", "THE-1", "idle"), refs: [AT_BACKLOG("THE-1"), DEADLINES] })
  expect(await f.invoke("ticketNote", { ticket: "THE-1", body: NOTE }, SENDER)).toEqual({ outcome: "held", for: ["called-w-parked"] })
  expect(f.mail).toEqual([])
  expect(f.turnWatches("w-parked")).toBe(1)
  const sent = f.nextSend()
  f.startTurn("w-parked")
  await sent
  expect(f.mail).toEqual([expect.objectContaining({ id: "w-parked", delivery: "steer", when: "running", body: expect.stringContaining(NOTE) })])
})

test("a held note whose holder is archived before it runs lands on the ticket, signed with the sender's callsign, and nobody is mailed", async () => {
  const f = await fixture()
  const idle = await f.kit.sessions.spawn({ displayName: "Spec with me · THE-1", refs: onTicket("THE-1"), conversation: { keepAlive: false } })
  expect(await f.invoke("ticketNote", { ticket: "THE-1", body: NOTE }, SENDER)).toEqual({ outcome: "held", for: [`called-${idle.id}`] })
  await f.loop()
  await f.kit.sessions.archive(idle.id)
  await f.loop()
  await f.loop()
  expect(commentBodies(f)).toEqual([expect.stringContaining(NOTE)])
  expect(commentBodies(f)[0]).toContain("— called-s-sender, through Tend")
  expect(f.mail).toEqual([])
  expect(f.requests.standing.filter((request) => request.kind === TICKET_NOTE)).toEqual([])
})

test("a held note whose sender is deleted is still held for its holder, and is mailed when the holder runs on its own", async () => {
  const f = await fixture()
  f.elsewhere.push({ ...workerOn("w-parked", "THE-1", "idle"), refs: [AT_BACKLOG("THE-1"), DEADLINES] })
  expect(await f.invoke("ticketNote", { ticket: "THE-1", body: NOTE }, SENDER)).toEqual({ outcome: "held", for: ["called-w-parked"] })
  f.deleteSession("s-sender")
  await f.loop()
  await f.loop()
  expect(commentBodies(f)).toEqual([])
  expect(f.mail).toEqual([])
  f.startTurn("w-parked")
  await f.loop()
  expect(f.mail).toEqual([expect.objectContaining({ id: "w-parked", body: expect.stringContaining(NOTE) })])
  expect(commentBodies(f)).toEqual([])
})

test("a held note whose sender is deleted lands on the ticket once every holder is archived, signed only through Tend", async () => {
  const f = await fixture()
  const parked = (archived: boolean): SessionPeer => ({ ...workerOn("w-parked", "THE-1", "idle"), refs: [AT_BACKLOG("THE-1"), DEADLINES], archived })
  f.elsewhere.push(parked(false))
  expect(await f.invoke("ticketNote", { ticket: "THE-1", body: NOTE }, SENDER)).toEqual({ outcome: "held", for: ["called-w-parked"] })
  f.deleteSession("s-sender")
  await f.loop()
  expect(commentBodies(f)).toEqual([])
  f.elsewhere.splice(0, 1, parked(true))
  await f.loop()
  await f.loop()
  expect(commentBodies(f)).toEqual([expect.stringContaining(NOTE)])
  expect(commentBodies(f)[0]).toContain("\n— through Tend\n")
  expect(commentBodies(f)[0]).not.toContain("called-s-sender")
  expect(f.mail).toEqual([])
  expect(f.requests.standing.filter((request) => request.kind === TICKET_NOTE)).toEqual([])
})

test("a sender whose held note becomes a comment is told so by a steer into its running turn, and a sender not running is not told", async () => {
  for (const status of ["running", "idle"] as const) {
    const f = await fixture()
    const parked = (archived: boolean): SessionPeer => ({ ...workerOn("w-parked", "THE-1", "idle"), refs: [AT_BACKLOG("THE-1"), DEADLINES], archived })
    f.elsewhere.push(parked(false), { ...workerOn("s-sender", "THE-80", status), refs: [{ kind: "ticket", id: "THE-80" }, SHIPPED] })
    expect(await f.invoke("ticketNote", { ticket: "THE-1", body: NOTE }, SENDER)).toEqual({ outcome: "held", for: ["called-w-parked"] })
    f.elsewhere.splice(0, 1, parked(true))
    await f.loop()
    await f.loop()
    expect(commentBodies(f)).toEqual([expect.stringContaining(NOTE)])
    const told = f.mail.filter((sent) => sent.id === "s-sender")
    expect(told).toEqual(status === "running" ? [expect.objectContaining({ delivery: "steer", when: "running", body: expect.stringContaining("became a comment on THE-1") })] : [])
    expect(f.mail.filter((sent) => sent.id !== "s-sender")).toEqual([])
  }
})

const askedNote = async (f: Awaited<ReturnType<typeof fixture>>, id: string) => {
  await f.requests.handle("asker").open({ to: "backlog", kind: TICKET_NOTE, input: { ticket: "THE-1", from: "brave-heron", body: NOTE }, id })
  return () => f.requests.props("asker").asked.find((request) => request.id === id)?.outcome
}

test("a note heard by one holder and then trimmed from its mailbox is not said to it again, even after a restart, and settles mailed once the other holder hears it", async () => {
  const f = await fixture()
  const holder = (id: string, status: "running" | "idle"): SessionPeer => ({ ...workerOn(id, "THE-1", status), refs: [AT_BACKLOG("THE-1"), DEADLINES] })
  f.elsewhere.push(holder("w-builder", "running"), holder("w-reviewer", "idle"))
  const outcome = await askedNote(f, "note-trimmed")
  await f.loop()
  f.speak("w-builder")
  await f.loop()
  f.trim("w-builder")
  f.restart()
  await f.loop()
  await f.loop()
  expect(f.mail.map((sent) => sent.id)).toEqual(["w-builder"])
  f.elsewhere.splice(1, 1, holder("w-reviewer", "running"))
  await f.loop()
  f.speak("w-reviewer")
  await f.loop()
  expect(f.mail.map((sent) => sent.id)).toEqual(["w-builder", "w-reviewer"])
  expect(outcome()).toMatchObject({ state: "settled", result: { outcome: "mailed", to: ["called-w-builder", "called-w-reviewer"] } })
  expect(commentBodies(f)).toEqual([])
})

test("a note mailed to a running holder settles mailed only once the holder's program was handed it", async () => {
  const f = await fixture()
  f.elsewhere.push({ ...workerOn("w-builder", "THE-1", "running"), refs: [AT_BACKLOG("THE-1"), DEADLINES] })
  const outcome = await askedNote(f, "note-spoken")
  await f.loop()
  await f.loop()
  expect(outcome()).toEqual({ state: "pending" })
  f.speak("w-builder")
  await f.loop()
  expect(outcome()).toMatchObject({ state: "settled", result: { outcome: "mailed", to: ["called-w-builder"] } })
  expect(f.mail.map((sent) => sent.id)).toEqual(["w-builder"])
  expect(commentBodies(f)).toEqual([])
})

test("a note mailed but never spoken to a holder archived before its next turn lands on the ticket once, signed, and is not mailed again", async () => {
  const f = await fixture()
  const builder = (archived: boolean): SessionPeer => ({ ...workerOn("w-builder", "THE-1", archived ? "idle" : "running"), refs: [AT_BACKLOG("THE-1"), DEADLINES], archived })
  f.elsewhere.push(builder(false))
  const outcome = await askedNote(f, "note-unspoken")
  await f.loop()
  f.elsewhere.splice(0, 1, builder(true))
  await f.loop()
  await f.loop()
  expect(outcome()).toMatchObject({ state: "settled", result: { outcome: "commented", ticket: "THE-1" } })
  expect(commentBodies(f)).toEqual([expect.stringContaining("— asker, through Tend")])
  expect(f.mail.map((sent) => sent.id)).toEqual(["w-builder"])
})

test("a note that falls back to a comment is taken back from an archived holder's mailbox, so the holder restored never hears it", async () => {
  const f = await fixture()
  const builder = (archived: boolean, status: "running" | "idle"): SessionPeer => ({ ...workerOn("w-builder", "THE-1", status), refs: [AT_BACKLOG("THE-1"), DEADLINES], archived })
  f.elsewhere.push(builder(false, "running"))
  const outcome = await askedNote(f, "note-taken-back")
  await f.loop()
  expect(f.mailboxOf("w-builder")).toEqual([expect.objectContaining({ requestId: "note-taken-back", spoken: false })])
  f.elsewhere.splice(0, 1, builder(true, "idle"))
  await f.loop()
  expect(outcome()).toMatchObject({ state: "settled", result: { outcome: "commented", ticket: "THE-1" } })
  expect(f.withdrawn).toEqual([{ id: "w-builder", requestId: "note-taken-back" }])
  f.elsewhere.splice(0, 1, builder(false, "running"))
  await f.loop()
  await f.loop()
  expect(f.mailboxOf("w-builder")).toEqual([])
  expect(f.mail.map((sent) => sent.id)).toEqual(["w-builder"])
  expect(commentBodies(f)).toHaveLength(1)
})

test("a note mailed to a holder whose turn then ends waits unspoken: the holder is never woken nor mailed twice, and nothing is commented", async () => {
  const f = await fixture()
  const spec = await f.kit.sessions.spawn({ displayName: "Spec · THE-1", refs: onTicket("THE-1"), conversation: { keepAlive: false, prompt: "Spec THE-1." } })
  const outcome = await askedNote(f, "note-waiting")
  await f.loop()
  f.kit.settle(spec.id)
  await f.loop()
  f.kit.rest(spec.id)
  await f.loop()
  await f.loop()
  expect(outcome()).toEqual({ state: "pending" })
  expect(f.kit.get(spec.id).revives).toEqual([])
  expect(f.mail.map((sent) => sent.id)).toEqual([spec.id])
  expect(commentBodies(f)).toEqual([])
})

test("a peers read that fails for any reason but reach keeps the note pending and writes no comment; it lands once peers answer again", async () => {
  const f = await fixture()
  f.failPeers(new Error("The Tend daemon is stopping."))
  expect(await f.invoke("ticketNote", { ticket: "THE-1", body: NOTE }, SENDER)).toEqual({ outcome: "pending", why: "Backlog keeps the note and tries again on its next pass: The Tend daemon is stopping." })
  await f.loop()
  expect(commentBodies(f)).toEqual([])
  f.failPeers(null)
  await f.loop()
  expect(commentBodies(f)).toHaveLength(1)
})

test("a note to a running holder whose program cannot be steered never waits on it: with no other holder to take it, it lands on the ticket", async () => {
  const f = await fixture()
  f.elsewhere.push({ ...workerOn("w-builder", "THE-1", "running"), refs: [AT_BACKLOG("THE-1"), DEADLINES] })
  f.unsteerable.add("w-builder")
  expect(await f.invoke("ticketNote", { ticket: "THE-1", body: NOTE }, SENDER)).toEqual({ outcome: "commented", ticket: "THE-1" })
  expect(f.mail).toEqual([])
  expect(commentBodies(f)).toEqual([expect.stringContaining(NOTE)])
  expect(f.requests.standing.filter((request) => request.kind === TICKET_NOTE)).toEqual([])
})

test("a note to a holder that cannot be steered waits only for the holders that can take it", async () => {
  const f = await fixture()
  f.elsewhere.push({ ...workerOn("w-builder", "THE-1", "running"), refs: [AT_BACKLOG("THE-1"), DEADLINES] }, { ...workerOn("w-reviewer", "THE-1", "idle"), refs: [AT_BACKLOG("THE-1"), DEADLINES] })
  f.unsteerable.add("w-builder")
  expect(await f.invoke("ticketNote", { ticket: "THE-1", body: NOTE }, SENDER)).toEqual({ outcome: "held", for: ["called-w-reviewer"] })
  expect(f.mail).toEqual([])
  expect(commentBodies(f)).toEqual([])
})

test("a ticket-note request for a ticket the source does not know is refused with the reason, and nothing is written", async () => {
  const f = await fixture()
  await f.requests.handle("asker").open({ to: "backlog", kind: TICKET_NOTE, input: { ticket: "THE-9", from: "brave-heron", body: NOTE }, id: "note-unknown" })
  await f.requests.handle("asker").open({ to: "backlog", kind: TICKET_NOTE, input: { ticket: "THE-1", from: "brave-heron" }, id: "note-shapeless" })
  await f.loop()
  const outcomeOf = (id: string) => f.requests.props("asker").asked.find((request) => request.id === id)?.outcome
  expect(outcomeOf("note-unknown")).toMatchObject({ state: "refused", refusal: "THE-9 is not a ticket on Linear · THE, and nobody holds it, so the note has nowhere to go: Linear refused: Entity not found: Issue" })
  expect(outcomeOf("note-shapeless")).toMatchObject({ state: "refused", refusal: "A ticket-note carries the ticket, who it is from, and the note." })
  expect(f.happened.filter((event) => event.kind === "commented")).toEqual([])
  await expect(f.invoke("ticketNote", { ticket: "THE-9", body: NOTE }, SENDER)).rejects.toThrow("THE-9 is not a ticket on Linear · THE, and nobody holds it")
})

test("a note for a ticket Linear does not have reaches the running session that holds it at once, with nothing to wait for", async () => {
  const f = await fixture()
  f.elsewhere.push({ ...workerOn("w-builder", "THE-9", "running"), refs: [AT_BACKLOG("THE-9"), DEADLINES] })
  expect(await f.invoke("ticketNote", { ticket: "THE-9", body: NOTE }, SENDER)).toEqual({ outcome: "sent", to: ["called-w-builder"], for: [] })
  expect(f.mail).toEqual([expect.objectContaining({ id: "w-builder", delivery: "steer", when: "running" })])
  expect(commentBodies(f)).toEqual([])
})

test("a note for a ticket nobody holds waits while Linear cannot be read, and lands on the ticket once it can", async () => {
  const f = await fixture()
  f.failReads(new Error("Linear is unreachable"))
  expect(await f.invoke("ticketNote", { ticket: "THE-1", body: NOTE }, SENDER)).toMatchObject({ outcome: "pending" })
  await f.loop()
  expect(commentBodies(f)).toEqual([])
  expect(f.requests.standing.filter((request) => request.kind === TICKET_NOTE)).toHaveLength(1)
  f.failReads(null)
  await f.loop()
  expect(commentBodies(f)).toEqual([expect.stringContaining(NOTE)])
  expect(f.requests.standing.filter((request) => request.kind === TICKET_NOTE)).toEqual([])
})

test("a note is said once: the same note again, or a request whose comment landed but whose answer was lost, settles without a second comment", async () => {
  const f = await fixture()
  f.loseNextCommentReceipt()
  expect(await f.invoke("ticketNote", { ticket: "THE-1", body: NOTE }, SENDER)).toMatchObject({ outcome: "pending" })
  await f.loop()
  expect(await f.invoke("ticketNote", { ticket: "THE-1", body: NOTE }, SENDER)).toEqual({ outcome: "commented", ticket: "THE-1" })
  const asker = f.requests.handle("asker")
  const input = { ticket: "THE-1", from: "brave-heron", body: "Second thought." }
  await asker.open({ to: "backlog", kind: TICKET_NOTE, input, id: "note-twice" })
  await asker.open({ to: "backlog", kind: TICKET_NOTE, input, id: "note-twice" })
  await f.loop()
  await f.loop()
  expect(f.requests.props("asker").asked.find((request) => request.id === "note-twice")?.outcome).toMatchObject({ state: "settled", result: { outcome: "commented", ticket: "THE-1" } })
  expect(f.happened.filter((event) => event.kind === "commented").map((event) => event.kind === "commented" && event.body.split("\n")[0])).toEqual([NOTE, "Second thought."])
  expect(f.requests.props("backlog").asked).toEqual([])
})

test("a note whose comment landed but whose answer was lost is never mailed too when a holder then runs, even on a pass Linear cannot be read on", async () => {
  const f = await fixture()
  f.loseNextCommentReceipt()
  expect(await f.invoke("ticketNote", { ticket: "THE-1", body: NOTE }, SENDER)).toMatchObject({ outcome: "pending" })
  const holder = (status: "running" | "idle"): SessionPeer => ({ ...workerOn("w-late", "THE-1", status), refs: [{ kind: "ticket", id: "THE-1", target: { station: "backlog", desk: "THE-1" } }, DEADLINES] })
  f.elsewhere.push(holder("idle"))
  await f.loop()
  f.elsewhere.splice(0, 1, holder("running"))
  f.failReads(new Error("Linear is unreachable"))
  await f.loop()
  await f.loop()
  expect(f.mail).toEqual([])
  expect(f.requests.standing.filter((request) => request.kind === TICKET_NOTE)).toHaveLength(1)
  f.failReads(null)
  await f.loop()
  await f.loop()
  expect(f.mail).toEqual([])
  expect(commentBodies(f)).toEqual([expect.stringContaining(NOTE)])
  expect(f.requests.standing.filter((request) => request.kind === TICKET_NOTE)).toEqual([])
})

test("a note never starts work: no worker is asked for, no lane starts, nothing is ranked", async () => {
  const f = await fixture([{ id: "THE-1", status: "backlog" }])
  await f.loop()
  const before = f.kit.conversations.length
  await f.invoke("ticketNote", { ticket: "THE-1", body: NOTE }, SENDER)
  await f.loop()
  expect(f.kit.conversations.length).toBe(before)
  expect(f.requests.standing.filter((request) => request.kind !== TICKET_NOTE)).toEqual([])
  expect(f.happened.filter((event) => event.kind !== "commented")).toEqual([])
})

test("a project's desk reads the project's open tickets, asking the source by the project's id, the sessions on it, and the newest page of the mail among them, and starts nothing", async () => {
  const f = await fixture([{ id: "THE-1", title: "Emit Deadline events", priority: "high" }, { id: "THE-2", title: "Deadline digest", project: { id: "p1", name: "Deadlines" } }, { id: "THE-3", title: "Shipped digest", status: "done" }])
  await f.loop()
  f.listAsked.length = 0
  f.elsewhere.push(workerOn("w-builder", "THE-1", "running"))
  f.among.push({ id: "m1", revision: 1, at: "2026-09-15T09:00:00Z", from: { id: "w-builder", callsign: "called-w-builder" }, to: { id: "w-reviewer", callsign: "called-w-reviewer" }, delivery: "steer", body: "The payload moved to ISO dates.", tags: [], via: null, spoken: true })
  const read = await f.invoke("projectDesk", { project: "p1", tickets: "cached" })
  expect(read).toMatchObject({
    kind: "known",
    project: { id: "p1", name: "Deadlines" },
    tickets: { kind: "read", tickets: [{ id: "THE-1", title: "Emit Deadline events", priority: "high", status: "inProgress", cycle: 42 }, { id: "THE-2", title: "Deadline digest" }] },
    peers: [{ id: "w-builder", callsign: "called-w-builder", station: { id: "workers", name: "Workers" }, glance: { status: "running", pendingRequests: 0 }, archived: false }],
    thread: { messages: [{ id: "m1", revision: 1, to: { id: "w-reviewer" } }], older: null },
  })
  expect(f.amongAsked).toEqual([{ ref: { kind: "project", id: "p1" }, before: null, limit: 20 }])
  expect(f.deskAsked).toEqual([{ project: "p1", standing: "open" }])
  expect(f.listAsked).toEqual([])
  expect(await f.invoke("projectClosed", { project: "p1", tickets: "cached" })).toMatchObject({ kind: "read", tickets: [{ id: "THE-3", title: "Shipped digest", status: "done" }] })
  expect(f.deskAsked).toEqual([{ project: "p1", standing: "open" }, { project: "p1", standing: "closed" }])
  expect(await f.invoke("projectDesk", { project: "p-gone", tickets: "cached" })).toEqual({ kind: "unknown", project: "p-gone" })
  expect(await f.invoke("projectThread", { project: "p1", before: "c1" })).toMatchObject({ messages: [{ id: "m1" }], older: null })
  expect(f.amongAsked.at(-1)).toEqual({ ref: { kind: "project", id: "p1" }, before: "c1", limit: 20 })
  expect(f.mail).toEqual([])
  expect(f.requests.standing).toEqual([])
})

test("a project's desk reads the pull requests the PRs station published under the project, as PRs files them, with when PRs read GitHub, asking GitHub nothing", async () => {
  const f = await fixture([{ id: "THE-1", title: "Emit Deadline events" }])
  await f.loop()
  const desk = (project: string) => f.invoke("projectDesk", { project, tickets: "cached" })
  expect(await desk("p1")).toMatchObject({ kind: "known", prs: { kind: "unpublished" } })
  const published = (number: number, ticket: string | null, project: string | null) => ({ number, title: `PR ${number}`, url: `https://github.com/acme/repo/pull/${number}`, ticket, project, state: "needs" as const, word: "Needs you" })
  const readAt = "2026-09-15T09:58:00.000Z"
  await publishPrs(prsPath({ XDG_STATE_HOME: f.state }, "fixers"), { station: "fixers", readAt, prs: [published(212, "THE-1", "p1"), published(213, "THE-80", "p0"), published(214, null, null), published(215, "THE-80", "p1")] })
  expect(await desk("p1")).toMatchObject({ kind: "known", prs: { kind: "published", published: { station: "fixers", readAt, prs: [published(212, "THE-1", "p1"), published(215, "THE-80", "p1")] } } })
  expect(await desk("p0")).toMatchObject({ kind: "known", prs: { kind: "published", published: { prs: [published(213, "THE-80", "p0")] } } })
})

test("two desks open on a project for half an hour, each reading every 30 seconds, ask the source for its open tickets a bounded number of times, and for its closed tickets only once one unfolds them", async () => {
  const f = await fixture([{ id: "THE-1", title: "Emit Deadline events" }, { id: "THE-3", title: "Shipped digest", status: "done" }])
  await f.loop()
  for (let reads = 0; reads < 60; reads += 1) {
    await Promise.all([f.invoke("projectDesk", { project: "p1", tickets: "cached" }), f.invoke("projectDesk", { project: "p1", tickets: "cached" })])
    f.pass(0.5)
  }
  expect(f.deskAsked.filter((asked) => asked.standing === "open").length).toBeLessThanOrEqual(7)
  expect(f.deskAsked.filter((asked) => asked.standing === "closed")).toEqual([])
  await Promise.all([f.invoke("projectClosed", { project: "p1", tickets: "cached" }), f.invoke("projectClosed", { project: "p1", tickets: "cached" })])
  expect(f.deskAsked.filter((asked) => asked.standing === "closed")).toEqual([{ project: "p1", standing: "closed" }])
})

test("Read again asks the source for the project's tickets now, past the five minutes it holds them, and a ticket Backlog changes is read afresh by the next desk read", async () => {
  const f = await fixture([{ id: "THE-1", title: "Emit Deadline events" }])
  await f.loop()
  await f.invoke("projectDesk", { project: "p1", tickets: "cached" })
  await f.invoke("projectDesk", { project: "p1", tickets: "cached" })
  expect(f.deskAsked).toHaveLength(1)
  await f.invoke("projectDesk", { project: "p1", tickets: "fresh" })
  expect(f.deskAsked).toHaveLength(2)
  await f.invoke("update", { id: "THE-1", patch: { priority: "urgent" } })
  expect(await f.invoke("projectDesk", { project: "p1", tickets: "cached" })).toMatchObject({ tickets: { kind: "read", tickets: [{ id: "THE-1", priority: "urgent" }] } })
  expect(f.deskAsked).toHaveLength(3)
})

test("only the person reads a project's tickets from the source now: an agent on the project asking fresh is served what Backlog read in the last five minutes", async () => {
  const f = await fixture([{ id: "THE-1", title: "Emit Deadline events" }, { id: "THE-3", title: "Shipped digest", status: "done" }])
  await f.loop()
  f.elsewhere.push(workerOn("w-builder", "THE-1", "running"))
  await f.invoke("projectDesk", { project: "p1", tickets: "cached" }, agentCaller("w-builder"))
  await f.invoke("projectClosed", { project: "p1", tickets: "cached" }, agentCaller("w-builder"))
  for (let reads = 0; reads < 5; reads += 1) {
    await f.invoke("projectDesk", { project: "p1", tickets: "fresh" }, agentCaller("w-builder"))
    await f.invoke("projectClosed", { project: "p1", tickets: "fresh" }, agentCaller("w-builder"))
  }
  expect(f.deskAsked).toEqual([{ project: "p1", standing: "open" }, { project: "p1", standing: "closed" }])
  await f.invoke("projectDesk", { project: "p1", tickets: "fresh" })
  await f.invoke("projectClosed", { project: "p1", tickets: "fresh" })
  expect(f.deskAsked).toHaveLength(4)
})

test("an agent off the project is refused its closed tickets as it is the desk", async () => {
  const f = await fixture()
  await f.loop()
  f.elsewhere.push(workerOn("w-builder", "THE-1", "running"))
  await expect(f.invoke("projectClosed", { project: "p0", tickets: "cached" }, agentCaller("w-builder"))).rejects.toThrow("not on it")
  expect(f.deskAsked).toEqual([])
})

test("a project's desk no session points at reads an empty thread and no work", async () => {
  const f = await fixture()
  await f.loop()
  expect(await f.invoke("projectDesk", { project: "p1", tickets: "cached" })).toMatchObject({ kind: "known", peers: [], thread: { messages: [], older: null } })
})

test("an agent granted the project desk reads it only for a project it is on: another project's sessions and mail stay out of its reach", async () => {
  const f = await fixture()
  await f.loop()
  const shipped = { kind: "project", id: "p0", target: { station: "backlog", desk: "project:p0" } }
  f.elsewhere.push(workerOn("w-builder", "THE-1", "running"), { ...workerOn("w-shipped", "THE-80", "running"), refs: [AT_BACKLOG("THE-80"), shipped] })
  expect(await f.invoke("projectDesk", { project: "p1", tickets: "cached" }, agentCaller("w-builder"))).toMatchObject({ kind: "known", project: { id: "p1" } })
  await expect(f.invoke("projectDesk", { project: "p0", tickets: "cached" }, agentCaller("w-builder"))).rejects.toThrow("not on it")
  await expect(f.invoke("projectThread", { project: "p0", before: "c1" }, agentCaller("w-builder"))).rejects.toThrow("not on it")
  expect(f.amongAsked).toEqual([{ ref: { kind: "project", id: "p1" }, before: null, limit: 20 }])
  expect(await f.invoke("projectDesk", { project: "p0", tickets: "cached" })).toMatchObject({ kind: "known", peers: [{ id: "w-shipped" }] })
})

const LEAD_REFS = [DEADLINES, { kind: "project-lead", id: "p1", target: { station: "backlog", desk: "project:p1" } }, { kind: "leads", id: "lead" }]
const restingWorker = (id: string, ticket: string): SessionPeer => ({ ...workerOn(id, ticket, "idle"), glance: { program: "pi", status: "exited", revision: 1, epoch: 1, pendingRequests: 0, asks: { waiting: 0, open: 0 } } })
const askLead = (f: Awaited<ReturnType<typeof fixture>>, words: string) => f.invoke("projectLead", { project: "p1", words }) as Promise<{ sessionId: string }>
const leadOn = (f: Awaited<ReturnType<typeof fixture>>) => f.kit.conversations.filter((conversation) => conversation.refs?.some((ref) => ref.kind === "project-lead"))
const turnsStarted = (f: Awaited<ReturnType<typeof fixture>>) => f.kit.conversations.flatMap((conversation) => [...conversation.prompts.slice(conversation.details.prompt === undefined ? 0 : 1), ...conversation.revives])

test("R16: a project's first live peer brings it one resting lead: spawned with no words, it starts no turn, and the passes wake no one, mail no one and ask for no work", async () => {
  const f = await fixture([{ id: "THE-1", status: "inProgress" }, { id: "THE-2", status: "backlog" }, { id: "THE-3", status: "prioritized" }])
  f.elsewhere.push(workerOn("w-builder", "THE-1", "running"), restingWorker("w-resting", "THE-2"))
  const before = f.kit.conversations.length
  await f.loop()
  await f.loop()
  await f.loop()
  expect(f.kit.conversations.length).toBe(before + 1)
  const [lead] = leadOn(f)
  expect(lead).toMatchObject({ displayName: "Lead · Deadlines", refs: LEAD_REFS, alive: false, begins: "resting", prompts: [], revives: [] })
  expect(lead!.details.prompt).toBeUndefined()
  expect(turnsStarted(f)).toEqual([])
  expect(f.mail).toEqual([])
  expect(f.requests.standing).toEqual([])
})

test("R16: no live peer, no lead: a project whose sessions all rest is brought none", async () => {
  const f = await fixture()
  f.elsewhere.push(restingWorker("w-resting", "THE-1"))
  await f.loop()
  await f.loop()
  expect(leadOn(f)).toEqual([])
})

test("R16: a resting lead is never woken by a pass nor by the desk being opened, though its project's peers work", async () => {
  const f = await fixture()
  f.elsewhere.push(workerOn("w-builder", "THE-1", "running"))
  await f.loop()
  const [lead] = leadOn(f)
  await f.invoke("projectDesk", { project: "p1", tickets: "cached" })
  await f.invoke("projectThread", { project: "p1", before: "c1" })
  await f.loop()
  await f.loop()
  expect(f.kit.get(lead!.id)).toMatchObject({ alive: false, revives: [], prompts: [] })
  expect(f.mail).toEqual([])
})

test("a lead moved to another station is found where it stands: neither a pass nor Brian's words spawn a second one", async () => {
  const f = await fixture()
  const moved: SessionPeer = { ...workerOn("lead-moved", "THE-1", "idle"), displayName: "Lead · Deadlines", refs: LEAD_REFS }
  f.elsewhere.push(workerOn("w-builder", "THE-1", "running"), moved)
  const before = f.kit.conversations.length
  await f.loop()
  await f.loop()
  await askLead(f, "Is anything blocked?").catch(() => null)
  expect(f.kit.conversations.length).toBe(before)
  expect(leadOn(f)).toEqual([])
})

test("an archived lead is not brought back by a pass; the project's next first live peer brings a new one", async () => {
  const f = await fixture()
  f.elsewhere.push(workerOn("w-builder", "THE-1", "running"))
  await f.loop()
  const [first] = leadOn(f)
  await f.kit.sessions.archive(first!.id)
  await f.loop()
  expect(leadOn(f).filter((lead) => lead.id !== first!.id)).toEqual([])
  f.elsewhere.splice(0, 1, restingWorker("w-builder", "THE-1"))
  await f.loop()
  f.elsewhere.splice(0, 1, workerOn("w-builder", "THE-1", "running"))
  await f.loop()
  expect(leadOn(f).filter((lead) => lead.id !== first!.id)).toEqual([expect.objectContaining({ alive: false, prompts: [] })])
})

test("the lead Brian woke rests when its project's last live peer goes, and not while one is live", async () => {
  const f = await fixture()
  f.elsewhere.push(workerOn("w-builder", "THE-1", "running"))
  await f.loop()
  const { sessionId } = await askLead(f, "Is anything blocked?")
  f.kit.settle(sessionId)
  await f.loop()
  expect(f.kit.get(sessionId).alive).toBe(true)
  f.elsewhere.splice(0, 1, restingWorker("w-builder", "THE-1"))
  await f.loop()
  expect(f.kit.get(sessionId)).toMatchObject({ alive: false, revives: ["words"] })
  expect(f.mail).toEqual([])
})

test("a lead Brian talks to while no peer of its project is live stays up: no pass rests it, since nothing went from live to not", async () => {
  const f = await fixture()
  f.elsewhere.push(restingWorker("w-resting", "THE-1"))
  await f.loop()
  const { sessionId } = await askLead(f, "What did THE-1 decide?")
  f.kit.settle(sessionId)
  await f.loop()
  await f.loop()
  expect(f.kit.get(sessionId).alive).toBe(true)
})

test("what was live survives a restart: the lead stays up while the peer stays live, and rests once the peer live before the restart goes", async () => {
  const f = await fixture()
  f.elsewhere.push(workerOn("w-builder", "THE-1", "running"))
  await f.loop()
  const { sessionId } = await askLead(f, "Who is on Deadlines?")
  f.kit.settle(sessionId)
  f.restart()
  await f.loop()
  expect(leadOn(f)).toHaveLength(1)
  expect(f.kit.get(sessionId).alive).toBe(true)
  f.elsewhere.splice(0, 1, restingWorker("w-builder", "THE-1"))
  f.restart()
  await f.loop()
  expect(f.kit.get(sessionId).alive).toBe(false)
})

test("a lead asking Brian when the last peer goes is left alone, and rests once it stands idle", async () => {
  const f = await fixture()
  f.elsewhere.push(workerOn("w-builder", "THE-1", "running"))
  await f.loop()
  const { sessionId } = await askLead(f, "Is anything blocked?")
  f.kit.settle(sessionId, { status: "waiting", pendingRequests: 1 })
  f.elsewhere.splice(0, 1, restingWorker("w-builder", "THE-1"))
  await f.loop()
  expect(f.kit.get(sessionId).alive).toBe(true)
  f.kit.settle(sessionId)
  await f.loop()
  expect(f.kit.get(sessionId).alive).toBe(false)
})

test("Brian's words on the desk with no lead standing open the project's one lead: Backlog's session, wearing the project's ref and the lead's role, briefed by its skill, hearing his words as his own turn", async () => {
  const f = await fixture()
  await f.loop()
  const { sessionId } = await askLead(f, "What does the review on THE-1 change?")
  const lead = conversationOf(f, sessionId)
  expect(lead.displayName).toBe("Lead · Deadlines")
  expect(lead.refs).toEqual(LEAD_REFS)
  expect(lead.details.prompt).toBeUndefined()
  expect(lead.details.skills?.["project-lead"]).toContain("# Project lead · Deadlines")
  expect(lead.prompts.map((prompt) => prompt.message)).toEqual(["What does the review on THE-1 change?"])
  expect(await askLead(f, "And THE-2?")).toEqual({ sessionId })
  expect(leadOn(f)).toHaveLength(1)
  expect(lead.prompts.map((prompt) => prompt.message)).toEqual(["What does the review on THE-1 change?", "And THE-2?"])
  await f.loop()
  expect(conversationOf(f, sessionId).refs).toEqual(LEAD_REFS)
})

test("a pass and Brian's words that both find no lead at the same moment open one lead between them, and his words reach it", async () => {
  const f = await fixture()
  f.elsewhere.push(workerOn("w-builder", "THE-1", "running"))
  let asked: Promise<{ sessionId: string }> | null = null
  f.onNextSpawn(() => { asked = askLead(f, "Is anything blocked?") })
  await f.loop()
  const { sessionId } = await asked!
  expect(leadOn(f)).toHaveLength(1)
  expect(leadOn(f)[0]!.id).toBe(sessionId)
  expect(f.kit.get(sessionId).prompts.map((prompt) => prompt.message)).toEqual(["Is anything blocked?"])
})

test("Brian's words wake the resting lead a peer brought, as his own turn; asking the lead is the person's alone", async () => {
  const f = await fixture()
  f.elsewhere.push(workerOn("w-builder", "THE-1", "running"))
  await f.loop()
  const [lead] = leadOn(f)
  expect(await askLead(f, "Still there?")).toEqual({ sessionId: lead!.id })
  expect(f.kit.get(lead!.id)).toMatchObject({ alive: true, revives: ["words"] })
  expect(f.kit.get(lead!.id).prompts.map((prompt) => prompt.message)).toEqual(["Still there?"])
  expect(leadOn(f)).toHaveLength(1)
  expect(f.station.actions?.projectLead?.access).toBe("user")
  expect(f.station.actions?.projectLead?.delegable).toBeUndefined()
  await expect(f.invoke("projectLead", { project: "p-gone", words: "Hello?" })).rejects.toThrow("p-gone")
})

test("a project's lead is its peers' peer: its project's reads list it, and a session on the project finds it there", async () => {
  const f = await fixture()
  f.elsewhere.push(workerOn("w-builder", "THE-1", "running"))
  await f.loop()
  const [lead] = leadOn(f)
  expect((await f.tend.sessions.peers({ kind: "project", id: "p1" })).sessions.map((peer) => peer.id)).toEqual([lead!.id, "w-builder"])
  expect(await f.invoke("projectDesk", { project: "p1", tickets: "cached" }, agentCaller("w-builder"))).toMatchObject({ kind: "known", peers: [{ id: lead!.id, callsign: `called-${lead!.id}`, station: { id: "backlog" } }, { id: "w-builder" }] })
})

test("a project's lead reaches its project's reads and its own session, and nothing else: no ticket notes; it reads its own project's desk, never another's", async () => {
  const f = await fixture()
  await f.loop()
  f.elsewhere.push(workerOn("w-builder", "THE-1", "running"))
  const { sessionId } = await askLead(f, "Who is on Deadlines?")
  const glance = { ...f.kit.props().find((session) => session.id === sessionId)!, machine: "m" }
  const ctx = { machine: "m", id: "backlog", title: "Backlog", sessions: [], requests: [], asked: [], fallback: null, signal: new AbortController().signal }
  expect(await f.station.sessionCapabilities!.forSession(glance, ctx)).toEqual([
    { operations: ["actions.backlog.projectDesk", "actions.backlog.projectThread", "actions.backlog.projectClosed"], resources: ["@action"] },
    { operations: ["sessions.draw", "sessions.messages", "sessions.await"], resources: [sessionId] },
    { operations: ["sessions.await"], resources: ["@tool"] },
  ])
  expect(await f.invoke("projectDesk", { project: "p1", tickets: "cached" }, agentCaller(sessionId))).toMatchObject({ kind: "known", peers: [{ id: sessionId }, { id: "w-builder" }] })
  await expect(f.invoke("projectDesk", { project: "p0", tickets: "cached" }, agentCaller(sessionId))).rejects.toThrow("not on it")
  expect(f.station.actions?.projectDesk?.access).toBe("all")
  expect(f.station.actions?.projectThread?.access).toBe("all")
})

test("a pass names the project's lead in the draw and keeps the status page on its board: drawn once, never again while nothing moved; a tend without boards still names the lead", async () => {
  const f = await fixture()
  await f.loop()
  f.elsewhere.push(workerOn("w-builder", "THE-1", "running"))
  await f.loop()
  const [lead] = leadOn(f)
  expect(lead).toBeDefined()
  expect(f.lastDraw().leads).toEqual({ p1: lead!.id })
  const patches: { session?: string; board: string; ops: readonly { op: string; shape?: { id: string; html?: string } }[] }[] = []
  let shapes: { id: string; kind: string; html?: string }[] = []
  Object.assign(f.tend, { board: {
    read: async () => ({ boards: shapes.length === 0 ? {} : { project: { revision: patches.length, shapes } }, owner: { session: lead!.id } }),
    patch: async (input: (typeof patches)[number]) => {
      patches.push(input)
      shapes = input.ops.flatMap((op) => (op.shape === undefined ? [] : [{ kind: "html", ...op.shape }]))
      return {}
    },
  } })
  await f.loop()
  await f.loop()
  expect(patches.map((patch) => [patch.session, patch.board])).toEqual([[lead!.id, "project"]])
  expect(shapes[0]?.html).toContain("data-board-session=\"w-builder\"")
  expect(f.lastDraw().leads).toEqual({ p1: lead!.id })
})

test("an agent's note to a ticket a working session holds reaches it as a steer, and starts nothing", async () => {
  const f = await fixture()
  await f.loop()
  f.elsewhere.push({ ...workerOn("w-builder", "THE-1", "running"), refs: [AT_BACKLOG("THE-1"), DEADLINES] })
  const { sessionId } = await askLead(f, "Tell THE-1's builder the payload moved to ISO dates.")
  const before = f.kit.conversations.length
  expect(await f.invoke("ticketNote", { ticket: "THE-1", body: NOTE }, agentCaller(sessionId))).toMatchObject({ outcome: "sent" })
  expect(f.mail.map((held) => [held.id, held.delivery])).toEqual([["w-builder", "steer"]])
  expect(f.kit.conversations.length).toBe(before)
  expect(f.requests.standing.filter((request) => request.kind !== TICKET_NOTE)).toEqual([])
})

const stoppableStation = () => {
  const state = temp("tend-backlog-stop-")
  const kit = conversationTestKit()
  const draws: BacklogDraw[] = []
  const steps: string[] = []
  const indexing = Promise.withResolvers<void>()
  let blockIndex = false
  const tend = { draw: async (draw: BacklogDraw) => { draws.push(draw) }, manage: () => ({ retire: async () => {} }), sessions: kit.sessions } as unknown as Tend<BacklogDraw, WorkerCard>
  const station = createBacklogStation(createWorkflowProfile(EXAMPLE_WORKFLOW_SETTINGS, stationIoFixture().io), { me: "me", capacity: 5, statePath: join(state, "tend", "backlog", "backlog.json"), branch: "brian", team: "THE", workspaceRepo: "monorepo", productChannel: "product", dueDates: DUE_DATES, followUpQueue: FOLLOW_UP_QUEUE }, {
    environment: { XDG_STATE_HOME: state }, checkoutExists: async () => true, now: () => NOW,
    checkouts: { ready: async () => CHECKOUT, warm: async () => { steps.push("warm") }, settled: async () => {} },
    tickets: () => ({
      name: "Linear · THE",
      list: async () => { steps.push("list"); return [] },
      read: async () => { throw new Error("none") },
      search: async () => [],
      projectTickets: async () => [], dueDates: async () => [],
      facets: async () => { steps.push("facets"); return { members: [], projects: [], cycles: [] } },
      index: async () => {
        steps.push("index")
        if (blockIndex) { indexing.resolve(); await new Promise(() => {}) }
        return { prefixes: [], projects: [], tickets: [] }
      },
      comment: async () => "c", create: async () => "x", update: async () => {},
    }),
  })
  const run = (signal: AbortSignal) => station.loop!.run(tend, { machine: "m", id: "backlog", title: "Backlog", sessions: [], requests: [], asked: [], fallback: null, signal })
  return { run, draws, steps, indexing: indexing.promise, blockIndex: () => { blockIndex = true } }
}

test("a pass stopped while it waits on the ticket index ends at once: no later step runs and nothing is drawn", async () => {
  const s = stoppableStation()
  s.blockIndex()
  const stop = new AbortController()
  const passing = s.run(stop.signal)
  await s.indexing
  stop.abort(new Error("reloading"))
  await passing
  expect(s.steps).toEqual(["facets", "index"])
  expect(s.draws).toEqual([])
})

test("a pass whose stop came before it began does nothing", async () => {
  const s = stoppableStation()
  const stop = new AbortController()
  stop.abort(new Error("reloading"))
  await s.run(stop.signal)
  expect(s.steps).toEqual([])
  expect(s.draws).toEqual([])
})

test("a pass never stopped runs every step through to the draw", async () => {
  const s = stoppableStation()
  await s.run(new AbortController().signal)
  expect(s.steps).toContain("index")
  expect(s.steps.at(-1)).toBe("warm")
  expect(s.draws).toHaveLength(1)
})

const retriedBuilder = async () => {
  const state = temp("tend-backlog-state-")
  const daemon = requestTestKit({ stations: ["backlog", "workers"] })
  let entries: RosterEntry[] = []
  const listed = [ticket({ id: "THE-1", title: "Emit Deadline events" })]
  const workspaces: ManagedWorkspaces = { prepare: async ({ slot, repository, branch }) => ({ slot, repository, branch: branch ?? "main", checkout: `/work/${slot}`, head: "0000000", created: false }), remove: async () => {}, list: async () => [], pruneSpares: async () => {} }
  const station = createBacklogStation(createWorkflowProfile(EXAMPLE_WORKFLOW_SETTINGS, stationIoFixture().io), { me: "me", capacity: 5, statePath: join(state, "tend", "backlog", "backlog.json"), branch: "brian", team: "THE", workspaceRepo: "monorepo", productChannel: "product", dueDates: DUE_DATES, followUpQueue: FOLLOW_UP_QUEUE }, {
    environment: { XDG_STATE_HOME: state },
    checkoutExists: async () => true,
    now: () => NOW,
    entries: async () => entries,
    workers: { workspacesFor: () => workspaces },
    tickets: () => ({ name: "Linear · THE", list: async () => listed, read: async (id) => listed.find((candidate) => candidate.id === id)!, search: async () => [], projectTickets: async () => [], dueDates: async () => [], facets: async () => ({ members: [], projects: [{ id: "p1", name: "Deadlines" }], cycles: [] }), index: async () => INDEX, comment: async () => "c1", create: async () => "x", update: async () => {} }),
  })
  const kit = conversationTestKit()
  const draws: BacklogDraw[] = []
  const tend = { draw: async (draw: BacklogDraw) => { draws.push(draw) }, manage: () => ({ retire: async () => {} }), requests: daemon.handle("backlog"), sessions: kit.sessions } as unknown as Tend<BacklogDraw, WorkerCard>
  const ctx = (caller: ActionProps["caller"] = { kind: "user" }): ActionProps => ({ machine: "m", id: "backlog", title: "Backlog", sessions: kit.props().map((session) => ({ ...session, machine: "m" })), ...daemon.props("backlog"), fallback: null, signal: new AbortController().signal, caller, checked: null, agentChoice: { kind: "not-requested" } })
  const entryOf = (slot: string, sessionId: string, goal: string, retryOf?: string): RosterEntry => ({ slot, sessionId, role: "frontline", supervisor: null, root: slot, origin: { kind: "station", stationId: "backlog", goal }, goal, ...(retryOf === undefined ? {} : { retryOf }) })
  const loop = () => station.loop!.run(tend, ctx())
  const report = (sessionId: string) => Promise.resolve(station.actions!.report!.run(tend, { kind: "done", summary: "PR open", pr: "#12", why: "one file, tests green" } as never, ctx(agentCaller(sessionId))))
  await loop()
  await station.actions!.keep!.run(tend, { id: "THE-1" } as never, ctx())
  await station.actions!.start!.run(tend, { id: "THE-1" } as never, ctx())
  await loop()
  let goal = ""
  await launchRequested({ tend: { requests: daemon.handle("workers") }, ctx: { id: "workers", ...daemon.props("workers") } }, async (request) => {
    goal = request.input.goal
    entries = [entryOf("slot-1", "sess-builder", goal)]
    return { slot: "slot-1" }
  })
  await loop()
  return {
    loop, report, draws,
    retry: (slot: string, sessionId: string, retryOf: string) => { entries = [...entries, entryOf(slot, sessionId, goal, retryOf)] },
    stray: (slot: string, sessionId: string, retryOf: string) => { entries = [...entries, entryOf(slot, sessionId, `Build something else`, retryOf)] },
  }
}

test("a builder Workers retried onto another program holds its ticket: the replacement's done report completes the assignment, and the session it replaced is refused", async () => {
  const f = await retriedBuilder()
  f.retry("slot-2", "sess-retry", "slot-1")
  await f.loop()
  expect(f.draws.at(-1)!.rows[0]).toMatchObject({ id: "THE-1", sessions: { start: { id: "sess-retry" } } })
  expect(await f.report("sess-retry")).toEqual({ accepted: true })
  await f.loop()
  expect(f.draws.at(-1)!.rows[0]).toMatchObject({ headline: "Built · #12 · one file, tests green", refs: [{ kind: "pr", id: "#12" }], sessions: { start: { id: "sess-retry", reported: true } } })
  await expect(f.report("sess-builder")).rejects.toThrow("No current Backlog assignment belongs to this session.")
})

test("a retry of a retry holds the ticket through its newest session", async () => {
  const f = await retriedBuilder()
  f.retry("slot-2", "sess-retry", "slot-1")
  await f.loop()
  f.retry("slot-3", "sess-retry-again", "slot-2")
  await f.loop()
  expect(f.draws.at(-1)!.rows[0]).toMatchObject({ id: "THE-1", sessions: { start: { id: "sess-retry-again" } } })
  await expect(f.report("sess-retry")).rejects.toThrow("No current Backlog assignment belongs to this session.")
  expect(await f.report("sess-retry-again")).toEqual({ accepted: true })
})

test("a retry of a Worker Backlog never started changes nothing: the builder it started still holds the ticket", async () => {
  const f = await retriedBuilder()
  f.stray("slot-9", "sess-stray", "slot-elsewhere")
  await f.loop()
  expect(f.draws.at(-1)!.rows[0]).toMatchObject({ id: "THE-1", sessions: { start: { id: "sess-builder" } } })
  await expect(f.report("sess-stray")).rejects.toThrow("No current Backlog assignment belongs to this session.")
  expect(await f.report("sess-builder")).toEqual({ accepted: true })
})

test("a Backlog pass completes on a Workers roster where one entry carries a field Backlog doesn't know yet", async () => {
  const f = await fixture()
  const root = defaultRosterRoot({ XDG_STATE_HOME: f.state }, f.profile.state.namespace("workers"))
  mkdirSync(root, { recursive: true, mode: 0o700 })
  const roster = JSON.stringify({ version: 1, entries: [{ slot: "one", role: "background", origin: { kind: "user" }, supervisor: null, root: "one", goal: "One", sessionId: "sess-one", workspace: { mode: "foreign" }, fieldFromTheFutureBacklog: 1 }] })
  writeFileSync(join(root, "roster.json"), roster, { mode: 0o600 })
  await f.loop()
  expect(f.draws.length).toBeGreaterThan(0)
  expect(readFileSync(join(root, "roster.json"), "utf8")).toBe(roster)
})
