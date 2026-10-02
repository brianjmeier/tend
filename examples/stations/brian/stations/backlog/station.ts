// station.ts — the one that declares the station to Tend: Brian's presses (each `access: "user"` and `delegable` — an agent reaches one only through a grant a station Brian configured mints), the agents' verbs (every one `access: "all"` — a builder is a Workers session, and the daemon reaches an agent of another station only at `all` — but `writeSpec`, a spec conversation's own), `report`, and `ask`/`answer` from lib/asks, over one store built once from the Io (`io.ts`) and drawn by `draw.ts`; the spec conversations (`conversation.ts`) read the repository through one shared checkout (lib/shared-checkout).
//
//   sources/contract ← memory ← rules ← briefs ← lanes ← view ← store ← actions ← station
//   builders · filters · report · asks · io · draw · action-inputs · filed · withdraw · unblock beside (each imports only to its left)

import { dirname, join } from "node:path"

import { defineStation, type ActionProps, type ActionSection, type StationRequest, type StationProps, type InferActionInput, type Tend } from "tend"

import { actionPointsInput, commentInput, createInput, filtersInput, idInput, modeInput, noteQuestionsInput, patchInput, proposalInput, searchInput, splitInput, wordsInput, writeSpecInput } from "./action-inputs"
import * as verbs from "./actions"
import { ticketAdapter } from "./asks"
import { buildersOf } from "./builders"
import { conversationBrief, conversationGrants, conversationOn, conversationRefs, conversationsOf, displayNameOf, isSpecConversation, withConversations, type ConversationTicket, type Seed } from "./conversation"
import { backlogDrawOf } from "./draw"
import { filedRecord } from "./filed"
import { filterChosen, filtersFile, type Filters } from "./filters"
import { backlogIo, openAsksOf, type Activation, type BacklogTend } from "./io"
import { answerIn, askActions } from "./lib/asks-actions"
import { asksPath, asksRecord, type AsksRecord } from "./lib/asks-record"
import { callerOf } from "./lib/caller"
import { isRecord, isString } from "./lib/decode"
import { messageOf, quietly } from "./lib/errors"
import { activationOf } from "./lib/lane-session"
import { saidOf } from "./lib/lanes/lane"
import { mailboxOf } from "./lib/lanes/mailbox"
import { DELEGATE } from "./lib/delegate-requests"
import { answerCarried, carriedEachPass, legacyQueue, legacyRequestsRoot } from "./lib/legacy-requests"
import { createManagedCommandRunner } from "./lib/managed-command"
import { isManagedRepository } from "./lib/managed-repositories"
import { decodeFileAndSpec, FILE_AND_SPEC, FILE_TICKET, ITEMS_FILE, publishItems, publishSpecs, REBLOCK, RESOLVE_NAME, SPECS_FILE, UNBLOCK, WITHDRAW_TICKET, type FiledAndSpeccing } from "./lib/published-items"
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
import { fileTicket, itemsOf, resolveName, specsOf } from "./published"
import { reportInput, reportOf, type ReportInput } from "./report"
import type { Settings } from "./settings"
import type { Facets, Ticket, TicketSource } from "./sources/contract"
import { linearSource } from "./sources/linear"
import { makeStore, type Store } from "./store"
import { actionPointsOf, decodePrepareRefinement, NO_REFINEMENT, PREPARE_REFINEMENT, PROPOSE_ACTION_POINTS, publishRefinement, REFINEMENT_FILE, type Refinement } from "./lib/refinement-items"
import { followedUp, followUpBrief, followUpDue, isPresenter, isRefinementAgent, prepClauses, preparedWith, presenterBrief, presenterRefs, projectAgentRefs, projectBrief, projectOfAgent, readFor, refinementGrants, refinementOf, withAgent, withPresenter, withQuestions, type Prep, type PrepProject } from "./refinement"
import { refinementRecord } from "./refinement-record"
import { answerBlocking } from "./unblock"
import { answerWithdraw } from "./withdraw"
import type { ActionEffect } from "tend"
import { titled } from "./lib/action-titles"

