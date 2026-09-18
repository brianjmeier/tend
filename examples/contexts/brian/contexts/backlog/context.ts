// context.ts — the only file that knows Tend. Builds the store's Io from Tend's seams and declares the context: Brian's presses, the agents' verbs (every one `access: "all"` — a builder is a Workers session, and the daemon reaches an agent of another context only at `all`), `report`, and `ask`/`answer` from lib/asks.
//
//   sources/contract ← memory ← rules ← briefs ← lanes ← view ← store ← actions ← context
//   builders · filters · report · asks beside (each imports only to its left)

import { mkdir, readFile, writeFile } from "node:fs/promises"
import { dirname, join } from "node:path"

import { defineContext, type ActionProps, type ActionSection, type ContextProps, type InferActionInput, type Tend } from "tend"

import * as verbs from "./actions"
import { askOnTicket, ticketAdapter, ticketAnswers, waitOnTicket, withAsks } from "./asks"
import { branchOf } from "./briefs"
import { buildersOf } from "./builders"
import { choicesOf, clauseDrawn, filterChosen, filtersFile, type Filters } from "./filters"
import { refOf, type Io } from "./lanes"
import { wordsOf, type Ask } from "./lib/asks"
import { askActions, responseIn, settleAndDeliver } from "./lib/asks-actions"
import { asksRecord, type AsksRecord } from "./lib/asks-record"
import { callerOf } from "./lib/caller"
import { appendLedger, ledgerPath } from "./lib/ledger"
import { quietly } from "./lib/errors"
import { findOrCreateSession } from "./lib/find-or-create-session"
import { createManagedCommandRunner, type ManagedCommandHost } from "./lib/managed-command"
import { createProfileWorkers, type ProfileWorkersOptions } from "./lib/profile-workers"
import { requests, type Inbox } from "./lib/requests"
import { promptSessionContinuation, sendSessionContinuation } from "./lib/session-continuation"
import type { WorkerCard, WorkerSummary, WorkerTend } from "./lib/worker-delegation"
import { createWorkerRoster, defaultRosterRoot, type RosterEntry, type WorkerLaunchRef } from "./lib/worker-roster"
import type { WorkflowProfile } from "./lib/workflow-profile"
import type { Mode, Report, Subject, SwitchName, WornRef } from "./memory"
import type { BacklogDrawLike, DrawnRow, FilterClause } from "./presentation"
import { reportInput, reportOf, type ReportInput } from "./report"
import { settingsOf, type Settings } from "./settings"
import { managedDefaultBranch } from "./lib/managed-workspaces"
import type { Facets, TicketSource } from "./sources/contract"
import { linearSource } from "./sources/linear"
import { makeStore, type Store } from "./store"
import { needsYou, type Row } from "./view"

export type { Row } from "./view"
export type BacklogDraw = BacklogDrawLike

type BacklogTend = Tend<BacklogDraw, WorkerCard> & WorkerTend & ManagedCommandHost

/** A ticket that needs Brian, as the daemon's Inbox lists it. */
type InboxItem = { id: string; kind: "needs"; title: string; what: string; at: string; unresolved: true; target: { kind: "desk"; key: string } }

/** The seams a test stands in for: the source, Workers' inbox and roster, the asks record, the filters file, the spec sessions' workspaces. Production takes the profile's. */
export type BacklogSeams = {
  tickets?: (tend: BacklogTend) => TicketSource
  inbox?: Inbox
  entries?: () => Promise<readonly RosterEntry[]>
  asks?: AsksRecord
  filters?: Filters
  workers?: Pick<ProfileWorkersOptions, "workspacesFor">
  now?: () => number
}

const isWorking = (state: WorkerSummary["state"]) => state === "running" || state === "pending"
const isGone = (state: WorkerSummary["state"]) => state === "archived" || state === "departed"

const FILTERS_FILE = "backlog.filters.json"

const rowAskOf = (asks: readonly Ask[], row: Row): DrawnRow["ask"] => {
  const standing = askOnTicket(asks, row.id)
  if (standing === null) return null
  return { id: standing.id, from: standing.from.kind === "session" ? standing.from.id : "you", question: standing.question, kind: standing.kind, options: standing.options }
}

