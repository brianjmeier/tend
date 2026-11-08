
import { readFile } from "node:fs/promises"
import { dirname, join } from "node:path"

import { isRefOutOfReach, isRunningNeedsSteer, isSessionNotFound, isTurnNotRunning, type ActionProps, type SessionPeer, type SessionPeerRef, type ActionSection, type StationRequest, type StationProps, type InferActionInput, type Tend } from "tend"

import { backfillFollowupsInput, buildOnceSpeccedInput, collaborateInput, commentInput, createInput, filtersInput, idInput, inspectInput, modeInput, noteInput, patchInput, projectDeskInput, projectLeadInput, projectThreadInput, proposalInput, searchInput, settleEffectInput, splitInput, wordsInput, writeSpecInput } from "./action-inputs"
import { settleEffectCall, type SettleOutcome } from "./lib/lanes/store"
import * as verbs from "./actions"
import { slackAdapter, ticketAdapter } from "./asks"
import { buildersOf } from "./builders"
import { createSessionRetirement, workerAboutOf } from "./lib/session-retirement"
import { conversationBrief, conversationGrants, conversationOn, conversationRefs, conversationsOf, displayNameOf, heldSpecConversations, isSpecConversation, wearingTicket, withConversations, type ConversationTicket } from "./conversation"
import { isSpeccedOnSource } from "./rules"
import { backlogDrawOf } from "./draw"
import { filterChosen, ticketScopeFile, type TicketScope } from "./filters"
import { backlogIo, openAsksOf, type Activation, type BacklogTend } from "./io"
import { answerIn, askActions } from "./lib/asks-actions"
import { moveOpenAsks } from "./lib/asks-move"
import { asksPath, asksRecord, type AsksRecord } from "./lib/asks-record"
import { callerOf, speakerOf } from "./lib/caller"
import { isRecord, isString } from "./lib/decode"
import { messageOf, quietly } from "./lib/errors"
import { activationScopeOf, relaySaid } from "./lib/lane-session"
import { saidOf } from "./lib/lanes/lane"
import { mailboxFiles, mailboxOf } from "./lib/lanes/mailbox"
import { DELEGATE } from "./lib/delegate-requests"
import { answerCarried, carriedEachPass, legacyQueue, legacyRequestsRoot } from "./lib/legacy-requests"

import { isManagedRepository } from "./lib/managed-repositories"
import { decodeFileAndSpec, FILE_AND_SPEC, FILE_TICKET, ITEMS_FILE, publishItems, publishSpecs, readItems, RESOLVE_NAME, SPECS_FILE, type FiledAndSpeccing, type Items, type Speccing, type SpecFlow, type TicketIndex } from "./lib/published-items"
import { findOrCreateSession, isOnBoard } from "./lib/find-or-create-session"
import { createSharedCheckouts, type SharedCheckouts } from "./lib/shared-checkout"
import { PassStopped, passSteps } from "./lib/pass-step"
import { APPLY_REPORT, applyReport, decodeApplyReport } from "./report-apply"
import { isStillPending, refuseUnread, settleOnce, type Answer, type RequestPass } from "./lib/request-pass"
import { createProfileWorkers, defineWorkerStation, type ProfileWorkersOptions } from "./lib/profile-workers"
import { createDueDateAsks, dueBoardOf } from "./due-dates"
import { PROJECT_REF_KIND, TICKET_REF_KIND, projectIndexOf, projectLeadAmongPeers, projectLeadOf, projectLedBy, type Project, type ProjectIndex } from "./lib/projects"
import { BY_TICKET_REF, stampArrival, stampFailuresTraced, stampTickets } from "./lib/projects/stamp"
import { amongLeads } from "./lib/among-leads"
import { createLeadTalkBack } from "./lib/lead-talk-back"
import { renameSession } from "./lib/session-identity"
import { inTurnsPerOwner } from "./lib/turns-per-owner"
import type { WorkerCard } from "./lib/worker-delegation"
import { createForeignRoster, defaultRosterRoot, rosterUpkeepOf, type RosterEntry } from "./lib/worker-roster"
import type { WorkflowProfile } from "./lib/workflow-profile"
import type { Mode, Report, SwitchName } from "./memory"
import type { BacklogDrawLike, FilterClause } from "./presentation"
import { fileTicket, itemsOf, resolveName, specsOf } from "./published"
import { reportInput, reportOf, type ReportInput } from "./report"
import type { Settings } from "./settings"
import type { Facets, Ticket, TicketSource, TicketStanding } from "./sources/contract"
import type { Owing } from "./owed-specs"
import { PROJECT_CLOSED_ACTION, PROJECT_DESK_ACTION, PROJECT_THREAD_ACTION, glanceOnDesk, readClosedTickets, readProjectDesk, readProjectThread, type DeskIo, type DeskPeer, type TicketsRead } from "./project-desk-model"
import { deskTickets, forgettingDeskTickets, type TicketRead } from "./desk-tickets"
import { prsUnder, readBothPrs } from "./lib/published-prs"
import { decodeLeaseBook, type FeedEntry, type Lease } from "./lib/pr-leases"
import { feedPath, leaseBookPath } from "./lib/lease-paths"
import { isLivePeer, leadLivesFile, leadsHeld, PROJECT_LEAD_ACTION, projectLeadAsked, projectLeadGrants, projectLeadSpawn, tendLeads, type LeadLife, type LeadSeen } from "./project-lead"
import { createStatusPages, projectStatusOf, statusPageOf, type StatusQuestion } from "./project-status"
import { linearSource } from "./sources/linear"
import { buildShapeOf } from "./batching"
import { candidateOf, decodeQueue, EMPTY_QUEUE, FOLLOW_UPS_FILE, followUpQueueOf, skippedOf, type Skipped } from "./follow-up-queue"
import { loadDurableFileSync, saveDurableFile } from "./lib/durable-file"
import { backfillFollowups, backfillWorldOf } from "./backfill-followups"
import { BACKLOG_SETTLE, FILED_AFTER_GIVE_UP, makeStore, type Store } from "./store"
import { noteHearingsFile } from "./note-hearings"
import { createNoteTaker, forgetAnsweredNotes, normalTicketKey, noteIdOf, TICKET_NOTE, type Hearing, type Mailing, type NoteStanding, type NoteWorld } from "./ticket-note"
import type { ActionEffect } from "tend"
import { titled } from "./lib/action-titles"
import { readSession } from "./lib/lead"
import { createSessionMonitors } from "./lib/session-monitors"
import { backlogLead, TICKET_FACTS, ticketFactsOf, UNLISTED_TICKET } from "./station-lead"

const BACKLOG_EFFECTS: Readonly<Record<string, ActionEffect>> = {
  post: "outside",
  update: "outside",
  comment: "outside",
  create: "outside",
  collaborate: "outside",
  backfillFollowups: "outside",
  split: "outside",
  discard: "deletes",
}