/** What acts outside Tend or deletes something (DAY-05 answer 3), by this station's own word. */
const BACKLOG_EFFECTS: Readonly<Record<string, ActionEffect>> = {
  post: "outside",
  update: "outside",
  comment: "outside",
  create: "outside",
  split: "outside",
  discard: "deletes",
}

/** Every agent-callable action's title (DAY-05 answer 5), applied by lib/action-titles. */
const BACKLOG_TITLES: Readonly<Record<string, string>> = {
  spec: "Spec a ticket",
  start: "Start a builder on a ticket",
  open: "Tell the builder to open its PR",
  post: "Post what waits on a ticket",
  newTicket: "New ticket…",
  specWithMe: "Spec with me",
  keep: "Spec stands",
  discard: "Discard what waits on a ticket",
  stop: "Stop the spec worker",
  notNow: "Not now",
  unmute: "Unmute a ticket",
  setSwitch: "Set a lane switch",
  filters: "Filter the tickets",
  saveFilters: "Save the filters",
  resetFilters: "Reset the filters",
  update: "Update a ticket",
  read: "Read a ticket",
  search: "Search tickets",
  comment: "Comment on a ticket",
  create: "Create a ticket",
  split: "Split a ticket",
  report: "Report on a ticket",
  ask: "Ask a question",
  answer: "Answer an ask",
}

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
  /** The instant, in epoch milliseconds; the station root binds the wall clock. */
  now: () => number
  /** Where the state roots are read from; the station root binds `process.env`. */
  environment: Readonly<Record<string, string | undefined>>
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
const askerOf = (request: Pick<StationRequest, "from">): string => (request.from.kind === "station" ? request.from.stationId : NO_ASKER)

