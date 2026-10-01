// station.ts — the one that declares the station to Tend: Brian's presses (each `access: "user"` and `delegable` — an agent reaches one only through a grant a station Brian configured mints), the agents' verbs (every one `access: "all"` — a builder is a Workers session, and the daemon reaches an agent of another station only at `all` — but `writeSpec`, a spec conversation's own), `report`, and `ask`/`answer` from lib/asks, over one store built once from the Io (`io.ts`) and drawn by `draw.ts`; the spec conversations (`conversation.ts`) read the repository through one shared checkout (lib/shared-checkout).
//
//   sources/contract ← memory ← rules ← briefs ← lanes ← view ← store ← actions ← station
//   builders · filters · report · asks · io · draw · action-inputs · filed · withdraw · unblock beside (each imports only to its left)

import { dirname, join } from "node:path"

import { defineStation, type ActionProps, type ActionSection, type ContextRequest, type StationProps, type InferActionInput, type Tend } from "tend"

import { commentInput, createInput, filtersInput, idInput, modeInput, patchInput, searchInput, splitInput, wordsInput, writeSpecInput } from "./action-inputs"
import * as verbs from "./actions"
import { ticketAdapter } from "./asks"
import { buildersOf } from "./builders"
import { conversationBrief, conversationGrants, conversationOn, conversationRefs, conversationsOf, displayNameOf, isSpecConversation, withConversations, type ConversationTicket, type Seed } from "./conversation"
import { backlogDrawOf } from "./draw"
import { filedRecord } from "./filed"
import { filterChosen, filtersFile, type Filters } from "./filters"
import { backlogIo, openAsksOf, type Activation, type BacklogTend } from "./io"
import { answerIn, askActions } from "./lib/asks-actions"
import { asksRecord, type AsksRecord } from "./lib/asks-record"
import { callerOf } from "./lib/caller"
import { isRecord, isString } from "./lib/decode"
import { messageOf, quietly } from "./lib/errors"
import { activationOf } from "./lib/lane-session"
import { mailboxOf } from "./lib/lanes/mailbox"
import { DELEGATE } from "./lib/delegate-requests"
import { answerCarried, carriedEachPass, legacyQueue, legacyRequestsRoot } from "./lib/legacy-requests"
import { createManagedCommandRunner } from "./lib/managed-command"
import { isManagedRepository } from "./lib/managed-repositories"
import { decodeFileAndSpec, FILE_AND_SPEC, FILE_TICKET, ITEMS_FILE, publishItems, REBLOCK, RESOLVE_NAME, UNBLOCK, WITHDRAW_TICKET, type FiledAndSpeccing } from "./lib/published-items"
import { findOrCreateSession } from "./lib/find-or-create-session"
import { createSharedCheckouts, type SharedCheckouts } from "./lib/shared-checkout"
import { APPLY_REPORT, applyReport, decodeApplyReport } from "./report-apply"
import { isStillPending, refuseUnread, settleOnce, type Answer, type RequestPass } from "./lib/request-pass"
import { createProfileWorkers, type ProfileWorkersOptions } from "./lib/profile-workers"
import type { WorkerCard } from "./lib/worker-delegation"
import { createWorkerRoster, defaultRosterRoot, type RosterEntry } from "./lib/worker-roster"
import type { WorkflowProfile } from "./lib/workflow-profile"
import type { Mode, Report, SwitchName } from "./memory"
import type { BacklogDrawLike, FilterClause } from "./presentation"
import { fileTicket, itemsOf, resolveName } from "./published"
import { reportInput, reportOf, type ReportInput } from "./report"
import { settingsOf, type Settings } from "./settings"
import type { Facets, Ticket, TicketSource } from "./sources/contract"
import { linearSource } from "./sources/linear"
import { makeStore, type Store } from "./store"
import { answerBlocking } from "./unblock"
import { answerWithdraw } from "./withdraw"

export type { Row } from "./view"
export type BacklogDraw = BacklogDrawLike