const BACKLOG_TITLES: Readonly<Record<string, string>> = {
  spec: "Spec a ticket",
  start: "Start a builder on a ticket",
  settleEffect: "Settle a write Tend lost track of",
  open: "Tell the builder to open its PR",
  post: "Post what waits on a ticket",
  newTicket: "New ticket…",
  specWithMe: "Spec with me",
  keep: "Spec stands",
  discard: "Discard what waits on a ticket",
  stop: "Stop the spec worker",
  notNow: "Not now",
  buildOnceSpecced: "Build a ticket once specced",
  retrySpec: "Retry a spec that did not start",
  unmute: "Unmute a ticket",
  retry: "Retry archiving all spec workers that could not leave",
  setSwitch: "Set a lane switch",
  filters: "Filter the tickets",
  update: "Update a ticket",
  read: "Read a ticket",
  explain: "Explain ticket work",
  search: "Search tickets",
  comment: "Comment on a ticket",
  create: "Create a ticket",
  collaborate: "Create and spec a ticket",
  backfillFollowups: "Backfill approval follow-ups",
  split: "Split a ticket",
  report: "Report on a ticket",
  ask: "Ask a question",
  ticketNote: "Leave a note on a ticket",
  [PROJECT_DESK_ACTION]: "Read a project's desk",
  [PROJECT_THREAD_ACTION]: "Read a project's thread",
  [PROJECT_CLOSED_ACTION]: "Read a project's closed tickets",
  [PROJECT_LEAD_ACTION]: "Ask a project's lead",
  answer: "Answer an ask",
  lead: "Open the Backlog lead",
  resetLead: "Start the Backlog lead afresh",
  inspectTicket: "Inspect one ticket",
}

export type { Row } from "./view"
export type BacklogDraw = BacklogDrawLike

export type BacklogSeams = {
  tickets?: (tend: BacklogTend) => TicketSource
  entries?: () => Promise<readonly RosterEntry[]>
  asks?: AsksRecord
  filters?: TicketScope
  workers?: Pick<ProfileWorkersOptions, "workspacesFor">
  checkouts?: SharedCheckouts
  now: () => number
  environment: Readonly<Record<string, string | undefined>>
  checkoutExists: (path: string) => Promise<boolean>
}

const FILTERS_FILE = "backlog.filters.json"
const REPORT_APPLIES_FILE = "backlog.report-applies.json"
const LEAD_LIVES_FILE = "backlog.project-lives.json"
const DUE_ASKS_FILE = "backlog.due-asks.json"
const DESK_TICKETS_FRESH_MS = 5 * 60_000
const NOTE_HEARINGS_FILE = "backlog.note-hearings.json"
const TURN_WATCH_MS = 10 * 60 * 1000
const RESOLVES_PER_TICK = 10
const THREAD_PAGE = 20

const wordsOf = (input: unknown): string | null => (isRecord(input) && isString(input.words) ? input.words : null)
const titleOf = (input: unknown): string => (isRecord(input) && isString(input.title) ? input.title : "")
const conversationTicketOf = (ticket: Ticket): ConversationTicket => ({ id: ticket.id, title: ticket.title, body: ticket.body, url: ticket.url, project: ticket.project })
const sessionIdOf = (caller: ActionProps["caller"]): string | null => (caller.kind === "agent" ? caller.sessionId : null)
/** How a desk read takes a project's tickets: the person may ask the source
 *  now; an agent is served what Backlog read in the last five minutes. */
const ticketReadFor = (caller: ActionProps["caller"], asked: TicketRead): TicketRead => (caller.kind === "user" ? asked : "cached")
const RESTING: readonly string[] = ["idle", "waiting"]
const restingOf = (sessions: StationProps["sessions"]): ReadonlySet<string> => new Set(sessions.flatMap((session) => (session.conversation !== undefined && RESTING.includes(session.conversation.status) ? [session.id] : [])))