export const createBacklogStation = (profile: WorkflowProfile, settings: Settings, seams: BacklogSeams) => {
  const stationId = profile.state.stationId("backlog")
  const workersId = profile.state.stationId("workers")
  const dayId = profile.state.stationId("day")
  const { delegation } = createProfileWorkers(profile, { namespace: "backlog", environment: seams.environment, now: seams.now, ...seams.workers })
  const { now, environment } = seams
  const stamp = () => new Date(now()).toISOString()
  const asks = seams.asks ?? asksRecord({ path: asksPath(environment), now: stamp })
  const filters = seams.filters ?? filtersFile(join(dirname(settings.statePath), FILTERS_FILE))
  const workersRoster = createWorkerRoster({ root: defaultRosterRoot(environment, profile.state.namespace("workers")), catalog: profile.repositories.catalog })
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
  const ticketsOf = (tend: BacklogTend): TicketSource => (seams.tickets === undefined ? linearSource({ runner: createManagedCommandRunner(tend), team: settings.team, now }) : seams.tickets(tend))

  // One store, one Io: every write to a ticket goes through the store's, which stamps it — the verbs and the asks' adapter never hold an Io of their own.
  /* The refinement prep (DAY-03): read at each pass's start, so the read lists its projects beside the saved filter. */
  const prepFile = refinementRecord(join(dirname(settings.statePath), "backlog.refinement-prep.json"))
  let prep: Prep | null = null
  let published: Refinement = NO_REFINEMENT
  const savePrep = async (next: Prep): Promise<Prep> => {
    await prepFile.save(next)
    prep = next
    return next
  }
  const store: Store = makeStore(backlogIo({ settings, catalog: profile.repositories.catalog, now, environment, stationId, current, tickets: ticketsOf, filters, asks, builders, delegation, reports, alsoListed: () => prepClauses(prep) }))
  let loaded: Promise<void> | null = null
  const storeOf = async (tend: BacklogTend, ctx: StationProps): Promise<Store> => {
    set({ tend, ctx })
    loaded ??= store.load()
    await loaded
    return store
  }
  /** A session of the prep, by the refs the daemon says it wears: one of its agents only ever proposes. */
  const refinementAgentOf = (sessions: StationProps["sessions"], caller: ActionProps["caller"]) => {
    const sessionId = sessionIdOf(caller)
    return sessions.find((session) => session.id === sessionId && isRefinementAgent(session))
  }
  const worldOf = (standing: Store, sessions: StationProps["sessions"] = []): verbs.World =>
    ({ store: standing, io: standing.io, proposesOnly: (caller) => caller.kind === "agent" && sessions.some((session) => session.id === caller.sessionId && isRefinementAgent(session)) })

  /* The old queue's carry-over: the builders read on the same pass stand on their rows. */
  const carryOld = carriedEachPass(stationId, () => legacyQueue(workersId, legacyRequestsRoot(environment)), [DELEGATE])

  let facets: Facets | null = null
  const refreshFacets = async () => { facets = (await quietly(store.io.tickets.facets())) ?? facets }

  const projects = () => facets?.projects ?? []
  const members = () => facets?.members ?? []
  const listedTicketsOf = (standing: Store) => standing.listed().map((subject) => subject.ticket)
  const itemsFile = join(dirname(settings.statePath), ITEMS_FILE)
  const specsFile = join(dirname(settings.statePath), SPECS_FILE)
  /** What Backlog holds as another station reads it, each ticket with the conversation standing on it as of this pass. */
  const itemsHeld = (standing: Store, ctx: StationProps) =>
    itemsOf(withConversations(standing.listed(), conversationsOf(ctx.sessions)), projects(), standing.io.tickets.name, standing.read().refreshedAt, settings.workspaceRepo, restingOf(ctx.sessions))
  /** What Backlog holds, published for another station to name things by — once the source has been read, stamped with when. */
  const publish = async (standing: Store, ctx: StationProps) => {
    if (standing.read().refreshedAt === 0) return
    await publishItems(itemsFile, itemsHeld(standing, ctx))
    await publishSpecs(specsFile, specsOf(standing.listed()))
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
  const fileFor = async (standing: Store, title: string, repository: string, request: Pick<StationRequest, "from">) => {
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
        refs: conversationRefs(seed.ticket, stationId, String(now())),
        conversation: { prompt: conversationBrief(seed, { repository, checkout }), ...(checkout === null ? {} : { cwd: checkout }) },
      })
    }
    const provided = await findOrCreateSession(tend.sessions, standing?.id ?? null, spawn)
    return { sessionId: provided.id }
  }
  const ticketNamed = async (standing: Store, id: string): Promise<ConversationTicket> => conversationTicketOf(standing.subjectOf(id)?.ticket ?? (await standing.io.tickets.read(id)))

  /** A ticket another station asked Backlog to file and spec with Brian: filed as `file-ticket` files, then the conversation opened on it with the notes; the answer names both. */
  const fileAndSpec = async (standing: Store, tend: BacklogTend, ctx: StationProps, request: Pick<StationRequest, "from" | "input">): Promise<Answer<FiledAndSpeccing>> => {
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
        if (!stands && "result" in answer) console.error(`[${stationId}] ${request.id} was answered while its ticket was filed and specced; both stand: ${JSON.stringify(answer.result)}`)
      }
    }
  }

  const settleEachPending = async (standing: Store, pass: RequestPass, requests: readonly StationRequest[], answerOf: (request: StationRequest) => Promise<Answer<unknown>>) => {
    for (const request of requests) {
      if (await isStillPending(pass.tend.requests, request.id)) {
        let answer: Answer<unknown>
        try {
          answer = await answerOf(request)
        } catch (error) {
          answer = { refusal: messageOf(error) }
        }
        if ("result" in answer) standing.quicken()
        await settle(pass, request.id, answer)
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
    await settleEachPending(standing, pass, waiting(pass, WITHDRAW_TICKET, carried), (request) => answerWithdraw(request, { asker: dayId, filed, remove: (key) => standing.io.tickets.remove(key), closeConversation }))
  }

  /** Day's unblock, on Brian's word there, and its undo, reblock — unblocks first, so a reblock asked in the same pass lands after (unblock.ts). */
  const settleBlocking = async (standing: Store, pass: RequestPass, carried: ReadonlySet<string>) => {
    const tickets = standing.io.tickets
    await settleEachPending(standing, pass, [...waiting(pass, UNBLOCK, carried), ...waiting(pass, REBLOCK, carried)], (request) => answerBlocking(request, { asker: dayId, unblock: tickets.unblock, block: tickets.block }))
  }

  /* ——— the refinement prep (DAY-03) ——— */

  /** An agent of the prep: the one remembered when it stands or comes back from the archive, else a new one with its brief, reading the shared checkout. */
  const agentFor = async (tend: BacklogTend, remembered: string | null, displayName: string, refs: ReturnType<typeof presenterRefs>, briefOf: (checkout: string | null) => string, meeting: string) => {
    const spawn = async () => {
      const checkout = await checkouts.ready(settings.workspaceRepo)
      return tend.sessions.spawn({ displayName, subtitle: meeting, refs, conversation: { prompt: briefOf(checkout), ...(checkout === null ? {} : { cwd: checkout }) } })
    }
    return (await findOrCreateSession(tend.sessions, remembered, spawn)).id
  }
  const projectAgentFor = (tend: BacklogTend, standing: Prep, project: PrepProject) =>
    agentFor(tend, project.agent, `Refinement · ${project.name}`, projectAgentRefs(project.name), (checkout) => projectBrief(standing, project, { repository: settings.workspaceRepo, checkout }, stationId), standing.meeting.title)
  const presenterFor = (tend: BacklogTend, standing: Prep) =>
    agentFor(tend, standing.presenter, "Refinement · Presenter", presenterRefs(), () => presenterBrief(standing, stationId), standing.meeting.title)

  /** Brian's start, asked by Day: the projects he chose join the prep for that meeting, each with its agent, and the presenting agent with them. */
  const prepare = async (tend: BacklogTend, request: Pick<StationRequest, "from" | "input">): Promise<Answer<unknown>> => {
    if (askerOf(request) !== dayId) return { refusal: `Only ${dayId} asks Backlog to prepare a refinement, on Brian's press there.` }
    const asked = decodePrepareRefinement(request.input)
    if (asked === null) return { refusal: "A prepare-refinement request carries the meeting { title, start, end } and at least one project." }
    let standing = await savePrep(preparedWith(prep, asked, now()))
    for (const project of standing.projects) standing = await savePrep(withAgent(standing, project.name, await projectAgentFor(tend, standing, project)))
    standing = await savePrep(withPresenter(standing, await presenterFor(tend, standing)))
    return { result: { projects: standing.projects.map((project) => project.name) } }
  }
  const settlePrepares = async (standing: Store, pass: RequestPass, carried: ReadonlySet<string>) => {
    const asked = waiting(pass, PREPARE_REFINEMENT, carried)
    for (const request of asked) {
      if (await isStillPending(pass.tend.requests, request.id)) {
        let answer: Answer<unknown>
        try {
          answer = await prepare(pass.tend as BacklogTend, request)
        } catch (error) {
          answer = { refusal: messageOf(error) }
        }
        await settle(pass, request.id, answer)
      }
    }
    if (asked.length === 0) return
    standing.quicken()
    await standing.tick()
  }

  /** Half an hour after the meeting ends, the presenting agent is told once to read it in Fireflies and turn it into proposals. */
  const followUp = async (tend: BacklogTend) => {
    const due = followUpDue(prep, now())
    if (due === null) return
    await tend.sessions.send({ id: due.presenter, body: followUpBrief(due.prep.meeting, stationId), requestId: `refinement-follow-up-${due.prep.meeting.start}`, delivery: "queue" })
    await savePrep(followedUp(due.prep))
  }

  /** What Day asked of the presenting agent's action points and has answered: forgotten, the points are Day's now. */
  const forgetActionPoints = async (pass: RequestPass) => {
    const answered = pass.ctx.asked.filter((request) => request.kind === PROPOSE_ACTION_POINTS && request.outcome.state !== "pending")
    for (const request of answered) await pass.tend.requests.forget({ id: request.id })
  }

  const publishPrep = async (standing: Store, ctx: StationProps) => {
    const alive = new Set(ctx.sessions.filter((session) => session.alive).map((session) => session.id))
    published = refinementOf(prep, standing.read().subjects, alive, now(), members())
    await publishRefinement(join(dirname(settings.statePath), REFINEMENT_FILE), published)
  }

  /** A spec conversation that wrote a new ticket wears it from now on: nested under its row, found again by Spec with me. */
  const wearTicket = async (tend: BacklogTend, sessionId: string, ticket: ConversationTicket) =>
    quietly(tend.sessions.rename(sessionId, { displayName: displayNameOf(ticket), subtitle: ticket.title, refs: conversationRefs(ticket, stationId, String(now())) }))

  const drawOf = (standing: Store): BacklogDraw => backlogDrawOf(standing, { filters, refsOf: builders.refsOf, facets, asks: openAsksOf(asks), now, refinement: published })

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
  const press = <I>(run: (standing: Store, input: I, ctx: ActionProps) => Promise<unknown>) =>
    (tend: Tend<BacklogDraw, WorkerCard>, input: I, ctx: ActionProps) => acting(tend, ctx, (standing) => run(standing, input, ctx))
  /** An agent's verb over the store, the Io and who called. */
  const verb = <I>(run: (world: verbs.World, caller: verbs.Caller, input: I) => Promise<unknown>) =>
    (tend: Tend<BacklogDraw, WorkerCard>, input: I, ctx: ActionProps) => acting(tend, ctx, (standing) => run(worldOf(standing, ctx.sessions), callerOf(ctx.caller), input))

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
        prep = await prepFile.read()
        const standing = await storeOf(tend as BacklogTend, ctx)
        await refreshFacets()
        await standing.tick()
        await publish(standing, ctx)
        /* What another station asked on the old on-disk queue and the old
           queue already answered is answered through the verb as the file
           says, never filed again (SDK-08 carry-over). */
        const pass: RequestPass = { tend, ctx }
        const carried = (await quietly(answerCarried(pass, legacyQueue(stationId, legacyRequestsRoot(environment)), [RESOLVE_NAME, FILE_TICKET]))) ?? new Set<string>()
        await settleResolves(standing, pass, carried)
        await settleFiles(standing, pass, carried)
        await settleFileAndSpecs(standing, pass, ctx, carried)
        await settleReportApplies(standing, pass, ctx, carried)
        await settleWithdraws(standing, pass, ctx, carried)
        await settleBlocking(standing, pass, carried)
        await settlePrepares(standing, pass, carried)
        await quietly(followUp(tend as BacklogTend))
        await quietly(forgetActionPoints(pass))
        await publishPrep(standing, ctx)
        /* Backlog reads no other request: one of any other kind is refused, saying so. */
        await quietly(refuseUnread({ tend, ctx: { ...ctx, requests: ctx.requests.filter((request) => !carried.has(request.id)) } }, [RESOLVE_NAME, FILE_TICKET, FILE_AND_SPEC, APPLY_REPORT, WITHDRAW_TICKET, UNBLOCK, REBLOCK, PREPARE_REFINEMENT], "Backlog"))
        await quietly(checkouts.warm(settings.workspaceRepo))
        await tend.draw(drawOf(standing))
      },
    },
    /* A spec conversation reaches what conversation.ts grants it; every other session is a lane worker's, and the delegation says what it reaches. */
    sessionCapabilities: { forSession: (session, ctx) => {
      if (isRefinementAgent(session)) return refinementGrants(session.id, stationId, isPresenter(session))
      return isSpecConversation(session) ? conversationGrants(session.id, stationId) : delegation.capabilitiesFor(session, ctx)
    } },
    sessionLifecycle: {
      remove: (tend, event, ctx) => delegation.remove(tend as BacklogTend, event, ctx),
      restore: (tend, session) => delegation.restore(tend as BacklogTend, session),
    },
    actions: titled(BACKLOG_TITLES, BACKLOG_EFFECTS, {
      spec: {
        description: "Spec this ticket: a spec worker starts on the next tick, or the words reach the one already on it. A specced ticket is specced afresh.",
        input: wordsInput, access: "user", delegable: true,
        run: press<InferActionInput<typeof wordsInput>>((standing, input, ctx) => standing.actions.spec(input.id, saidOf(input.instruction ?? null, ctx.caller.kind))),
      },
      start: {
        description: "Start this ticket: Workers is asked for a builder on the next tick. A ticket in Next or Later moves to In progress first.",
        input: wordsInput, access: "user", delegable: true,
        run: press<InferActionInput<typeof wordsInput>>((standing, input, ctx) => standing.actions.start(input.id, saidOf(input.instruction ?? null, ctx.caller.kind))),
      },
      open: {
        description: "Open the pull request the builder holds: it is told to open it, and files done.",
        input: idInput, access: "user", delegable: true,
        run: press<InferActionInput<typeof idInput>>((standing, input) => standing.actions.open(input.id)),
      },
      post: {
        description: "Post one proposal waiting on this ticket — a held spec, a held comment, tickets or update — to the source: the one named by `proposal`, else the first waiting.",
        input: proposalInput, access: "user", delegable: true,
        run: press<InferActionInput<typeof proposalInput>>((standing, input) => standing.actions.post(input.id, input.proposal ?? null)),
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
        description: "Discard one proposal waiting on this ticket: the one named by `proposal`, else the first waiting.",
        input: proposalInput, access: "user", delegable: true,
        run: press<InferActionInput<typeof proposalInput>>((standing, input) => standing.actions.discard(input.id, input.proposal ?? null)),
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
        input: writeSpecInput, access: "station",
        run: async (tend, input: InferActionInput<typeof writeSpecInput>, ctx: ActionProps) => {
          if (refinementAgentOf(ctx.sessions, ctx.caller) !== undefined) {
            if (input.id === undefined) throw new Error("A refinement agent specs a ticket that is filed: give its id. A new ticket is a split of the one it comes from.")
            const id = input.id
            return acting(tend, ctx, (standing) => verbs.writeSpec(worldOf(standing, ctx.sessions), { id, spec: input.spec }))
          }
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
      readPrep: {
        description: "An agent of the refinement prep's read: its project — every project, for the presenting agent — with each ticket's spec state, blockers, open questions and the proposal waiting on it, and the meeting.",
        input: {}, access: "station",
        run: async (_tend, _input, ctx: ActionProps) => {
          const agent = refinementAgentOf(ctx.sessions, ctx.caller)
          if (agent === undefined) throw new Error("Only an agent of the refinement prep reads it this way.")
          return readFor(published, projectOfAgent(prep, agent.id), members())
        },
      },
      noteQuestions: {
        description: "An agent of the refinement prep notes the questions still open on a ticket, so the person sees them before the meeting; an empty list once they are answered.",
        input: noteQuestionsInput, access: "station",
        run: async (tend, input: InferActionInput<typeof noteQuestionsInput>, ctx: ActionProps) => {
          if (refinementAgentOf(ctx.sessions, ctx.caller) === undefined) throw new Error("Only an agent of the refinement prep notes open questions.")
          if (prep === null) throw new Error("No refinement prep stands.")
          const noted = await savePrep(withQuestions(prep, input.id, input.questions))
          return acting(tend, ctx, async () => ({ noted: (noted.questions[input.id] ?? []).length }))
        },
      },
      proposeActionPoints: {
        description: "The presenting agent's proposal of the person's own action points from the meeting: each becomes a row Day proposes for them to take or drop.",
        input: actionPointsInput, access: "station",
        run: async (tend, input: InferActionInput<typeof actionPointsInput>, ctx: ActionProps) => {
          const agent = refinementAgentOf(ctx.sessions, ctx.caller)
          if (agent === undefined || !isPresenter(agent)) throw new Error("Only the presenting agent of the refinement prep proposes action points.")
          if (prep === null) throw new Error("No refinement prep stands.")
          await tend.requests.open({ to: dayId, kind: PROPOSE_ACTION_POINTS, input: actionPointsOf(prep.meeting, input.points) })
          return { asked: "Day", words: "Day proposes each point to the person; they take or drop it there." }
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
    }),
  })
}