/** The seams a test stands in for: the source, Workers' roster, the asks record, the filters file, the spec sessions' workspaces, the spec conversations' shared checkouts. Production takes the profile's. */
export type BacklogSeams = {
  tickets?: (tend: BacklogTend) => TicketSource
  entries?: () => Promise<readonly RosterEntry[]>
  asks?: AsksRecord
  filters?: Filters
  workers?: Pick<ProfileWorkersOptions, "workspacesFor">
  checkouts?: SharedCheckouts
  now?: () => number
}

const FILTERS_FILE = "backlog.filters.json"
const REPORT_APPLIES_FILE = "backlog.report-applies.json"
const FILED_FILE = "backlog.filed.json"
const RESOLVES_PER_TICK = 10

const wordsOf = (input: unknown): string | null => (isRecord(input) && isString(input.words) ? input.words : null)
const titleOf = (input: unknown): string => (isRecord(input) && isString(input.title) ? input.title : "")
const conversationTicketOf = (ticket: Ticket): ConversationTicket => ({ id: ticket.id, title: ticket.title, body: ticket.body, url: ticket.url })
const sessionIdOf = (caller: ActionProps["caller"]): string | null => (caller.kind === "agent" ? caller.sessionId : null)
const NO_ASKER = ""
/** The conversations whose turn is over — resting on Brian's reply, or on his answer to what they ask. */
const RESTING: readonly string[] = ["idle", "waiting"]
const restingOf = (sessions: StationProps["sessions"]): ReadonlySet<string> => new Set(sessions.flatMap((session) => (session.conversation !== undefined && RESTING.includes(session.conversation.status) ? [session.id] : [])))
const askerOf = (request: Pick<ContextRequest, "from">): string => (request.from.kind === "context" ? request.from.contextId : NO_ASKER)