const rowWaitOf = (asks: readonly Ask[], row: Row): string | null => {
  const standing = waitOnTicket(asks, row.id)
  return standing === null ? null : wordsOf(standing).text
}

const isSameRef = (one: WornRef) => (other: WornRef) => one.kind === other.kind && one.id === other.id
/** Each ref once: what the ticket keeps first, then what its builder's session wears now. */
const wornOnce = (refs: readonly WornRef[]): WornRef[] => refs.filter((ref, index) => refs.findIndex(isSameRef(ref)) === index)

/** The ticket a spec session is spawned for, worn from spawn: the join the sidebar nests under and an ask's `about` falls back to. */
const ticketRefOf = (subject: Subject, context: string): WorkerLaunchRef => ({ ...refOf(subject), target: { context, desk: subject.ticket.id } })

export const createBacklogContext = (profile: WorkflowProfile, settings: Settings = settingsOf(), seams: BacklogSeams = {}) => {
  const contextId = profile.state.contextId("backlog")
  const workersId = profile.state.contextId("workers")
  const { delegation } = createProfileWorkers(profile, { namespace: "backlog", ...seams.workers })
  const now = seams.now ?? (() => Date.now())
  const stamp = () => new Date(now()).toISOString()
  const asks = seams.asks ?? asksRecord({ now: stamp })
  const filters = seams.filters ?? filtersFile(join(dirname(settings.statePath), FILTERS_FILE))
  const workersRoster = createWorkerRoster({ root: defaultRosterRoot(process.env, profile.state.namespace("workers")) })
  const builders = buildersOf({
    inbox: seams.inbox ?? requests(workersId),
    me: contextId,
    entries: seams.entries ?? (() => workersRoster.entries()),
    repository: settings.workspaceRepo,
    now,
  })
  const workerContext = (ctx: ContextProps) => ({ sessions: ctx.sessions.map((session) => ({ id: session.id, displayName: session.displayName, alive: session.alive, ...(session.conversation === undefined ? {} : { conversation: session.conversation }) })) })

  /* The store is built once, but every activation brings a fresh `ctx` (the daemon's sessions as of now): the Io reads the latest, never the one it was built with. */
  const latest: { tend: BacklogTend | null; ctx: ContextProps | null } = { tend: null, ctx: null }
  const current = () => {
    if (latest.tend === null || latest.ctx === null) throw new Error("The Backlog store has no activation yet.")
    return { tend: latest.tend, ctx: latest.ctx }
  }

  /** The reports workers filed, waiting for the tick that settles them; a refused or failed builder's report comes from the request. */
  const mailbox = new Map<string, Report[]>()
  const file = (sessionId: string, report: Report) => { mailbox.set(sessionId, [...(mailbox.get(sessionId) ?? []), report]) }

  const sources = new WeakMap<object, TicketSource>()
  const ticketsOf = (tend: BacklogTend): TicketSource => {
    const standing = sources.get(tend)
    if (standing !== undefined) return standing
    const made = seams.tickets === undefined ? linearSource({ runner: createManagedCommandRunner(tend), team: settings.team }) : seams.tickets(tend)
    sources.set(tend, made)
    return made
  }
  const openAsks = (): Ask[] => {
    try { return asks.openAsks() } catch { return [] }
  }
  /** A comment on a ticket a session asked answers the ask: settled on the record and mailed to the asker, on every read. */
  const answerFromTickets = async (tickets: Awaited<ReturnType<TicketSource["list"]>>) => {
    for (const { id, answer } of ticketAnswers(openAsks(), tickets)) await quietly(settleAndDeliver(asks, current().tend.sessions, id, answer, stamp))
  }

  let facets: Facets | null = null
  const refreshFacets = async (tend: BacklogTend) => { facets = (await quietly(ticketsOf(tend).facets())) ?? facets }

  const ioOf = (): Io => ({
    settings,
    now,
    file: {
      read: async (path) => {
        try { return await readFile(path, "utf8") } catch { return null }
      },
      write: async (path, text) => {
        await mkdir(dirname(path), { recursive: true })
        await writeFile(path, text)
      },
    },
    filter: () => filters.selected(),
    asks: openAsks,
    tickets: {
      get name() { return ticketsOf(current().tend).name },
      list: async (filter) => {
        const tickets = await ticketsOf(current().tend).list(filter)
        await answerFromTickets(tickets)
        return tickets
      },
      read: (id) => ticketsOf(current().tend).read(id),
      search: (words) => ticketsOf(current().tend).search(words),
      facets: () => ticketsOf(current().tend).facets(),
      comment: (id, text) => ticketsOf(current().tend).comment(id, text),
      create: (draft) => ticketsOf(current().tend).create(draft),
      update: (id, patch) => ticketsOf(current().tend).update(id, patch),
    },
    builders: builders.builders,
    // Our own spec sessions off this context's roster, and the builders off Workers' through the requests.
    roster: async () => {
      const { tend, ctx } = current()
      const projection = await delegation.reconcile(tend, workerContext(ctx))
      const activeAt = new Map(ctx.sessions.map((session) => [session.id, session.lastActiveAt === undefined ? undefined : Date.parse(session.lastActiveAt)]))
      const own = projection.workers.flatMap((worker) => {
        if (worker.sessionId === null || isGone(worker.state)) return []
        const startedAt = worker.createdAt === undefined ? 0 : Date.parse(worker.createdAt)
        const checkout = worker.workspace === undefined || worker.workspace.mode === "foreign" ? "" : worker.workspace.cwd
        return [{ id: worker.sessionId, running: isWorking(worker.state), checkout, startedAt, lastActiveAt: activeAt.get(worker.sessionId) ?? startedAt }]
      })
      return [...own, ...(await builders.roster())]
    },
    workers: {
      findOrCreate: async (remembered, { goal, branch }) => {
        const { tend, ctx } = current()
        const delegate = async () => {
          const worker = await delegation.delegate(tend, workerContext(ctx), {
            role: "background",
            goal,
            origin: { kind: "context", contextId, goal: goal.split("\n")[0] ?? goal },
            workspace: { mode: "isolated", repository: settings.workspaceRepo, branch: managedDefaultBranch(settings.workspaceRepo) },
            refs: subjectsOnBranch(branch).map((subject) => ticketRefOf(subject, contextId)),
          })
          return { id: worker.sessionId }
        }
        const provided = await findOrCreateSession(tend.sessions, remembered?.id ?? null, delegate)
        const at = now()
        if (provided.how === "found") return { session: remembered!, isNew: false }
        if (provided.how === "restored") return { session: { ...remembered!, running: false }, isNew: false }
        return { session: { id: provided.id, running: true, checkout: "", startedAt: at, lastActiveAt: at }, isNew: true }
      },
      send: (session, body) =>
        session.running
          ? promptSessionContinuation(current().tend.sessions, { id: session.id, message: body, revive: false, mode: "followUp" })
          : sendSessionContinuation(current().tend.sessions, { id: session.id, body, revive: true }),
      stop: (session) => current().tend.sessions.archive(session.id),
      retire: async (session) => {
        const { tend, ctx } = current()
        await delegation.archive(tend, workerContext(ctx), { sessionId: session.id })
      },
    },
    reports: { take: async (session) => mailbox.get(session.id)?.shift() ?? builders.take(session) },
    ledger: { append: (record) => appendLedger(ledgerPath(process.env, "backlog"), record) },
  })

  // One store, one Io: every write to a ticket goes through the store's, which stamps it — the verbs and the asks' adapter never hold an Io of their own.
  const store: Store = makeStore(ioOf())
  let loaded: Promise<void> | null = null
  /** The ticket whose lane is starting a session: the branch the lane asked for is the ticket's own — the worker creates it from the default branch its clone stands on. */
  const subjectsOnBranch = (branch: string): Subject[] => store.read().subjects.filter((subject) => branchOf(subject, settings) === branch)
  const storeOf = async (tend: BacklogTend, ctx: ContextProps): Promise<Store> => {
    latest.tend = tend
    latest.ctx = ctx
    loaded ??= store.load()
    await loaded
    return store
  }
  const worldOf = (standing: Store): verbs.World => ({ store: standing, io: standing.io })

  const drawOf = (standing: Store): BacklogDraw => {
    const state = standing.read()
    const rows = standing.rows()
    const open = openAsks()
    const selected = filters.selected()
    const saved = filters.saved()
    return {
      rows: rows.map((row) => ({ ...row, refs: wornOnce([...row.refs, ...builders.refsOf(row.sessions.start?.id ?? null)]), ask: rowAskOf(open, row), wait: rowWaitOf(open, row) })),
      switches: state.switches,
      sources: [standing.io.tickets.name],
      filter: {
        current: selected.clauses.map(clauseDrawn),
        saved: saved.clauses.map(clauseDrawn),
        isDefault: filters.isDefault(),
        ...(facets === null ? {} : { choices: choicesOf(facets) }),
        listed: rows.length,
        cost: null,
      },
      readAge: state.refreshedAt === 0 ? null : now() - state.refreshedAt,
      restingUntil: standing.restingUntil(),
      inbox: rows
        .filter(needsYou)
        .map((row): InboxItem => ({ id: `ticket:${row.id}`, kind: "needs", title: `${row.id} ${row.title}`, what: row.headline, at: new Date(now()).toISOString(), unresolved: true, target: { kind: "desk", key: row.id } })),
    }
  }

  const askVerbs = askActions<BacklogDraw, WorkerCard>({
    record: asks,
    // A question for the reporter goes onto the ticket at once, whatever the lane's mode: the answer is read as the next comment after it.
    adapters: { ticket: ticketAdapter((id, text) => store.io.tickets.comment(id, text)) },
    otherwise: async (tend, input) => {
      await tend.sessions.respond({ id: input.sessionId, requestId: input.requestId, response: responseIn(input) })
      return {}
    },
    now: stamp,
  })

  const idInput = { id: { type: "string", description: "The ticket's id, as the source names it: THE-4335." } } as const
  const wordsInput = { ...idInput, instruction: { type: "string", optional: true, description: "Your words for the worker, from the desk composer." } } as const
  const modeInput = { name: { type: "string", enum: ["speccing", "starting"], description: "Which lane." }, mode: { type: "string", enum: ["off", "on"], description: "off: nothing starts by itself. on: the lane starts on its own, and its worker decides whether the spec or the pull request lands or holds for your eyes, saying why." } } as const
  const clauseInput = {
    type: "object",
    properties: {
      assignee: { type: "string", optional: true, description: "me, anyone, unassigned, or a member's id." },
      cycle: { type: "string", optional: true, description: "current, next, previous, any, or a cycle number." },
      status: { type: "array", items: { type: "string", enum: ["triage", "backlog", "prioritized", "inProgress", "inReview", "done"] }, optional: true },
      project: { type: "string", optional: true },
    },
  } as const
  const filtersInput = { clauses: { type: "array", items: clauseInput, description: "The clauses, OR-ed; each an AND of its facets." } } as const
  const holdInput = { hold: { type: "string", optional: true, description: "Hold this write for a person's eyes instead of landing it: one specific sentence why. It waits on your ticket as its one proposal until posted or discarded." } } as const
  const patchInput = {
    ...idInput,
    ...holdInput,
    patch: {
      type: "object",
      description: "What changes: status (triage · backlog · prioritized · inProgress · inReview · done), priority (urgent · high · medium · low · none), assignee (me, a member's id, or an empty string for nobody), parent (an id, or an empty string for none), title, body.",
      properties: {
        status: { type: "string", optional: true },
        priority: { type: "string", optional: true },
        assignee: { type: "string", optional: true },
        parent: { type: "string", optional: true },
        title: { type: "string", optional: true },
        body: { type: "string", optional: true },
      },
    },
  } as const
  const searchInput = { words: { type: "string", description: "What to search for: a few words from the title or the body." } } as const
  const commentInput = { ...idInput, text: { type: "string", description: "The comment, in markdown." }, ...holdInput } as const
  const createInput = {
    title: "string",
    body: { type: "string", optional: true, description: "Markdown." },
    parent: { type: "string", optional: true, description: "The parent ticket's id, for a sub-issue." },
    priority: { type: "string", optional: true, enum: ["urgent", "high", "medium", "low", "none"] },
    ...holdInput,
  } as const
  const splitInput = { ...idInput, children: { type: "array", items: { type: "object", properties: { title: "string", body: { type: "string", optional: true } } }, description: "One sub-issue per pull request, each with its own title and body." }, ...holdInput } as const

  type Act = (standing: Store) => Promise<unknown>
  const acting = async (tend: Tend<BacklogDraw, WorkerCard>, ctx: ActionProps, act: Act) => {
    const standing = await storeOf(tend as BacklogTend, ctx)
    const result = await act(standing)
    await tend.draw(drawOf(standing))
    return result
  }
  /** An agent's verb over the store, the Io and who called. */
  const verb = <I>(run: (world: verbs.World, caller: verbs.Caller, input: I) => Promise<unknown>) =>
    (tend: Tend<BacklogDraw, WorkerCard>, input: I, ctx: ActionProps) => acting(tend, ctx, (standing) => run(worldOf(standing), callerOf(ctx.caller), input))

  /** An ask or an answer redraws the moment it lands, so the row never waits for the loop. */
  const redrawn = (section: ActionSection<BacklogDraw, WorkerCard>): ActionSection<BacklogDraw, WorkerCard> => ({
    ...section,
    run: async (tend, input, ctx) => {
      const result = await section.run(tend, input, ctx)
      await acting(tend, ctx, async () => {})
      return result
    },
  })

  return defineContext<BacklogDraw, WorkerCard>({
    id: contextId,
    title: "Backlog",
    icon: "list",
    inbox: (draw) => draw.inbox as InboxItem[],
    machine: profile.execution.machine(),
    loop: {
      every: "30s",
      run: async (tend, ctx) => {
        const standing = await storeOf(tend as BacklogTend, ctx)
        await refreshFacets(tend as BacklogTend)
        await standing.tick()
        await tend.draw(drawOf(standing))
      },
    },
    sessionLifecycle: {
      remove: (tend, event, ctx) => delegation.remove(tend as BacklogTend, event, ctx),
      restore: (tend, session) => delegation.restore(tend as BacklogTend, session),
    },
    actions: {
      spec: {
        description: "Spec this ticket: a spec worker starts on the next tick, or the words reach the one already on it. A specced ticket is specced afresh.",
        input: wordsInput, access: "user",
        run: (tend, input: InferActionInput<typeof wordsInput>, ctx) => acting(tend, ctx, (standing) => standing.actions.spec(input.id, input.instruction ?? null)),
      },
      start: {
        description: "Start this ticket: Workers is asked for a builder on the next tick. A ticket in Next or Later moves to In progress first.",
        input: wordsInput, access: "user",
        run: (tend, input: InferActionInput<typeof wordsInput>, ctx) => acting(tend, ctx, (standing) => standing.actions.start(input.id, input.instruction ?? null)),
      },
      open: {
        description: "Open the pull request the builder holds: it is told to open it, and files done.",
        input: idInput, access: "user",
        run: (tend, input: InferActionInput<typeof idInput>, ctx) => acting(tend, ctx, (standing) => standing.actions.open(input.id)),
      },
      post: {
        description: "Post what waits on this ticket — a held spec, a held comment, ticket or update — to the source.",
        input: idInput, access: "user",
        run: (tend, input: InferActionInput<typeof idInput>, ctx) => acting(tend, ctx, (standing) => standing.actions.post(input.id)),
      },
      keep: {
        description: "Keep the spec as it stands: the ticket is specced at today's text, no worker starts.",
        input: idInput, access: "user",
        run: (tend, input: InferActionInput<typeof idInput>, ctx) => acting(tend, ctx, (standing) => standing.actions.keep(input.id)),
      },
      discard: {
        description: "Discard what waits on this ticket.",
        input: idInput, access: "user",
        run: (tend, input: InferActionInput<typeof idInput>, ctx) => acting(tend, ctx, (standing) => standing.actions.discard(input.id)),
      },
      stop: {
        description: "Stop the spec worker on this ticket. A builder is Workers' and stays.",
        input: idInput, access: "user",
        run: (tend, input: InferActionInput<typeof idInput>, ctx) => acting(tend, ctx, (standing) => standing.actions.stop(input.id)),
      },
      notNow: {
        description: "Not now: the ticket leaves the page until Unmute; the source keeps it.",
        input: idInput, access: "user",
        run: (tend, input: InferActionInput<typeof idInput>, ctx) => acting(tend, ctx, (standing) => standing.actions.notNow(input.id)),
      },
      unmute: {
        description: "Back onto the page.",
        input: idInput, access: "user",
        run: (tend, input: InferActionInput<typeof idInput>, ctx) => acting(tend, ctx, (standing) => standing.actions.unmute(input.id)),
      },
      setSwitch: {
        description: "Whether a lane starts on its own: off, or on — its worker decides whether the work lands or holds for your eyes, saying why.",
        input: modeInput, access: "user",
        run: (tend, input: InferActionInput<typeof modeInput>, ctx) => acting(tend, ctx, (standing) => standing.actions.setSwitch(input.name as SwitchName, input.mode as Mode)),
      },
      filters: {
        description: "Select what the page lists: clauses OR-ed, each an AND of assignee · cycle · status · project. The selection drives the source's read.",
        input: filtersInput, access: "user",
        run: (tend, input: InferActionInput<typeof filtersInput>, ctx) => acting(tend, ctx, async (standing) => { filters.select(filterChosen(input.clauses as FilterClause[])); standing.quicken(); await standing.tick() }),
      },
      saveFilters: {
        description: "Save the selection as the default.",
        input: {}, access: "user",
        run: (tend, _input, ctx) => acting(tend, ctx, async () => { filters.save() }),
      },
      resetFilters: {
        description: "Back to the saved default.",
        input: {}, access: "user",
        run: (tend, _input, ctx) => acting(tend, ctx, async (standing) => { filters.reset(); standing.quicken(); await standing.tick() }),
      },
      refresh: {
        description: "Read the source again now.",
        input: {}, title: "Refresh backlog", access: "user",
        run: (tend, _input, ctx) => acting(tend, ctx, async (standing) => { standing.quicken(); await refreshFacets(tend as BacklogTend); await standing.tick() }),
      },
      update: {
        description: "Change a ticket on the source: status, priority, assignee, parent, title, body — one write for a drag between plates, the priority menu, and a merged pull request's `{status: \"done\"}`. With `hold`, a spec or build session's update waits for a person as a proposal.",
        input: patchInput, access: "all",
        run: verb<InferActionInput<typeof patchInput>>((world, caller, input) => verbs.update(world, caller, input.id, input.patch, input.hold)),
      },
      read: {
        description: "Read a ticket: title, body, comments, status, priority, project, parent, children, blockers, assignee — and what Tend remembers: specced, a waiting proposal, the last word on landing, the sessions on it.",
        input: idInput, access: "all",
        run: verb<InferActionInput<typeof idInput>>((world, _caller, input) => verbs.read(world, input.id)),
      },
      search: {
        description: "Search the source over every state, for duplicates before a spec — a duplicate is usually Done.",
        input: searchInput, access: "all",
        run: verb<InferActionInput<typeof searchInput>>((world, _caller, input) => verbs.search(world, input.words)),
      },
      comment: {
        description: "Comment on a ticket. With `hold`, it waits for a person as a proposal.",
        input: commentInput, access: "all",
        run: verb<InferActionInput<typeof commentInput>>((world, caller, input) => verbs.comment(world, caller, input.id, input.text, input.hold)),
      },
      create: {
        description: "Create a ticket, assigned to the Backlog's owner; a status is a follow-up update. With `hold`, it waits for a person as a proposal.",
        input: createInput, access: "all",
        run: verb<InferActionInput<typeof createInput>>((world, caller, input) => verbs.create(world, caller, input, input.hold)),
      },
      split: {
        description: "Split a ticket into sub-issues, one per pull request, each under it. With `hold`, it waits for a person as a proposal.",
        input: splitInput, access: "all",
        run: verb<InferActionInput<typeof splitInput>>((world, caller, input) => verbs.split(world, caller, input.id, input.children, input.hold)),
      },
      report: {
        description: "File the outcome of your work on the ticket: spec, done, ready, nothing, failed or unclear. The context acts on it on its next tick.",
        input: reportInput, access: "all",
        run: async (_tend, input: ReportInput, ctx: ActionProps) => {
          const caller = callerOf(ctx.caller)
          if (caller.kind !== "agent") throw new Error("Only a worker files a report.")
          file(caller.sessionId, reportOf(input))
          return { accepted: true }
        },
      },
      ask: redrawn(askVerbs.ask),
      answer: redrawn(askVerbs.answer),
    },
  })
}