export const createBacklogStation = (profile: WorkflowProfile, settings: Settings, seams: BacklogSeams) => {
  const stationId = profile.state.stationId("backlog")
  const workersId = profile.state.stationId("workers")
  const { delegation, roster, monitors: monitorStore } = createProfileWorkers(profile, { namespace: "backlog", environment: seams.environment, now: seams.now, idleClones: "reclaim", finishedPrs: "station", checksRestedWork: false, ...seams.workers })
  const { now, environment } = seams
  const stamp = () => new Date(now()).toISOString()
  const asks = seams.asks ?? asksRecord({ path: asksPath(environment), now: stamp })
  let hasMovedAsks = false
  const filters = seams.filters ?? ticketScopeFile(join(dirname(settings.statePath), FILTERS_FILE))
  const workersRoster = createForeignRoster({ root: defaultRosterRoot(environment, profile.state.namespace("workers")), catalog: profile.repositories.catalog, warn: rosterUpkeepOf(now, "backlog").warn })
  const builders = buildersOf({
    pass: () => current(),
    workers: workersId,
    entries: seams.entries ?? (() => workersRoster.entries()),
    repository: settings.workspaceRepo,
    catalog: profile.repositories.catalog,
    now,
  })

  const { within, current } = activationScopeOf<Activation>("Backlog")

  const reports = mailboxOf<Report>(join(dirname(settings.statePath), "backlog.reports.json"), { next: profile.execution.newId, file: mailboxFiles, log: (line) => logLine(line), now })
  const deskTicketsHeld = deskTickets(now, DESK_TICKETS_FRESH_MS)
  const logLine = (line: string) => console.error(`[${stationId}] ${line}`)
  const sourceOf = (tend: BacklogTend): TicketSource => (seams.tickets === undefined ? linearSource({ runner: profile.execution.commands(tend), team: settings.team, now, log: logLine }) : seams.tickets(tend))
  const ticketsOf = (tend: BacklogTend): TicketSource => forgettingDeskTickets(sourceOf(tend), deskTicketsHeld)

  const ticketFacts = async (ids: readonly string[]) => {
    const rows = new Map((await storeOf()).rows().map((row) => [row.id, row]))
    return new Map(ids.map((id) => {
      const row = rows.get(id)
      return [id, row === undefined ? UNLISTED_TICKET : ticketFactsOf(row)] as const
    }))
  }
  const heldTickets = async (ids: readonly string[]) => {
    const rows = new Set((await storeOf()).rows().map((row) => row.id))
    return ids.filter((id) => rows.has(id))
  }
  const lead = backlogLead(stationId, { root: dirname(settings.statePath), facts: { subject: "ticket", facts: TICKET_FACTS, held: heldTickets, read: ticketFacts }, now: stamp, newId: profile.execution.newId }, createSessionMonitors({ store: monitorStore, now, newId: profile.execution.newId }))
  const leadClone = async (): Promise<string> => {
    const checkout = await checkouts.ready(settings.workspaceRepo)
    if (checkout === null) throw new Error(`The Backlog lead has no checkout of ${settings.workspaceRepo} to work in.`)
    return checkout
  }
  const leadMail = async ({ tend, ctx }: Activation, body: string, requestId: string): Promise<void> => {
    await lead.mailTrouble(tend, ctx.sessions, leadClone, body, requestId)
  }

  const store: Store = makeStore(backlogIo({ settings, newId: profile.execution.newId, catalog: profile.repositories.catalog, now, environment, stationId, current, tickets: ticketsOf, filters, asks, builders, delegation, reports, leadMail, checkoutExists: seams.checkoutExists }))
  let loaded = false
  const standingOf = async (): Promise<{ kind: "readable" } | { kind: "unreadable"; why: string }> => {
    if (loaded) return { kind: "readable" }
    try { await store.load() }
    catch (error) { return { kind: "unreadable", why: messageOf(error) } }
    loaded = true
    return { kind: "readable" }
  }
  const storeOf = async (): Promise<Store> => {
    const standing = await standingOf()
    if (standing.kind === "unreadable") throw new Error(standing.why)
    return store
  }
  const followUpsFile = join(dirname(settings.statePath), FOLLOW_UPS_FILE)
  const followUpsRead = loadDurableFileSync(followUpsFile, { decode: decodeQueue, missing: () => EMPTY_QUEUE })
  const followUps = followUpsRead.ok ? followUpQueueOf(followUpsRead.value, {
    create: async (draft) => {
      const id = await store.io.tickets.create(draft)
      store.quicken()
      return id
    },
    update: (id, patch) => store.io.tickets.update(id, patch),
    comment: (id, text) => store.io.tickets.comment(id, text),
    read: (id) => store.io.tickets.read(id),
    currentCycle: async () => (facets ?? (await store.io.tickets.facets())).cycles.find((cycle) => cycle.isCurrent)?.number ?? null,
    start: async (id) => {
      if (store.subjectOf(id) === undefined) await store.refresh()
      await store.actions.start(id)
    },
    save: (state) => saveDurableFile(followUpsFile, state),
    now,
  }, settings.followUpQueue) : null
  const collectFollowUps = async (standing: Store) => {
    if (followUps === null) {
      if (!followUpsRead.ok) logLine(`the follow-up queue did not read, so no follow-up is collected until ${followUpsFile} reads: ${followUpsRead.error}`)
      return
    }
    try { await followUps.pass(standing.listed().filter((subject) => buildShapeOf(subject.ticket).value === "collect").map(candidateOf)) }
    catch (error) { logLine(`the follow-up queue stopped this pass: ${messageOf(error)}`) }
  }
  const skippedLines = (lines: readonly string[]): Skipped[] => lines.map((line) => {
    const skipped = skippedOf(line)
    if (skipped === null) throw new Error(`Each \`skipped\` line names the follow-up and why, as "THE-7122: why"; "${line}" does not.`)
    return skipped
  })

  const unreadableDraw = (why: string): BacklogDraw => ({ rows: [], projects: [], switches: { speccing: "off", starting: "off" }, sources: [], filter: { current: [] }, readAge: null, unreadable: why })
  const worldOf = (standing: Store): verbs.World => ({ store: standing, io: standing.io })

  const carryOld = carriedEachPass(stationId, () => legacyQueue(workersId, legacyRequestsRoot(environment)), [DELEGATE])

  let facets: Facets | null = null
  const refreshFacets = async () => { facets = (await quietly(store.io.tickets.facets())) ?? facets }
  let index: TicketIndex | null = null
  const refreshIndex = async () => { index = (await quietly(store.io.tickets.index())) ?? index }

  const projects = () => facets?.projects ?? []
  const listedTicketsOf = (standing: Store) => standing.listed().map((subject) => subject.ticket)
  const itemsFile = join(dirname(settings.statePath), ITEMS_FILE)
  const specsFile = join(dirname(settings.statePath), SPECS_FILE)
  const itemsHeld = (standing: Store, ctx: StationProps) =>
    itemsOf(withConversations(standing.listed(), conversationsOf(ctx.sessions)).map(standing.factsOf), projects(), standing.io.tickets.name, standing.read().refreshedAt, settings.workspaceRepo, restingOf(ctx.sessions))
  const indexed = (held: Items): Items => (index === null ? held : { ...held, index })
  const traceStamps = stampFailuresTraced((line) => console.error(`[${stationId}] ${line}`))
  let published: { readonly bytes: string; readonly index: ProjectIndex } | null = null
  const projectIndexNow = async (): Promise<ProjectIndex> => published?.index ?? projectIndexOf(await readItems(itemsFile))
  const publish = async (standing: Store, ctx: StationProps): Promise<ProjectIndex> => {
    if (standing.read().refreshedAt === 0) return projectIndexNow()
    const items = indexed(itemsHeld(standing, ctx))
    const bytes = JSON.stringify(items)
    if (published?.bytes !== bytes) {
      await publishItems(itemsFile, items)
      published = { bytes, index: projectIndexOf(items) }
    }
    await publishSpecs(specsFile, specsOf(standing.listed().map(standing.factsOf)))
    return published.index
  }
  const waiting = (pass: RequestPass, kind: string, carried: ReadonlySet<string>) =>
    pass.ctx.requests.filter((request) => request.kind === kind && !carried.has(request.id)).slice(0, RESOLVES_PER_TICK)
  const settle = (pass: RequestPass, id: string, answer: Answer<unknown>) => settleOnce(pass.tend.requests, id, answer)

  const settleResolves = async (standing: Store, pass: RequestPass, carried: ReadonlySet<string>) => {
    for (const request of waiting(pass, RESOLVE_NAME, carried)) {
      const words = wordsOf(request.input)
      if (words === null) await settle(pass, request.id, { refusal: "A resolve-name request carries the words to resolve." })
      else await settle(pass, request.id, { result: await resolveName(words, { listed: listedTicketsOf(standing), projects: projects(), source: standing.io.tickets, label: standing.io.tickets.name, repository: settings.workspaceRepo }) })
    }
  }

  const fileFor = (standing: Store, title: string, repository: string, relatedTo: string | null) =>
    fileTicket(title, { create: standing.actions.create, label: standing.io.tickets.name, repository }, relatedTo)

  const settleFiles = async (standing: Store, pass: RequestPass, carried: ReadonlySet<string>) => {
    for (const request of waiting(pass, FILE_TICKET, carried)) {
      if (!(await isStillPending(pass.tend.requests, request.id))) continue
      let answer: Answer<unknown>
      try {
        answer = { result: await fileFor(standing, titleOf(request.input), settings.workspaceRepo, null) }
      } catch (error) {
        answer = { refusal: messageOf(error) }
      }
      const stands = await settle(pass, request.id, answer)
      if (!stands && "result" in answer) console.error(`[${stationId}] ${request.id} was answered while its ticket was filed; the ticket stands in ${standing.io.tickets.name}: ${JSON.stringify(answer.result)}`)
    }
  }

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

  const peersOn = (tend: BacklogTend, ref: SessionPeerRef) => tend.sessions.peers(ref).then((answer) => answer.sessions, (error: unknown) => {
    if (isRefOutOfReach(error)) return []
    throw error
  })
  const hearingOf = async (tend: BacklogTend, id: string, requestId: string, afterRevision: number): Promise<Hearing> => {
    const page = await tend.sessions.messages({ id, afterRevision })
    const found = page.messages.find((message) => message.requestId === requestId)
    if (found !== undefined) return found.spoken ? "spoken" : "unspoken"
    if (page.messages.length === 0) return "absent"
    return hearingOf(tend, id, requestId, page.nextRevision)
  }
  const tellRunning = (tend: BacklogTend) => (sessionId: string, body: string, requestId: string) =>
    tend.sessions.send({ id: sessionId, body, delivery: "steer", when: "running", requestId }).then(() => undefined, (error: unknown) => {
      if (isTurnNotRunning(error) || isRunningNeedsSteer(error)) return
      throw error
    })
  const toldInCall = async () => {}
  const peerAmongProjects = async (tend: BacklogTend, holds: (peer: SessionPeer) => boolean): Promise<{ peer: SessionPeer; project: Project } | null> => {
    for (const project of (await projectIndexNow()).projects) {
      const found = (await peersOn(tend, { kind: "project", id: project.id })).find(holds)
      if (found !== undefined) return { peer: found, project }
    }
    return null
  }
  const noteWorldOf = (standing: Store, tend: BacklogTend, sessions: StationProps["sessions"], telling: "in-call" | "by-steer"): NoteWorld => ({
    source: standing.io.tickets.name,
    holders: (ticket) => peersOn(tend, { kind: "ticket", id: ticket }),
    callsignOf: async (sessionId) => sessions.find((session) => session.id === sessionId)?.callsign ?? (await peerAmongProjects(tend, (peer) => peer.id === sessionId))?.peer.callsign ?? null,
    projectOf: async (callsign) => (await peerAmongProjects(tend, (peer) => peer.callsign === callsign))?.project.name ?? null,
    read: (id) => standing.io.tickets.read(id),
    comment: (id, text) => standing.io.tickets.comment(id, text),
    mail: (to, body, requestId) => tend.sessions.send({ id: to.id, body, delivery: "steer", when: "running", requestId }).then((): Mailing => "sent", (error: unknown): Mailing => {
      if (isTurnNotRunning(error)) return "refused"
      if (isRunningNeedsSteer(error)) return "unsteerable"
      throw error
    }),
    hearing: (holder, requestId) => hearingOf(tend, holder.id, requestId, 0),
    hearings: noteHearings,
    senderStands: (sessionId) => tend.sessions.messages({ id: sessionId, afterRevision: 0, limit: 1 }).then(() => true, (error: unknown) => {
      if (isSessionNotFound(error)) return false
      throw error
    }),
    withdraw: async (from, requestId) => { await tend.sessions.withdrawMail({ id: from.id, requestId }) },
    tell: telling === "in-call" ? toldInCall : tellRunning(tend),
  })
  const notes = createNoteTaker()
  const noteHearings = noteHearingsFile(join(dirname(settings.statePath), NOTE_HEARINGS_FILE), logLine)
  const deskPeerOf = (peer: SessionPeer): DeskPeer => ({ id: peer.id, callsign: peer.callsign, displayName: peer.displayName, refs: peer.refs, station: peer.station, archived: peer.archived, glance: peer.glance === null ? null : glanceOnDesk(peer.glance) })
  const projectWithId = async (id: string): Promise<Project | null> => (await projectIndexNow()).projectWithId(id) ?? projects().find((project) => project.id === id) ?? null
  const deskIoOf = (standing: Store, tend: BacklogTend): DeskIo => ({
    projectWithId,
    tickets: (project, which, how) => deskTicketsHeld.read(standing.io.tickets, project.id, which, how),
    peers: async (ref) => (await peersOn(tend, ref)).map(deskPeerOf),
    prs: async (project) => prsUnder(await readBothPrs(environment), project.id),
    thread: (ref, before) => tend.sessions.mailAmong({ ref, before, limit: THREAD_PAGE }).then(({ messages, older }) => ({ messages, older }), (error: unknown) => {
      if (isRefOutOfReach(error)) return { messages: [], older: null }
      throw error
    }),
  })
  const awaitingOf = (standing: NoteStanding | null): readonly string[] =>
    standing !== null && (standing.kind === "held" || standing.kind === "sent") ? standing.awaiting : []
  const heldNotes = new Map<string, ReadonlySet<string>>()
  const watchedTurns = new Set<string>()
  type NotePass = { tend: BacklogTend; ctx: StationProps }
  const takeNote = async (pass: NotePass, id: string, world: NoteWorld): Promise<NoteStanding | null> => {
    const standing = await notes.now(pass, id, world)
    watchHeld(pass, id, standing)
    return standing
  }
  let loopPass: NotePass | null = null
  const takeHeldFor = async (holder: string) => {
    const pass = loopPass
    if (pass === null) return
    for (const [id] of [...heldNotes].filter(([, holders]) => holders.has(holder))) {
      await within(pass, () => takeNote(pass, id, noteWorldOf(store, pass.tend, pass.ctx.sessions, "by-steer")))
    }
  }
  const watchTurn = (pass: NotePass, holder: string) => {
    watchedTurns.add(holder)
    void quietly(pass.tend.sessions.await({ session: { id: holder, until: "running" }, timeoutMs: TURN_WATCH_MS })
      .then((answer) => (answer.kind === "session" ? takeHeldFor(holder) : undefined)))
      .finally(() => { watchedTurns.delete(holder) })
  }
  const watchHeld = (pass: NotePass, id: string, standing: NoteStanding | null) => {
    const awaiting = awaitingOf(standing)
    heldNotes.set(id, new Set(awaiting))
    for (const holder of awaiting.filter((each) => !watchedTurns.has(each))) watchTurn(pass, holder)
  }
  const settleNotes = async (standing: Store, pass: NotePass, carried: ReadonlySet<string>) => {
    loopPass = pass
    const pending = pass.ctx.requests.filter((asked) => asked.kind === TICKET_NOTE && !carried.has(asked.id))
    for (const request of pending.filter((asked) => !notes.isAtWork(asked.id))) {
      await takeNote(pass, request.id, noteWorldOf(standing, pass.tend, pass.ctx.sessions, "by-steer"))
    }
    for (const id of [...heldNotes.keys()].filter((held) => !pending.some((request) => request.id === held) && !notes.isAtWork(held))) heldNotes.delete(id)
    await forgetAnsweredNotes(pass)
    await noteHearings.keep(async () => new Set([...(await pass.tend.requests.list({ stationId })).requests.filter((request) => request.kind === TICKET_NOTE && request.outcome.state === "pending").map((request) => request.id), ...notes.atWork()]))
  }
  const noted = (standing: NoteStanding) => {
    if (standing.kind === "pending") return { outcome: "pending", why: `Backlog keeps the note and tries again on its next pass: ${standing.why}` }
    if (standing.kind === "held") return { outcome: "held", for: standing.for }
    if (standing.kind === "sent") return { outcome: "sent", to: standing.to, for: standing.for }
    if ("refusal" in standing.answer) throw new Error(standing.answer.refusal)
    return standing.answer.result
  }
  const ticketNote = (tend: Tend<BacklogDraw, WorkerCard>, input: InferActionInput<typeof noteInput>, ctx: ActionProps) => within({ tend: tend as BacklogTend, ctx }, async () => {
    if (ctx.caller.kind !== "agent") throw new Error("A ticket note is an agent's word; comment on the ticket yourself.")
    const note = { ticket: normalTicketKey(input.ticket), from: ctx.caller.callsign, body: input.body, session: ctx.caller.sessionId }
    const id = noteIdOf(ctx.caller.sessionId, note)
    await tend.requests.open({ to: stationId, kind: TICKET_NOTE, input: note, id })
    const standing = await takeNote({ tend: tend as BacklogTend, ctx }, id, noteWorldOf(await storeOf(), tend as BacklogTend, ctx.sessions, "in-call"))
    if (standing === null) throw new Error(`Backlog lost the note ${id} it just opened.`)
    return noted(standing)
  })

  const leadLives = leadLivesFile(join(dirname(settings.statePath), LEAD_LIVES_FILE), logLine)
  const dueAsks = createDueDateAsks(join(dirname(settings.statePath), DUE_ASKS_FILE), settings.dueDates, now, logLine)
  const askDueDates = async (tend: BacklogTend, sessions: StationProps["sessions"]) => {
    const backlogLeadId = sessions.find((session) => lead.isLead(session))?.id ?? null
    await dueAsks.pass(await store.io.tickets.dueDates(), (project) => projectLeadOf(sessions, project)?.id ?? backlogLeadId, dueBoardOf(tend, sessions, stationId))
  }
  const leadTalkBack = createLeadTalkBack({ root: dirname(settings.statePath), name: "project-lead-talk-back.json", upkeep: rosterUpkeepOf(now, "backlog") })
  const talkBackOfLeads = (tend: BacklogTend, sessions: StationProps["sessions"]) => leadTalkBack.pass(tend, sessions.flatMap((session) => {
    const project = projectLedBy(session.refs ?? [])
    return project === null ? [] : [{ slot: `project-lead-${project}`, station: stationId, name: session.displayName, session }]
  }), sessions).then((failures) => { for (const failure of failures) logLine(`project lead talk-back could not mail: ${failure.message}`) })
  const inLeadTurn = inTurnsPerOwner()
  const heldLeads = new Map<string, string>()
  type StandingLead = { readonly id: string; readonly isAlive: boolean }
  const leadStanding = async (tend: BacklogTend, project: string, sessions: StationProps["sessions"]): Promise<StandingLead | null> => {
    const own = projectLeadOf(sessions, project)
    if (own !== null) return { id: own.id, isAlive: own.alive }
    const elsewhere = projectLeadAmongPeers(await peersOn(tend, { kind: PROJECT_REF_KIND, id: project }), project)
    if (elsewhere !== null) return { id: elsewhere.id, isAlive: isLivePeer(elsewhere) }
    const spawned = heldLeads.get(project)
    return spawned !== undefined && (await isOnBoard(tend.sessions, spawned)) ? { id: spawned, isAlive: false } : null
  }
  const spawnLead = (tend: BacklogTend, sessions: StationProps["sessions"]) => (project: Project) => inLeadTurn(project.id, async () => {
    if ((await leadStanding(tend, project.id, sessions)) !== null) return
    const { id } = await tend.sessions.spawn(projectLeadSpawn(project, stationId))
    heldLeads.set(project.id, id)
  })
  const statusPages = createStatusPages(stationId, { now, warn: logLine })
  const questionsOn = (ticket: string): readonly StatusQuestion[] =>
    openAsksOf(asks).filter((ask) => ask.to.kind === "you" && ask.about?.kind === TICKET_REF_KIND && ask.about.id.toUpperCase() === ticket.toUpperCase()).map((ask) => ({ question: ask.question, session: ask.from.kind === "session" ? ask.from.id : null }))
  const holdLeads = async (tend: BacklogTend, seen: readonly LeadSeen[]) => {
    const held = await leadsHeld(heldLeads, seen, (id) => isOnBoard(tend.sessions, id))
    heldLeads.clear()
    for (const [project, id] of held) heldLeads.set(project, id)
  }
  const leaseText = (path: string): Promise<string | null> => readFile(path, "utf8").catch(() => null)
  const leasesNow = async (): Promise<readonly Lease[]> => {
    try { return decodeLeaseBook(await leaseText(leaseBookPath(environment))).leases } catch (error) {
      logLine(`the PR lease book did not read for the status pages: ${messageOf(error)}`)
      return []
    }
  }
  const feedOf = async (project: string): Promise<readonly FeedEntry[]> =>
    ((await leaseText(feedPath(environment, project))) ?? "").split("\n").flatMap((line): FeedEntry[] => {
      if (line === "") return []
      try { return [JSON.parse(line) as FeedEntry] } catch { return [] }
    })
  const keepStatusPages = async (standing: Store, tend: BacklogTend, sessions: StationProps["sessions"], seen: readonly LeadSeen[]) => {
    if (typeof tend.board?.read !== "function" || typeof tend.board.patch !== "function") return
    const leases = await leasesNow()
    const published = await readBothPrs(environment)
    for (const { project: id, peers } of seen) {
      const lead = heldLeads.get(id)
      const project = await projectWithId(id)
      if (lead === undefined || peers === null || project === null || !sessions.some((session) => session.id === lead)) continue
      const tickets = await deskTicketsHeld.read(standing.io.tickets, id, "open", "cached").then((read): TicketsRead => ({ kind: "read", tickets: [...read] }), (error: unknown): TicketsRead => ({ kind: "unread", why: messageOf(error) }))
      const status = projectStatusOf({ project, tickets, peers: peers.map(deskPeerOf), prs: prsUnder(published, id), questionsOn, leases: leases.filter((lease) => lease.project === id), feed: await feedOf(id) })
      await statusPages.keep(tend, lead, project, statusPageOf(status))
    }
  }
  const leadLifeOf = (tend: BacklogTend, sessions: StationProps["sessions"]): LeadLife => ({
    peers: (ref) => peersOn(tend, ref),
    spawn: spawnLead(tend, sessions),
    rest: (id) => tend.sessions.rest(id),
    wear: (id) => renameSession(tend.sessions, id, amongLeads),
    log: logLine,
    lives: leadLives,
  })

  const askLead = async (tend: BacklogTend, ctx: ActionProps, input: InferActionInput<typeof projectLeadInput>): Promise<{ sessionId: string }> => {
    const project = await projectWithId(input.project)
    if (project === null) throw new Error(`Backlog knows no open project ${input.project}.`)
    const provided = await inLeadTurn(project.id, async (): Promise<StandingLead> => {
      const standing = await leadStanding(tend, project.id, ctx.sessions)
      if (standing !== null) return standing
      const created = await tend.sessions.spawn(projectLeadAsked(project, stationId))
      heldLeads.set(project.id, created.id)
      return { id: created.id, isAlive: true }
    })
    await relaySaid(tend.sessions, provided, { text: input.words, by: "user" }, `project-lead-${profile.execution.newId()}`)
    return { sessionId: provided.id }
  }

  const checkouts = seams.checkouts ?? createSharedCheckouts({ root: join(dirname(settings.statePath), "checkouts"), runner: () => profile.execution.commands(current().tend), repositories: profile.repositories.catalog, now })

  const openConversation = async (tend: BacklogTend, ctx: StationProps, ticket: ConversationTicket | null, repository: string): Promise<{ sessionId: string }> => {
    const standing = ticket === null ? undefined : conversationOn(ctx.sessions, ticket.id)
    const spawn = async () => {
      const checkout = await checkouts.ready(repository)
      return tend.sessions.spawn({
        displayName: displayNameOf(ticket),
        ...(ticket === null ? {} : { subtitle: ticket.title }),
        refs: conversationRefs(ticket, stationId, String(now())),
        conversation: { keepAlive: false, prompt: conversationBrief(ticket, { repository, checkout }), ...(checkout === null ? {} : { cwd: checkout }) },
      })
    }
    const provided = await findOrCreateSession(tend.sessions, standing?.id ?? null, spawn)
    return { sessionId: provided.id }
  }
  const ticketNamed = async (standing: Store, id: string): Promise<ConversationTicket> => conversationTicketOf(standing.subjectOf(id)?.ticket ?? (await standing.io.tickets.read(id)))

  const fileAndSpec = async (standing: Store, tend: BacklogTend, ctx: StationProps, request: Pick<StationRequest, "input">): Promise<Answer<FiledAndSpeccing>> => {
    const asked = decodeFileAndSpec(request.input)
    if (asked === null) return { refusal: "A file-and-spec request carries a title, a placement and a flow, and at most notes and a repository, within 16 KiB." }
    const repository = asked.repository ?? settings.workspaceRepo
    if (!isManagedRepository(repository, profile.repositories.catalog)) return { refusal: `${repository} is not a repository Backlog specs in; it specs in ${Object.keys(profile.repositories.catalog).join(", ")}.` }
    if (asked.placement.kind === "project" && asked.placement.team.toUpperCase() !== settings.team.toUpperCase()) return { refusal: `Backlog files in ${settings.team}, not ${asked.placement.team}.` }
    const filing = await fileFor(standing, asked.title, repository, asked.relatedTo ?? null)
    if (asked.filedAs !== undefined) await standing.io.filedAs.keep(filing.item.id, asked.filedAs)
    const flow = buildShapeOf({ title: asked.title, labels: [], estimate: null }).value === "collect" ? "file" : asked.flow.kind
    const owing: Owing = { ticket: { id: filing.item.id, title: filing.item.title }, flow, repository, notes: asked.notes ?? "", project: asked.placement.kind === "project" ? asked.placement.project : null }
    await standing.io.owedSpecs.owe(owing)
    return { result: { ...filing, spec: await specOwed(standing, owing) } }
  }
  const filedPatchOf = ({ notes, project }: Owing) => ({ ...(project === null ? {} : { project }), ...(notes === "" ? {} : { body: notes }) })
  const SPECCED: Readonly<Record<SpecFlow["kind"], (standing: Store, owing: Owing) => Promise<Speccing>>> = {
    file: async (standing, owing) => {
      const patch = filedPatchOf(owing)
      if (Object.keys(patch).length > 0) await standing.actions.update(owing.ticket.id, patch)
      return { kind: "filed" }
    },
    build: async (standing, owing) => {
      const { ticket } = owing
      await standing.actions.update(ticket.id, { ...filedPatchOf(owing), status: "inProgress" })
      await standing.io.builds.add(ticket.id, "filing")
      return { kind: "build" }
    },
  }
  const specOwed = async (standing: Store, owing: Owing): Promise<Speccing> => {
    try {
      const started = await SPECCED[owing.flow](standing, owing)
      await standing.io.owedSpecs.remove([owing.ticket.id])
      return started
    } catch (error) {
      await standing.io.owedSpecs.failed(owing.ticket.id, messageOf(error))
      return { kind: "not-started", why: `Filed ${owing.ticket.id} on ${standing.io.tickets.name}, but its spec did not start: ${messageOf(error)}` }
    }
  }
  const isFinishedTicket = (standing: Store) => (id: string) => {
    const subject = standing.subjectOf(id)
    return standing.isFinished(id) || (subject !== undefined && isSpeccedOnSource(subject))
  }
  const retirement = createSessionRetirement<BacklogTend>({ station: stationId, now, warn: logLine, roster, commandsOf: (tend) => profile.execution.commands(tend), isLead: (session) => lead.isLead(session) })
  const retireSessions = async (standing: Store, tend: BacklogTend, ctx: StationProps) => {
    const know = (entry: RosterEntry, session: { id: string }) => ({ isSettled: delegation.hasFinishedPr(session.id), about: workerAboutOf(entry), heads: delegation.finishedHeadsOf(session.id) })
    await retirement.pass(tend, ctx.sessions, { know, also: heldSpecConversations(ctx.sessions, isFinishedTicket(standing)), signal: ctx.signal })
  }

  const specOwedSpecs = async (standing: Store) => {
    for (const owed of standing.io.owedSpecs.due()) await specOwed(standing, owed)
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

  const wearTicket = async (tend: BacklogTend, sessionId: string, ticket: ConversationTicket) =>
    quietly(renameSession(tend.sessions, sessionId, wearingTicket(ticket, conversationRefs(ticket, stationId, String(now())))))

  const drawOf = (standing: Store): BacklogDraw => backlogDrawOf(standing, { filters, refsOf: builders.refsOf, facets, asks: openAsksOf(asks), leads: heldLeads, followUps: followUps?.draw() ?? null, now })

  const askVerbs = askActions<BacklogDraw, WorkerCard>({
    record: asks,
    newId: profile.execution.newId,
    adapters: {
      ticket: ticketAdapter((id, text) => store.io.tickets.comment(id, text)),
      slack: slackAdapter((id, text) => store.io.tickets.comment(id, text)),
    },
    otherwise: async (tend, input) => {
      await tend.sessions.respond({ id: input.sessionId, requestId: input.requestId, answer: answerIn(input) })
      return {}
    },
    now: stamp,
  })

  type Act = (standing: Store) => Promise<unknown>
  const acting = (tend: Tend<BacklogDraw, WorkerCard>, ctx: ActionProps, act: Act) => within({ tend: tend as BacklogTend, ctx }, async () => {
    const standing = await storeOf()
    const result = await act(standing)
    await tend.draw(drawOf(standing))
    return result
  })
  const press = <I>(run: (standing: Store, input: I, ctx: ActionProps) => Promise<unknown>) =>
    (tend: Tend<BacklogDraw, WorkerCard>, input: I, ctx: ActionProps) => acting(tend, ctx, (standing) => run(standing, input, ctx))
  const verb = <I>(run: (world: verbs.World, caller: verbs.Caller, input: I) => Promise<unknown>) =>
    (tend: Tend<BacklogDraw, WorkerCard>, input: I, ctx: ActionProps) => acting(tend, ctx, (standing) => run(worldOf(standing), callerOf(ctx.caller), input))

  const collaborate = async (standing: Store, input: InferActionInput<typeof collaborateInput>, ctx: ActionProps) => {
    const id = await standing.actions.create({ title: input.title, body: input.body ?? "", ...(input.priority === undefined ? {} : { priority: input.priority }) })
    await standing.tick()
    await standing.actions.spec(id, saidOf(input.notes ?? null, speakerOf(ctx.caller)))
    const starting = input.startWhenSpecced !== false
    if (starting) await standing.actions.setSwitch("starting", "on")
    return { id, speccing: true, startWhenSpecced: starting }
  }

  const redrawn = (section: ActionSection<BacklogDraw, WorkerCard>): ActionSection<BacklogDraw, WorkerCard> => ({
    ...section,
    run: (tend, input, ctx) => within({ tend: tend as BacklogTend, ctx }, async () => {
      const result = await section.run(tend, input, ctx)
      await acting(tend, ctx, async () => {})
      return result
    }),
  })

  return defineWorkerStation<BacklogDraw, WorkerCard>(delegation, {
    id: stationId,
    title: "Backlog",
    icon: "list",
    machine: profile.execution.machine(),
    loop: {
      every: "30s",
      run: async (tend, props) => {
        const step = passSteps(props.signal)
        const stopIfAsked = (name: string) => { if (props.signal.aborted) throw new PassStopped(name, props.signal.reason) }
        const waits = <A>(name: string, work: () => Promise<A>): Promise<A> => {
          stopIfAsked(name)
          return step(name, work())
        }
        const writes = <A>(name: string, work: () => Promise<A>): Promise<A> => {
          stopIfAsked(name)
          return work()
        }
        try {
          const ctx = await waits("carrying old requests", () => carryOld(tend, props))
          if (!hasMovedAsks) hasMovedAsks = (await waits("moving open asks", () => quietly(moveOpenAsks({ record: asks, sessions: ctx.sessions, raise: (sessionId, request) => tend.sessions.ask(sessionId, request), station: stationId, title: "Backlog", requestFor: async () => null })))) !== undefined
          return await within({ tend: tend as BacklogTend, ctx }, async () => {
            const opened = await waits("reading the backlog store", () => standingOf())
            if (opened.kind === "unreadable") return waits("drawing", () => tend.draw(unreadableDraw(opened.why)))
            const standing = store
            await waits("reading the facets", () => refreshFacets())
            await waits("reading the ticket index", () => refreshIndex())
            await waits("speccing owed specs", () => specOwedSpecs(standing))
            await waits("archiving finished sessions", () => retireSessions(standing, tend as BacklogTend, ctx))
            await writes("ticking the store", () => standing.tick())
            await writes("collecting follow-ups", () => collectFollowUps(standing))
            await writes("pruning intents", () => standing.pruneIntents())
            const index = await writes("publishing", () => publish(standing, ctx))
            await waits("stamping tickets", () => quietly(stampTickets(tend.sessions, ctx.sessions, index, stationId, BY_TICKET_REF).then(traceStamps)))
            const seen = (await waits("tending leads", () => quietly(tendLeads(leadLifeOf(tend as BacklogTend, ctx.sessions), index.projects, ctx.sessions)))) ?? []
            await waits("holding leads", () => quietly(holdLeads(tend as BacklogTend, seen)))
            await waits("keeping status pages", () => quietly(keepStatusPages(standing, tend as BacklogTend, ctx.sessions, seen)))
            await waits("asking due dates", () => quietly(askDueDates(tend as BacklogTend, ctx.sessions)))
            await waits("hearing leads talk back", () => quietly(talkBackOfLeads(tend as BacklogTend, ctx.sessions)))
            await waits("ticking the lead", () => quietly(lead.tick(tend, ctx.sessions)))
            await waits("passing lead watches", () => quietly(lead.passWatches(tend, ctx.sessions)))
            await waits("passing lead monitors", () => quietly(lead.passMonitors(tend, ctx.sessions)))
            await waits("passing lead talk-back", () => quietly(lead.passTalkBack(tend as BacklogTend, ctx.sessions)))
            const pass: RequestPass = { tend, ctx }
            const carried = (await waits("answering carried requests", () => quietly(answerCarried(pass, legacyQueue(stationId, legacyRequestsRoot(environment)), [RESOLVE_NAME, FILE_TICKET])))) ?? new Set<string>()
            await writes("settling resolves", () => settleResolves(standing, pass, carried))
            await writes("settling files", () => settleFiles(standing, pass, carried))
            await writes("settling file-and-specs", () => settleFileAndSpecs(standing, pass, ctx, carried))
            await writes("settling report applies", () => settleReportApplies(standing, pass, ctx, carried))
            await writes("settling notes", () => settleNotes(standing, { tend: tend as BacklogTend, ctx }, carried))
            await waits("refusing unread requests", () => quietly(refuseUnread({ tend, ctx: { ...ctx, requests: ctx.requests.filter((request) => !carried.has(request.id)) } }, [RESOLVE_NAME, FILE_TICKET, FILE_AND_SPEC, APPLY_REPORT, TICKET_NOTE], "Backlog")))
            await waits("warming checkouts", () => quietly(checkouts.warm(settings.workspaceRepo)))
            await waits("drawing", () => tend.draw(drawOf(standing)))
          })
        } catch (error) {
          if (error instanceof PassStopped) return
          throw error
        }
      },
    },
    sessionCapabilities: {
      forSession: (session, ctx) => {
        if (lead.isLead(session)) return lead.grants(session.id)
        if (isSpecConversation(session)) return conversationGrants(session.id, stationId)
        if (projectLedBy(session.refs ?? []) !== null) return projectLeadGrants(session.id, stationId)
        return delegation.capabilitiesFor(session, ctx)
      },
    },
    arrival: {
      run: async (tend, session) => {
        await stampArrival(tend.sessions, session, projectIndexNow, stationId)
      },
    },
    sessionLifecycle: {
      remove: (tend, event, ctx) => delegation.remove(tend as BacklogTend, event, ctx),
      restore: (tend, session) => delegation.restore(tend as BacklogTend, session),
    },
    actions: titled(BACKLOG_TITLES, BACKLOG_EFFECTS, {
      spec: {
        description: "Spec this ticket: a spec worker starts on the next tick, or the words reach the one already on it. A specced ticket is specced afresh.",
        input: wordsInput, access: "user", delegable: true,
        run: press<InferActionInput<typeof wordsInput>>((standing, input, ctx) => standing.actions.spec(input.id, saidOf(input.instruction ?? null, speakerOf(ctx.caller)))),
      },
      start: {
        description: "Start this ticket: Workers is asked for a builder on the next tick. A ticket in Next or Later moves to In progress first.",
        input: wordsInput, access: "user", delegable: true,
        run: press<InferActionInput<typeof wordsInput>>((standing, input, ctx) => standing.actions.start(input.id, saidOf(input.instruction ?? null, speakerOf(ctx.caller)))),
      },
      settleEffect: {
        description: `Settle a write on this ticket that was cut off before Tend recorded whether it ran. never-ran lets the lane start again; ran accepts it and does not run it again. Example: ${settleEffectCall(BACKLOG_SETTLE, "THE-4335", "start", "the status never changed in Linear")}.`,
        input: settleEffectInput, access: "user", delegable: true,
        run: press<InferActionInput<typeof settleEffectInput>>((standing, input, ctx) => standing.actions.settleEffect(input.id, input.lane, { outcome: input.outcome as SettleOutcome, by: ctx.caller.kind === "agent" ? `${ctx.caller.callsign} on Brian's word` : "Brian", reason: input.reason })),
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
        run: (tend, _input, ctx) => acting(tend, ctx, () => openConversation(tend as BacklogTend, ctx, null, settings.workspaceRepo)),
      },
      specWithMe: {
        description: "Spec this ticket with you: a conversation opens beside the page — the one already on it, if there is one — and posts the spec once you agree.",
        input: idInput, access: "user", delegable: true,
        run: (tend, input: InferActionInput<typeof idInput>, ctx) => acting(tend, ctx, async (standing) => openConversation(tend as BacklogTend, ctx, await ticketNamed(standing, input.id), settings.workspaceRepo)),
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
      buildOnceSpecced: {
        description: "Whether the ticket builds once specced: on, a builder starts on it as soon as its spec lands, even with Starting off; off, it waits for Start like any other.",
        input: buildOnceSpeccedInput, access: "user", delegable: true,
        run: press<InferActionInput<typeof buildOnceSpeccedInput>>((standing, input, ctx) => standing.actions.buildOnceSpecced(input.id, input.on, ctx.caller.kind === "agent" ? "agent" : "person")),
      },
      retrySpec: {
        description: "Try a spec that did not start again: the same flow, from its first try.",
        input: idInput, access: "user", delegable: true,
        run: press<InferActionInput<typeof idInput>>((standing, input) => standing.actions.retrySpec(input.id)),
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
      retry: {
        description: "Archive all the spec workers that could not leave, now rather than on the next pass; each one's ticket says why.",
        input: {}, access: "user", delegable: true,
        run: (tend, _input: Record<string, never>, ctx: ActionProps) => acting(tend, ctx, async (standing) => {
          await delegation.drainLeaving(tend as BacklogTend, ctx)
          await standing.io.roster()
        }),
      },
      setSwitch: {
        description: "Whether a lane starts on its own: off, or on — its worker decides whether the work lands or holds for your eyes, saying why.",
        input: modeInput, access: "user", delegable: true,
        run: press<InferActionInput<typeof modeInput>>((standing, input) => standing.actions.setSwitch(input.name as SwitchName, input.mode as Mode)),
      },
      filters: {
        description: "Select what the page lists: clauses OR-ed, each an AND of assignee · cycle · status · project. The selection drives the source's read.",
        input: filtersInput, access: "user", delegable: true,
        run: press<InferActionInput<typeof filtersInput>>(async (standing, input) => { filters.choose(filterChosen(input.clauses as FilterClause[], projects())); standing.quicken(); await standing.tick() }),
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
      explain: {
        description: "Show the current Spec and Start checks, what is owed, assigned or completed, and the captured assignment IDs. This does not start work.",
        input: idInput, access: "all",
        run: (tend, input: InferActionInput<typeof idInput>, ctx) => within({ tend: tend as BacklogTend, ctx }, async () => (await storeOf()).explain(input.id)),
      },
      search: {
        description: "Search the source over every state, for duplicates before a spec — a duplicate is usually Done.",
        input: searchInput, access: "all",
        run: verb<InferActionInput<typeof searchInput>>((world, _caller, input) => verbs.search(world, input.words)),
      },
      watch: { ...lead.watches.actions.watch, run: (tend, input: InferActionInput<typeof lead.watches.actions.watch.input>, ctx: ActionProps) => within({ tend: tend as BacklogTend, ctx }, () => lead.watches.actions.watch.run(tend, input, ctx)) },
      unwatch: lead.watches.actions.unwatch,
      wakeAt: lead.monitors.wakeAt,
      listMonitors: lead.monitors.listMonitors,
      removeMonitor: lead.monitors.removeMonitor,
      lead: {
        description: "Open the Backlog lead: one conversation beside the page that sees every ticket and its spec and build workers, and diagnoses what the station could not move by itself.",
        input: {}, access: "user", delegable: true,
        run: (tend, _input: Record<string, never>, ctx: ActionProps) => within({ tend: tend as BacklogTend, ctx }, () => lead.open(tend, ctx.sessions, leadClone)),
      },
      resetLead: {
        description: "Start the Backlog lead afresh: its conversation starts over with nothing said yet, keeping its board, checkout and grants; with none standing, a new one opens.",
        input: {}, access: "user", delegable: true,
        run: (tend, _input: Record<string, never>, ctx: ActionProps) => within({ tend: tend as BacklogTend, ctx }, () => lead.reset(tend, ctx.sessions, leadClone)),
      },
      inspectTicket: {
        description: "Inspect one ticket: its row, its workers, a worker's boards and a page of that worker's transcript.",
        input: inspectInput, access: "user", delegable: true,
        run: (tend, input: InferActionInput<typeof inspectInput>, ctx: ActionProps) => within({ tend: tend as BacklogTend, ctx }, async () => {
          const standing = await storeOf()
          const row = standing.rows().find((candidate) => candidate.id === input.id)
          if (row === undefined) throw new Error(`${input.id} is not on the Backlog page.`)
          const workers = Object.entries(row.sessions).map(([lane, session]) => ({ lane, sessionId: session.id, running: session.running }))
          const worker = input.lane === undefined ? row.session?.id ?? null : workers.find((candidate) => candidate.lane === input.lane)?.sessionId ?? null
          if (worker === null) return { row, workers, worker: null }
          return { row, workers, worker, ...(await readSession(tend, worker, input)) }
        }),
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
      collaborate: {
        description: "Create a ticket and start Backlog's spec lane on it. If startWhenSpecced is not false, Starting is turned on so a green landed spec can delegate a Worker automatically; the builder brief carries the ticket through PR handoff.",
        input: collaborateInput, access: "all",
        run: press<InferActionInput<typeof collaborateInput>>((standing, input, ctx) => collaborate(standing, input, ctx)),
      },
      backfillFollowups: {
        description: "Once, for the approval follow-ups the PRs station filed before they were titled and related: each ticket whose description opens \"@<login> approved <PR url>\" and asks for more beyond the PR gets \"[Follow-up from THE-X]\" on its title and a related link to THE-X, the PR's ticket by Backlog's filing, its branch or its title. A dry run (the default) lists what would change.",
        input: backfillFollowupsInput, access: "user", delegable: true,
        run: (tend, input: InferActionInput<typeof backfillFollowupsInput>, ctx: ActionProps) => within({ tend: tend as BacklogTend, ctx }, async () => {
          if (seams.tickets !== undefined) throw new Error("This Backlog's tickets are not in Linear, where the approval follow-ups were filed.")
          const runner = profile.execution.commands(tend as BacklogTend)
          const linear = linearSource({ runner, team: settings.team, now, log: logLine })
          const world = backfillWorldOf({ linear, runner, items: await readItems(itemsFile), catalog: profile.repositories.catalog, team: settings.team })
          return { followups: await backfillFollowups(world, input.dryRun !== false) }
        }),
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
        run: (tend, input: ReportInput, ctx: ActionProps) => within({ tend: tend as BacklogTend, ctx }, async () => {
          const caller = callerOf(ctx.caller)
          if (caller.kind !== "agent") throw new Error("Only a worker files a report.")
          const standing = await storeOf()
          const filed = reportOf(input)
          const skipped = skippedLines(input.skipped ?? [])
          const reporting = standing.reportingSession(builders.reportingAs(caller.sessionId, input.ticket === undefined ? [] : standing.reportTicketsOf(input.ticket)))
          if (await standing.keepLateReport(reporting, filed)) return { accepted: false, kept: `Backlog had already given up on this ticket, so your report waits on its page for Brian, ${FILED_AFTER_GIVE_UP}. End your turn.` }
          const report = standing.validateReport(reporting, filed)
          await reports.file(reporting, report)
          if (followUps !== null && input.ticket !== undefined && followUps.isBatch(input.ticket) && (skipped.length > 0 || (input.left ?? []).length > 0)) await followUps.noteOutcome(input.ticket, skipped, input.left ?? [])
          const carried = standing.carriedInto(reporting)
          if (carried === null || input.ticket === undefined || input.ticket.toUpperCase() === carried.into) return { accepted: true }
          return { accepted: true, on: carried.into, why: `${input.ticket.toUpperCase()} was squashed into ${carried.into}, so Backlog took this as your report on ${carried.into}.` }
        }),
      },
      ticketNote: {
        description: "Leave a note for whoever works a ticket you do not hold. Every session working on it now is sent it as a steer, and the result names the ones it was sent to (`sent`, `to`): it is in their mailboxes and they hear it on their turn. Holders on it not sent it now are named too (`for`): it waits for them. When the sessions on it all rest, idle, wait or compact, or their turns end before it is sent, the note is held for them (`held`, `for`): it reaches them when one next runs on its own, and none is woken; if they are archived first it lands on the ticket instead. When nobody holds the ticket it lands on it as a comment signed with your callsign and project, for whoever Brian starts on it. Nothing is started.",
        input: noteInput, access: "all",
        run: ticketNote,
      },
      [PROJECT_DESK_ACTION]: {
        description: "Read one project's desk: its open tickets from the source in the source's order, as Backlog read them in the last five minutes (an agent's read always), or read now when the person asks `tickets: fresh`, the sessions carrying its project ref, and the newest page of the mail among them. An agent reads only a project it is on, as the project's lead is. Nothing is started.",
        input: projectDeskInput, access: "all",
        run: (tend, input: InferActionInput<typeof projectDeskInput>, ctx) => within({ tend: tend as BacklogTend, ctx }, async () => readProjectDesk(deskIoOf(await storeOf(), tend as BacklogTend), input.project, ctx.caller, ticketReadFor(ctx.caller, input.tickets as TicketRead))),
      },
      [PROJECT_THREAD_ACTION]: {
        description: "Read the page of a project's thread before the cursor a desk read answered.",
        input: projectThreadInput, access: "all",
        run: (tend, input: InferActionInput<typeof projectThreadInput>, ctx) => within({ tend: tend as BacklogTend, ctx }, async () => readProjectThread(deskIoOf(await storeOf(), tend as BacklogTend), input.project, input.before, ctx.caller)),
      },
      [PROJECT_CLOSED_ACTION]: {
        description: "Read one project's closed tickets from the source, in the source's order, for a reader the desk admits.",
        input: projectDeskInput, access: "all",
        run: (tend, input: InferActionInput<typeof projectDeskInput>, ctx) => within({ tend: tend as BacklogTend, ctx }, async () => readClosedTickets(deskIoOf(await storeOf(), tend as BacklogTend), input.project, ctx.caller, ticketReadFor(ctx.caller, input.tickets as TicketRead))),
      },
      [PROJECT_LEAD_ACTION]: {
        description: "The person's words to a project's lead, as his own turn, and his alone: no agent asks it through Backlog; a resting lead wakes to hear them, and with none standing Backlog opens the project's one lead first. The lead reads the project, tells the sessions on it what changes their tickets, and leaves ticket notes; it starts nothing.",
        input: projectLeadInput, access: "user",
        run: (tend, input: InferActionInput<typeof projectLeadInput>, ctx) => within({ tend: tend as BacklogTend, ctx }, () => askLead(tend as BacklogTend, ctx, input)),
      },
      ask: redrawn(askVerbs.ask),
      answer: redrawn(askVerbs.answer),
    }),
  })
}