export const createBacklogStation = (profile: WorkflowProfile, settings: Settings = settingsOf(process.env, profile.repositories.catalog), seams: BacklogSeams = {}) => {
  const stationId = profile.state.stationId("backlog")
  const workersId = profile.state.stationId("workers")
  const dayId = profile.state.stationId("day")
  const { delegation } = createProfileWorkers(profile, { namespace: "backlog", ...seams.workers })
  const now = seams.now ?? (() => Date.now())
  const stamp = () => new Date(now()).toISOString()
  const asks = seams.asks ?? asksRecord({ now: stamp })
  const filters = seams.filters ?? filtersFile(join(dirname(settings.statePath), FILTERS_FILE))
  const workersRoster = createWorkerRoster({ root: defaultRosterRoot(process.env, profile.state.namespace("workers")), catalog: profile.repositories.catalog })
  const builders = buildersOf({
    /* The request verbs and props of the pass the store's Io is in. */
    pass: () => current(),
    workers: workersId,
    me: stationId,
    entries: seams.entries ?? (() => workersRoster.entries()),
    repository: settings.workspaceRepo,
    catalog: profile.repositories.catalog,
    now,
  })

  /* The store is built once, but every activation brings a fresh `ctx` (the daemon's sessions as of now): the Io reads the latest, never the one it was built with. */
  const { current, set } = activationOf<Activation>("Backlog")

  /** The reports workers filed, waiting for the tick that settles them; a refused or failed builder's report comes from the request. */
  const reports = mailboxOf<Report>(join(dirname(settings.statePath), "backlog.reports.json"))
  const ticketsOf = (tend: BacklogTend): TicketSource => (seams.tickets === undefined ? linearSource({ runner: createManagedCommandRunner(tend), team: settings.team }) : seams.tickets(tend))

  // One store, one Io: every write to a ticket goes through the store's, which stamps it — the verbs and the asks' adapter never hold an Io of their own.
  const store: Store = makeStore(backlogIo({ settings, catalog: profile.repositories.catalog, now, stationId, current, tickets: ticketsOf, filters, asks, builders, delegation, reports }))
  let loaded: Promise<void> | null = null
  const storeOf = async (tend: BacklogTend, ctx: StationProps): Promise<Store> => {
    set({ tend, ctx })
    loaded ??= store.load()
    await loaded
    return store
  }
  const worldOf = (standing: Store): verbs.World => ({ store: standing, io: standing.io })

  /* The old queue's carry-over: the builders read on the same pass stand on their rows. */
  const carryOld = carriedEachPass(stationId, () => legacyQueue(workersId, legacyRequestsRoot()), [DELEGATE])

  let facets: Facets | null = null
  const refreshFacets = async () => { facets = (await quietly(store.io.tickets.facets())) ?? facets }

  const projects = () => facets?.projects ?? []
  const listedTicketsOf = (standing: Store) => standing.listed().map((subject) => subject.ticket)
  const itemsFile = join(dirname(settings.statePath), ITEMS_FILE)
  /** What Backlog holds as another station reads it, each ticket with the conversation standing on it as of this pass. */
  const itemsHeld = (standing: Store, ctx: StationProps) =>
    itemsOf(withConversations(standing.listed(), conversationsOf(ctx.sessions)), projects(), standing.io.tickets.name, standing.read().refreshedAt, settings.workspaceRepo, restingOf(ctx.sessions))
  /** What Backlog holds, published for another station to name things by — once the source has been read, stamped with when. */
  const publish = async (standing: Store, ctx: StationProps) => {
    if (standing.read().refreshedAt === 0) return
    await publishItems(itemsFile, itemsHeld(standing, ctx))
  }
  /** The requests of `kind` waiting for Backlog on this pass, at most a tick's worth, less the ones the old queue's carry-over answered. */
  const waiting = (pass: RequestPass, kind: string, carried: ReadonlySet<string>) =>
    pass.ctx.requests.filter((request) => request.kind === kind && !carried.has(request.id)).slice(0, RESOLVES_PER_TICK)
  /* A request the person refused by hand, or another pass answered, while Backlog worked on it keeps that answer: this one is dropped and the pass goes on. */
  const settle = (pass: RequestPass, id: string, answer: Answer<unknown>) => settleOnce(pass.tend.requests, id, answer)

  /** Whether some words name one of Backlog's items, asked by another station and answered from Backlog's own source. */
  const settleResolves = async (standing: Store, pass: RequestPass, carried: ReadonlySet<string>) => {
    for (const request of waiting(pass, RESOLVE_NAME, carried)) {
      const words = wordsOf(request.input)
      if (words === null) await settle(pass, request.id, { refusal: "A resolve-name request carries the words to resolve." })
      else await settle(pass, request.id, { result: await resolveName(words, { listed: listedTicketsOf(standing), projects: projects(), source: standing.io.tickets, label: standing.io.tickets.name, repository: settings.workspaceRepo }) })
    }
  }

  /** Which tickets Backlog filed for which station: what a withdraw is checked against. */
  const filed = filedRecord(join(dirname(settings.statePath), FILED_FILE))
  /** A ticket filed on a station's ask, recorded as that station's. */
  const fileFor = async (standing: Store, title: string, repository: string, request: Pick<ContextRequest, "from">) => {
    const ticket = await fileTicket(title, { create: standing.actions.create, label: standing.io.tickets.name, repository })
    const asker = askerOf(request)
    if (asker !== NO_ASKER) await filed.file(ticket.item.key, asker)
    return ticket
  }

  /** A ticket another station asked Backlog to file on Brian's press there, filed with Backlog's own source. */
  const settleFiles = async (standing: Store, pass: RequestPass, carried: ReadonlySet<string>) => {
    for (const request of waiting(pass, FILE_TICKET, carried)) {
      /* Refused by hand since this pass's props were read: nothing is filed. */
      if (!(await isStillPending(pass.tend.requests, request.id))) continue
      let answer: Answer<unknown>
      try {
        answer = { result: await fileFor(standing, titleOf(request.input), settings.workspaceRepo, request) }
      } catch (error) {
        answer = { refusal: messageOf(error) }
      }
      const stands = await settle(pass, request.id, answer)
      /* Refused while the ticket was being filed: the ticket stands in the source, and the log says where. */
      if (!stands && "result" in answer) console.error(`[${stationId}] ${request.id} was answered while its ticket was filed; the ticket stands in ${standing.io.tickets.name}: ${JSON.stringify(answer.result)}`)
    }
  }

  /** A Day report's explicit Apply press, checked against Backlog's current published tickets and source. */
  const settleReportApplies = async (standing: Store, pass: RequestPass, ctx: StationProps, carried: ReadonlySet<string>) => {
    for (const request of waiting(pass, APPLY_REPORT, carried)) {
      if (!(await isStillPending(pass.tend.requests, request.id))) continue
      const input = decodeApplyReport(request.input)
      if (input === null || input.applyId !== request.id) {
        await settle(pass, request.id, { refusal: "An apply-report request needs its stable request id as applyId and a valid report, source and change list." })
        continue
      }
      try {
        const items = itemsHeld(standing, ctx)
        const applied = await applyReport({
          path: join(dirname(settings.statePath), REPORT_APPLIES_FILE),
          readTicket: (id) => standing.io.tickets.read(id),
          comment: (id, text) => standing.io.tickets.comment(id, text),
          update: (id, patch) => standing.actions.update(id, patch),
        }, input, items.items, items.source, items.publishedAt)
        await settle(pass, request.id, { result: applied })
      } catch {
        await settle(pass, request.id, { refusal: "Backlog could not safely apply this report. No further ticket changes were attempted." })
      }
    }
  }

  /* One read-only checkout per repository, Backlog's own (Q8): a conversation reads it; none gets a clone. */
  const checkouts = seams.checkouts ?? createSharedCheckouts({ root: join(dirname(settings.statePath), "checkouts"), runner: () => createManagedCommandRunner(current().tend), repositories: profile.repositories.catalog, now })

  /** The spec conversation on a seed, beside the page: the one already on its ticket when it stands, else a new one reading the shared checkout. */
  const openConversation = async (tend: BacklogTend, ctx: StationProps, seed: Seed, repository: string): Promise<{ sessionId: string }> => {
    const standing = seed.ticket === null ? undefined : conversationOn(ctx.sessions, seed.ticket.id)
    const spawn = async () => {
      const checkout = await checkouts.ready(repository)
      return tend.sessions.spawn({
        displayName: displayNameOf(seed.ticket),
        ...(seed.ticket === null ? {} : { subtitle: seed.ticket.title }),
        refs: conversationRefs(seed.ticket, contextId, String(now())),
        conversation: { prompt: conversationBrief(seed, { repository, checkout }), ...(checkout === null ? {} : { cwd: checkout }) },
      })
    }
    const provided = await findOrCreateSession(tend.sessions, standing?.id ?? null, spawn)
    return { sessionId: provided.id }
  }
  const ticketNamed = async (standing: Store, id: string): Promise<ConversationTicket> => conversationTicketOf(standing.subjectOf(id)?.ticket ?? (await standing.io.tickets.read(id)))

  /** A ticket another station asked Backlog to file and spec with Brian: filed as `file-ticket` files, then the conversation opened on it with the notes; the answer names both. */
  const fileAndSpec = async (standing: Store, tend: BacklogTend, ctx: StationProps, request: Pick<ContextRequest, "from" | "input">): Promise<Answer<FiledAndSpeccing>> => {
    const asked = decodeFileAndSpec(request.input)
    if (asked === null) return { refusal: "A file-and-spec request carries a title, and at most notes and a repository, within 16 KiB." }
    const repository = asked.repository ?? settings.workspaceRepo
    if (!isManagedRepository(repository, profile.repositories.catalog)) return { refusal: `${repository} is not a repository Backlog specs in; it specs in ${Object.keys(profile.repositories.catalog).join(", ")}.` }
    const filing = await fileFor(standing, asked.title, repository, request)
    const ticket = { id: filing.item.id, title: filing.item.title, body: "", url: null }
    try {
      const { sessionId } = await openConversation(tend, ctx, { ticket, notes: asked.notes ?? "" }, repository)
      return { result: { ...filing, sessionId } }
    } catch (error) {
      return { refusal: `Filed ${ticket.id} on ${standing.io.tickets.name}, but the spec conversation did not open: ${messageOf(error)}` }
    }
  }
  const settleFileAndSpecs = async (standing: Store, pass: RequestPass, ctx: StationProps, carried: ReadonlySet<string>) => {
    for (const request of waiting(pass, FILE_AND_SPEC, carried)) {
      if (await isStillPending(pass.tend.requests, request.id)) {
        let answer: Answer<unknown>
        try {
          answer = await fileAndSpec(standing, pass.tend as BacklogTend, ctx, request)
        } catch (error) {
          answer = { refusal: messageOf(error) }
        }
        const stands = await settle(pass, request.id, answer)
        if (!stands && "result" in answer) console.error(`[${contextId}] ${request.id} was answered while its ticket was filed and specced; both stand: ${JSON.stringify(answer.result)}`)
      }
    }
  }

  /** Day's undo of what had Backlog file a ticket: the ticket removed from the source and the spec conversation on it archived, only when Backlog filed it for Day (withdraw.ts). */
  const settleWithdraws = async (standing: Store, pass: RequestPass, ctx: StationProps, carried: ReadonlySet<string>) => {
    const tend = pass.tend as BacklogTend
    const closeConversation = async (key: string) => {
      const standingOn = conversationOn(ctx.sessions, key)
      if (standingOn === undefined) return
      try {
        await tend.sessions.archive(standingOn.id)
      } catch (error) {
        throw new Error(`Deleted ${key} on ${standing.io.tickets.name}, but its spec conversation did not close: ${messageOf(error)}`)
      }
    }
    for (const request of waiting(pass, WITHDRAW_TICKET, carried)) {
      if (await isStillPending(pass.tend.requests, request.id)) {
        let answer: Answer<unknown>
        try {
          answer = await answerWithdraw(request, { asker: dayId, filed, remove: (key) => standing.io.tickets.remove(key), closeConversation })
        } catch (error) {
          answer = { refusal: messageOf(error) }
        }
        if ("result" in answer) standing.quicken()
        await settle(pass, request.id, answer)
      }
    }
  }

  /** Day's unblock, on Brian's word there, and its undo, reblock — unblocks first, so a reblock asked in the same pass lands after (unblock.ts). */
  const settleBlocking = async (standing: Store, pass: RequestPass, carried: ReadonlySet<string>) => {
    for (const request of [...waiting(pass, UNBLOCK, carried), ...waiting(pass, REBLOCK, carried)]) {
      if (await isStillPending(pass.tend.requests, request.id)) {
        let answer: Answer<unknown>
        try {
          answer = await answerBlocking(request, { asker: dayId, unblock: (key, blockedBy) => standing.io.tickets.unblock(key, blockedBy), block: (key, blockedBy) => standing.io.tickets.block(key, blockedBy) })
        } catch (error) {
          answer = { refusal: messageOf(error) }
        }
        if ("result" in answer) standing.quicken()
        await settle(pass, request.id, answer)
      }
    }
  }

  /** A spec conversation that wrote a new ticket wears it from now on: nested under its row, found again by Spec with me. */
  const wearTicket = async (tend: BacklogTend, sessionId: string, ticket: ConversationTicket) =>
    quietly(tend.sessions.rename(sessionId, { displayName: displayNameOf(ticket), subtitle: ticket.title, refs: conversationRefs(ticket, contextId, String(now())) }))

  const drawOf = (standing: Store): BacklogDraw => backlogDrawOf(standing, { filters, refsOf: builders.refsOf, facets, asks: openAsksOf(asks), now })

  const askVerbs = askActions<BacklogDraw, WorkerCard>({
    record: asks,
    // A question for the reporter goes onto the ticket at once, whatever the lane's mode: the answer is read as the next comment after it.
    adapters: { ticket: ticketAdapter((id, text) => store.io.tickets.comment(id, text)) },
    otherwise: async (tend, input) => {
      await tend.sessions.respond({ id: input.sessionId, requestId: input.requestId, answer: answerIn(input) })
      return {}
    },
    now: stamp,
  })

  type Act = (standing: Store) => Promise<unknown>
  const acting = async (tend: Tend<BacklogDraw, WorkerCard>, ctx: ActionProps, act: Act) => {
    const standing = await storeOf(tend as BacklogTend, ctx)
    const result = await act(standing)
    await tend.draw(drawOf(standing))
    return result
  }
  /** Brian's press over the store. */
  const press = <I>(run: (standing: Store, input: I) => Promise<unknown>) =>
    (tend: Tend<BacklogDraw, WorkerCard>, input: I, ctx: ActionProps) => acting(tend, ctx, (standing) => run(standing, input))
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

  return defineStation<BacklogDraw, WorkerCard>({
    id: stationId,
    title: "Backlog",
    icon: "list",
    machine: profile.execution.machine(),
    loop: {
      every: "30s",
      run: async (tend, props) => {
        /* The delegations the old on-disk queue still holds are re-opened
           through the verb, answered ones included (SDK-08 carry-over); the
           rest of the pass reads them among what Backlog asked. */
        const ctx = await carryOld(tend, props)
        const standing = await storeOf(tend as BacklogTend, ctx)
        await refreshFacets()
        await standing.tick()
        await publish(standing, ctx)
        /* What another station asked on the old on-disk queue and the old
           queue already answered is answered through the verb as the file
           says, never filed again (SDK-08 carry-over). */
        const pass: RequestPass = { tend, ctx }
        const carried = (await quietly(answerCarried(pass, legacyQueue(stationId, legacyRequestsRoot()), [RESOLVE_NAME, FILE_TICKET]))) ?? new Set<string>()
        await settleResolves(standing, pass, carried)
        await settleFiles(standing, pass, carried)
        await settleFileAndSpecs(standing, pass, ctx, carried)
        await settleReportApplies(standing, pass, ctx, carried)
        await settleWithdraws(standing, pass, ctx, carried)
        await settleBlocking(standing, pass, carried)
        /* Backlog reads no other request: one of any other kind is refused, saying so. */
        await quietly(refuseUnread({ tend, ctx: { ...ctx, requests: ctx.requests.filter((request) => !carried.has(request.id)) } }, [RESOLVE_NAME, FILE_TICKET, FILE_AND_SPEC, APPLY_REPORT, WITHDRAW_TICKET, UNBLOCK, REBLOCK], "Backlog"))
        await quietly(checkouts.warm(settings.workspaceRepo))
        await tend.draw(drawOf(standing))
      },
    },
    /* A spec conversation reaches what conversation.ts grants it; every other session is a lane worker's, and the delegation says what it reaches. */
    sessionCapabilities: { forSession: (session, ctx) => (isSpecConversation(session) ? conversationGrants(session.id, contextId) : delegation.capabilitiesFor(session, ctx)) },
    sessionLifecycle: {
      remove: (tend, event, ctx) => delegation.remove(tend as BacklogTend, event, ctx),
      restore: (tend, session) => delegation.restore(tend as BacklogTend, session),
    },
    actions: {
      spec: {
        description: "Spec this ticket: a spec worker starts on the next tick, or the words reach the one already on it. A specced ticket is specced afresh.",
        input: wordsInput, access: "user", delegable: true,
        run: press<InferActionInput<typeof wordsInput>>((standing, input) => standing.actions.spec(input.id, input.instruction ?? null)),
      },
      start: {
        description: "Start this ticket: Workers is asked for a builder on the next tick. A ticket in Next or Later moves to In progress first.",
        input: wordsInput, access: "user", delegable: true,
        run: press<InferActionInput<typeof wordsInput>>((standing, input) => standing.actions.start(input.id, input.instruction ?? null)),
      },
      open: {
        description: "Open the pull request the builder holds: it is told to open it, and files done.",
        input: idInput, access: "user", delegable: true,
        run: press<InferActionInput<typeof idInput>>((standing, input) => standing.actions.open(input.id)),
      },
      post: {
        description: "Post what waits on this ticket — a held spec, a held comment, ticket or update — to the source.",
        input: idInput, access: "user", delegable: true,
        run: press<InferActionInput<typeof idInput>>((standing, input) => standing.actions.post(input.id)),
      },
      newTicket: {
        description: "Spec a new ticket with you: a conversation opens beside the page, asks you what it needs, drafts the title and the spec, and files both once you agree.",
        input: {}, access: "user", delegable: true,
        run: (tend, _input, ctx) => acting(tend, ctx, () => openConversation(tend as BacklogTend, ctx, { ticket: null, notes: "" }, settings.workspaceRepo)),
      },
      specWithMe: {
        description: "Spec this ticket with you: a conversation opens beside the page — the one already on it, if there is one — and posts the spec once you agree.",
        input: idInput, access: "user", delegable: true,
        run: (tend, input: InferActionInput<typeof idInput>, ctx) => acting(tend, ctx, async (standing) => openConversation(tend as BacklogTend, ctx, { ticket: await ticketNamed(standing, input.id), notes: "" }, settings.workspaceRepo)),
      },
      keep: {
        description: "Keep the spec as it stands: the ticket is specced at today's text, no worker starts.",
        input: idInput, access: "user", delegable: true,
        run: press<InferActionInput<typeof idInput>>((standing, input) => standing.actions.keep(input.id)),
      },
      discard: {
        description: "Discard what waits on this ticket.",
        input: idInput, access: "user", delegable: true,
        run: press<InferActionInput<typeof idInput>>((standing, input) => standing.actions.discard(input.id)),
      },
      stop: {
        description: "Stop the spec worker on this ticket. A builder is Workers' and stays.",
        input: idInput, access: "user", delegable: true,
        run: press<InferActionInput<typeof idInput>>((standing, input) => standing.actions.stop(input.id)),
      },
      notNow: {
        description: "Not now: the ticket leaves the page until Unmute; the source keeps it.",
        input: idInput, access: "user", delegable: true,
        run: press<InferActionInput<typeof idInput>>((standing, input) => standing.actions.notNow(input.id)),
      },
      unmute: {
        description: "Back onto the page.",
        input: idInput, access: "user", delegable: true,
        run: press<InferActionInput<typeof idInput>>((standing, input) => standing.actions.unmute(input.id)),
      },
      setSwitch: {
        description: "Whether a lane starts on its own: off, or on — its worker decides whether the work lands or holds for your eyes, saying why.",
        input: modeInput, access: "user", delegable: true,
        run: press<InferActionInput<typeof modeInput>>((standing, input) => standing.actions.setSwitch(input.name as SwitchName, input.mode as Mode)),
      },
      filters: {
        description: "Select what the page lists: clauses OR-ed, each an AND of assignee · cycle · status · project. The selection drives the source's read.",
        input: filtersInput, access: "user", delegable: true,
        run: press<InferActionInput<typeof filtersInput>>(async (standing, input) => { filters.select(filterChosen(input.clauses as FilterClause[])); standing.quicken(); await standing.tick() }),
      },
      saveFilters: {
        description: "Save the selection as the default.",
        input: {}, access: "user", delegable: true,
        run: press(async () => { filters.save() }),
      },
      resetFilters: {
        description: "Back to the saved default.",
        input: {}, access: "user", delegable: true,
        run: press(async (standing) => { filters.reset(); standing.quicken(); await standing.tick() }),
      },
      refresh: {
        description: "Read the source again now.",
        input: {}, title: "Refresh backlog", access: "user", delegable: true,
        run: press(async (standing) => { standing.quicken(); await refreshFacets(); await standing.tick() }),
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
      writeSpec: {
        description: "A spec conversation's one write, once the person agreed: with `id`, the spec is posted on that ticket as a comment and it is specced; with `title` (and `body`, `priority`), the ticket is filed first. Answers the ticket's id.",
        input: writeSpecInput, access: "context",
        run: async (tend, input: InferActionInput<typeof writeSpecInput>, ctx: ActionProps) => {
          const sessionId = sessionIdOf(ctx.caller)
          const conversation = ctx.sessions.find((session) => session.id === sessionId)
          if (conversation === undefined || !isSpecConversation(conversation)) throw new Error("Only a spec conversation writes a spec this way; a spec worker files its report.")
          return acting(tend, ctx, async (standing) => {
            const written = await verbs.writeSpec(worldOf(standing), input)
            await wearTicket(tend as BacklogTend, conversation.id, await ticketNamed(standing, written.id))
            return written
          })
        },
      },
      report: {
        description: "File the outcome of your work on the ticket: spec, done, ready, nothing, failed or unclear. The station acts on it on its next tick.",
        input: reportInput, access: "all",
        run: async (_tend, input: ReportInput, ctx: ActionProps) => {
          const caller = callerOf(ctx.caller)
          if (caller.kind !== "agent") throw new Error("Only a worker files a report.")
          await reports.file(caller.sessionId, reportOf(input))
          return { accepted: true }
        },
      },
      ask: redrawn(askVerbs.ask),
      answer: redrawn(askVerbs.answer),
    },
  })
}
