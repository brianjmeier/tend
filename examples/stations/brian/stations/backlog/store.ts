
import { withAsks } from "./asks"
import { withConversations } from "./conversation"
import { lanes, settle, type Io, type StationIo } from "./lanes"
import { asSeenBy, doesOwnSessions, fresh, pressed, type Said } from "./lib/lanes/lane"
import { quietly } from "./lib/errors"
import { generationOf, type Ledger } from "./lib/rules-engine"
import { PR_REF_KIND } from "./lib/projects"
import { givenUpAt, hasLaneGivenUp, isUnresolvedEffect, manualEffectId, NOTHING_CHANGED, sessionsOf, untroubled, without, type Failure } from "./lib/lanes/memory"
import { stuckToLead, type StationOfTrouble, type StuckSubject } from "./lib/lanes/station-trouble"
import { makeLaneStore, UNCERTAIN_WORD, type SettleTarget, type Acting, type Effect, type Settling, type Source } from "./lib/lanes/store"
import { UNWATCHED } from "./lib/tick-watch"
import { EMPTY_MEMORY, NO_URL, presses, proposalOf, STATE, SWITCHES, type Kept, type LaneName, type Memory, type Proposal, type Report, type Session, type Subject, type SwitchName } from "./memory"
import { assignmentFor, evaluateWork, factsOf, reportIdentityOf, routeOf, ticketRouteOf } from "./policy"
import { reminderOf, reportRefusalOf } from "./report"
import { decisionOf, isInLoop, reviewOf } from "./loop"
import { hasGivenUp, isNow, matchingSpecCommentOf, specBeforeOf, specBodyOf, specCommentOf, stampOf, stampThrough, stampWithComment } from "./rules"
import { TicketNotFound, type Draft, type Patch, type Ticket } from "./sources/contract"
import type { StackInput, Stacked } from "./stacks"
import type { Builds, BuildSetter } from "./builds"
import type { OwedSpecs } from "./owed-specs"
import type { FiledAsTickets } from "./filed-as"
import { buildShapeOf } from "./batching"
import { candidateOf, isCollectable } from "./follow-up-queue"
import { asStarted, drawnRowOf, type DeskFacts, type Row } from "./view"

export const BACKLOG_SETTLE: SettleTarget = { station: "backlog", keyField: "id" }

const fingerprintOf = (subjects: Subject[]) =>
  subjects.map((s) => `${s.ticket.id}@${stampOf(s)}:${s.ticket.status}:${s.ticket.priority}:${s.ticket.parent}:${s.ticket.blockedBy.join("+")}`).join(" ")

const goneTicket = (id: string, before: Ticket | undefined): Ticket =>
  ({ ...(before ?? { id, title: id, body: "", text: "", url: null, project: null, parent: null, priority: "none", status: "backlog", state: "", cycle: null, estimate: null, labels: [], sortOrder: 0, blockedBy: [], assignee: null, updatedAt: "", duplicateOf: null }), isGone: true })

const withMemories = (tickets: Ticket[], memories: Map<string, Memory>): Subject[] =>
  tickets.map((ticket) => ({ ticket, memory: memories.get(ticket.id) ?? EMPTY_MEMORY }))

const withStacks = (subjects: Subject[], stacks: ReadonlyMap<string, readonly Stacked[]>): Subject[] =>
  subjects.map((subject) => {
    const { stacked: _, ...rest } = subject
    const standing = stacks.get(subject.ticket.id)
    return standing === undefined ? rest : { ...rest, stacked: standing }
  })

const withBuild = (builds: Builds) => (subject: Subject): Subject => {
  const { buildsOnceSpecced: _, ...rest } = subject
  return builds.has(subject.ticket.id) ? { ...rest, buildsOnceSpecced: true } : rest
}
const withBuilds = (subjects: Subject[], builds: Builds): Subject[] => subjects.map(withBuild(builds))

const withOwedSpec = (owed: OwedSpecs) => (subject: Subject): Subject => {
  const { specStalled: _, ...rest } = subject
  const stalled = owed.stalledOf(subject.ticket.id)
  return stalled === null ? rest : { ...rest, specStalled: stalled }
}
const withOwedSpecs = (subjects: Subject[], owed: OwedSpecs): Subject[] => subjects.map(withOwedSpec(owed))

const withFiledAs = (filed: FiledAsTickets) => (subject: Subject): Subject => {
  const { filedAs: _, ...rest } = subject
  const filedAs = filed.of(subject.ticket.id)
  return filedAs === null ? rest : { ...rest, filedAs }
}

/** Whether the follow-up queue builds this ticket (a collecting ticket, or a follow-up it will collect), decided once here so the spec lane's rule reads a plain fact. */
const withQueued = (subject: Subject): Subject => {
  const { queued: _, ...rest } = subject
  const route = buildShapeOf(subject.ticket).value
  return route === "queue" || (route === "collect" && isCollectable(candidateOf(rest))) ? { ...rest, queued: true } : rest
}

export const LANE_DRAFT = "draft"
export const NOT_FOUND_READS = 3

export const FILED_AFTER_GIVE_UP = "filed after the station gave up"

const lateReportText = (report: Report): string => {
  switch (report.kind) {
    case "spec":     return report.body
    case "reviewed": return [`Spec review: ${report.verdict} · ${report.why}`, ...report.findings.map((finding) => `- ${finding}`)].join("\n")
    case "done":     return [`Done · ${report.summary}`, report.pr ?? "", report.why].filter((line) => line !== "").join("\n")
    case "ready":    return `Ready on ${report.branch} · ${report.summary}\n${report.why}`
    case "nothing":  return `Nothing to do · ${report.reason}`
    case "failed":   return `Failed · ${report.reason}`
    case "blocked":  return `Blocked · ${report.reason}`
    case "unclear":  return ["Unclear:", ...report.questions.map((question) => `- ${question}`)].join("\n")
  }
}

const isLimitGiveUpFromBefore = (failure: Failure): boolean => !failure.limitsKnown && failure.by === "worker" && failure.why === NOTHING_CHANGED

const over = <T extends object>(base: T, changes: Partial<T>): T => Object.create(base, Object.getOwnPropertyDescriptors(changes)) as T

export type Store = ReturnType<typeof makeStore>

const onTicket = <T>(id: string, reopenRoute: string | null, effect: Omit<Effect<Io, Memory, T>, "scope" | "reopenRoute">): Effect<Io, Memory, T> => ({ ...effect, scope: id, reopenRoute })

const postSpec = (subject: Subject, body: string, before: string, reopenRoute: string | null) => onTicket<{ commentId: string; stamp: string }>(subject.ticket.id, reopenRoute, {
  intent: (effectId) => ({ kind: "backlog-spec-comment", payload: specCommentOf(body, effectId, before) }),
  run: async (io, effectId) => ({ commentId: await io.tickets.comment(subject.ticket.id, specCommentOf(body, effectId, before)), stamp: stampWithComment(subject, specCommentOf(body, effectId, before)) }),
  then: (memory, posted) => ({ ...presses.postDone(memory, posted.stamp, "spec"), handledSources: { ...memory.handledSources, spec: posted.commentId } }),
  credit: "complete",
})

const kept = (subject: Subject, reopenRoute: string | null) => onTicket<string>(subject.ticket.id, reopenRoute, {
  intent: () => ({ kind: "backlog-spec-kept", payload: subject.ticket.id }),
  run: async () => stampOf(subject),
  then: (memory, stamp) => presses.postDone(memory, stamp, "spec"),
  credit: "complete",
})

const startStatus = (id: string, reopenRoute: string | null) => onTicket<void>(id, reopenRoute, {
  intent: () => ({ kind: "backlog-start-status", payload: "inProgress" }),
  run: (io) => io.tickets.update(id, { status: "inProgress" }),
  then: (memory) => memory,
  credit: "confirm",
})

const STATION: StationOfTrouble = { name: "Backlog", verb: "wrote", place: "the ticket" }

const stuckTicket = (subject: Subject): StuckSubject => ({
  key: subject.ticket.id, whole: "ticket", label: subject.ticket.id, title: subject.ticket.title,
  inspect: { verb: "inspectTicket", input: `id: "${subject.ticket.id}"` }, stopped: "on this ticket as it stands", extra: [],
})

const CARRIED = "carried:"
const NO_ASSIGNMENT = "No current Backlog assignment belongs to this session."

type Carried = { worker: string; session: Session; into: string; olds: string[]; said: string | null; pr: string | null }
const joined = (ids: readonly string[]) => ids.join(", ")
const squashedWords = ({ into, olds, said }: Carried): string =>
  `${joined(olds)} ${olds.length === 1 ? "was" : "were"} squashed into ${into}${said === null ? "" : ` ("${said}")`}. Keep your branch and PR; file your reports on ${into}: what you built so far, and carry on with ${into}'s other items if they're yours to do.`
const carriedNote = ({ worker, into, olds, pr }: Carried): string =>
  `${joined(olds)} ${olds.length === 1 ? "was" : "were"} squashed into ${into}. The Worker building ${olds.length === 1 ? "it" : "them"} (${worker}) carries their work here with its branch and PR${pr === null ? "" : ` ${pr}`}, so ${into} needs no second builder.`
const closedRefusal = (ticket: string) => `${ticket} was closed while you built it, so Backlog takes no report on it. Stop, and say what you built in your reply.`

export const makeStore = (outer: StationIo) => {
  let unarchived: ReadonlyMap<string, string> = new Map()
  const roster = async () => {
    const read = await outer.rosterRead()
    unarchived = read.unarchived
    return read.sessions
  }
  const carries = new Map<string, Carried>()
  const builderMail = (session: Session, words: string, requestId: string) =>
    io.workers.send({ ...session, id: io.builders.workerOf(session.handle ?? session.id) }, words, ["brief"], requestId)
  const tellClosed = async (subject: Subject) => {
    const session = subject.memory.sessions.start
    if (session === undefined) return
    const { id, status, state } = subject.ticket
    const closed = status === "done" ? `closed (${state})` : `removed from ${io.tickets.name}`
    try { await builderMail(session, `${id} was ${closed} while you built it, so its report has nowhere to go. Stop, and say what you built in your reply.`, `closed-${id}`) }
    catch (error) { io.warn(`could not tell ${session.id} that ${id} closed under it: ${error instanceof Error ? error.message : String(error)}`) }
  }
  const carryBuilder = async (subject: Subject) => {
    const { id: from, duplicateOf } = subject.ticket
    if (duplicateOf === null) return
    const into = duplicateOf.of
    const route = ticketRouteOf(into, "start")
    const owesStart = (engine: Ledger) => !engine.receipts.some((receipt) => receipt.route === route && receipt.generation === generationOf(engine, route) && receipt.id === `start:${into}`)
    let moved: Awaited<ReturnType<typeof core.carry>>
    try { moved = await core.carry(from, "start", into, { route, scope: into, ids: (engine) => [...(owesStart(engine) ? [`start:${into}`] : []), `${CARRIED}${from}`] }) }
    catch (error) {
      io.warn(`could not carry ${from}'s builder onto ${into}: ${error instanceof Error ? error.message : String(error)}`)
      await tellClosed(subject)
      return
    }
    if (moved === null) return
    const worker = io.builders.workerOf(moved.session.handle ?? moved.session.id)
    const key = `${worker}>${into}`
    const standing = carries.get(key)
    const pr = subject.memory.refs.find((ref) => ref.kind === PR_REF_KIND)?.id ?? null
    carries.set(key, standing === undefined ? { worker, session: moved.holder, into, olds: [from], said: duplicateOf.said, pr } : { ...standing, olds: [...standing.olds, from], pr: standing.pr ?? pr })
  }
  const tellCarried = async () => {
    const told = [...carries.values()]
    carries.clear()
    for (const carried of told) {
      const requestId = `carried-${carried.into}-${carried.olds.join("-")}`
      try { await builderMail(carried.session, squashedWords(carried), requestId) }
      catch (error) { io.warn(`could not tell ${carried.worker} that ${joined(carried.olds)} were squashed into ${carried.into}: ${error instanceof Error ? error.message : String(error)}`) }
      try { await io.tickets.comment(carried.into, carriedNote(carried)) }
      catch (error) { io.warn(`could not note on ${carried.into} that ${carried.worker} carries ${joined(carried.olds)}: ${error instanceof Error ? error.message : String(error)}`) }
    }
  }
  const stamped = (acting: Acting<string>): Io => ({ ...outer, roster, closing: { carry: carryBuilder, tell: tellClosed }, tickets: over(outer.tickets, { comment: acting(outer.tickets.comment), update: acting(outer.tickets.update) }) })

  const notFound = new Map<string, number>()
  const unread = (id: string, error: unknown): Ticket[] => {
    const before = core.subjectOf(id)?.ticket
    const misses = (notFound.get(id) ?? 0) + (error instanceof TicketNotFound ? 1 : 0)
    notFound.set(id, misses)
    if (misses >= NOT_FOUND_READS) return [goneTicket(id, before)]
    return before === undefined ? [] : [before]
  }
  const readOutside = async (id: string): Promise<Ticket[]> => {
    try {
      const ticket = await io.tickets.read(id)
      notFound.delete(id)
      return [{ ...ticket, id, isGone: ticket.id !== id || ticket.isGone || ticket.status === "done" }]
    } catch (error) {
      return unread(id, error)
    }
  }
  const heldOutside = (tickets: readonly Ticket[]): string[] => {
    const inFilter = new Set(tickets.map((ticket) => ticket.id))
    const withSessions = [...core.read().memories].filter(([, memory]) => sessionsOf(memory).length > 0).map(([id]) => id)
    return [...new Set([...io.builds.all().map((build) => build.ticket), ...io.owedSpecs.tickets(), ...withSessions])].filter((id) => !inFilter.has(id))
  }
  const source: Source<Ticket, Subject, Kept, LaneName, string> = {
    read: async () => {
      const tickets = await io.tickets.list(io.filter())
      const outside = await Promise.all(heldOutside(tickets).map(readOutside))
      return [...tickets, ...outside.flat()]
    },
    build: (tickets, memories) => withOwedSpecs(withBuilds(withStacks(withConversations(withAsks(withMemories(tickets, memories), io.sessionAsks()), io.conversations()), io.stacks.all()), io.builds), io.owedSpecs).map(withFiledAs(io.filedAs)).map(withQueued),
    keyOf: (s) => s.ticket.id,
    stampOf,
    ghost: (id, before, memory) => ({ ticket: goneTicket(id, before?.ticket), memory }),
    fingerprint: fingerprintOf,
    progressOf: (subject) => fingerprintOf([subject]),
    label: (id) => id,
  }

  const core = makeLaneStore<Ticket, Subject, Kept, LaneName, SwitchName, string, Report, Io>({
    io: stamped, source, lanes, switches: SWITCHES, state: STATE,
    ledger: { station: "backlog", subjectOf: (s) => ({ id: s.ticket.id, url: s.ticket.url ?? NO_URL, title: s.ticket.title }), records: () => true },
    settleCall: BACKLOG_SETTLE,
    settle, reminder: (subject, lane) => reminderOf(subject.ticket.id, lane), handoff: fresh(), pace: { afterAct: "read" }, watch: UNWATCHED,
    accounting: {
      kind: "obligations",
      assignment: (subject, lane, engine, use) => assignmentFor(use === "effect" ? pressed(subject) : subject, lane, engine, outer.settings.me),
      reportIdentity: reportIdentityOf,
      outcome: (subject, outcome, assignment) => {
        if (outcome.kind === "cleared" && assignment.route === routeOf(subject, "start")) return { kind: "reopen", routes: [routeOf(subject, "spec"), routeOf(subject, "start")], nextLane: "spec" }
        if (outcome.kind === "handled" && assignment.route === routeOf(subject, "start") && outcome.landing?.land === false) return { kind: "retain", phase: "ready" }
        if (outcome.kind === "handled" || (outcome.kind === "started" && assignment.route === routeOf(subject, "start"))) return { kind: "complete", scope: assignment.scope }
        if (outcome.kind === "drafted" && assignment.route === routeOf(subject, "spec-review")) return { kind: "complete", scope: assignment.scope }
        if (outcome.kind === "drafted") return { kind: "retain", phase: "drafted" }
        if (outcome.kind === "failed" && assignment.route === routeOf(subject, "start") && subject.buildsOnceSpecced === true) return { kind: "redo" }
        return { kind: "none" }
      },
    },
    conditions: outer.conditions,
    onStuck: stuckToLead(STATION, stuckTicket),
    onGiveUp: async (subject, lane, outcome, io) => {
      const session = outcome.kind === "failed" && outcome.session !== null ? outcome.session : subject.memory.sessions[lane]
      if (session !== undefined && lanes.some((owned) => owned.name === lane && doesOwnSessions(owned))) await quietly(io.rest(session))
    },
  })
  const io = core.io

  const listed = (): Subject[] => core.read().subjects.filter((s) => !s.ticket.isGone)
  const withUnarchived = (unarchived: ReadonlyMap<string, string>): Subject[] => {
    const shown = listed()
    const gone = [...unarchived.keys()].filter((id) => !shown.some((s) => s.ticket.id === id)).map((id) => core.subjectOf(id) ?? { ticket: goneTicket(id, undefined), memory: EMPTY_MEMORY })
    return [...shown, ...gone].map((s) => {
      const why = unarchived.get(s.ticket.id)
      return why === undefined ? s : { ...s, unarchived: why }
    })
  }
  const rows = (): (Row & DeskFacts)[] => withUnarchived(unarchived).map((s) => drawnRowOf(s, io.settings.me, io.now(), core.read().engine))

  const update = async (id: string, patch: Patch) => {
    await io.tickets.update(id, patch)
    const { project, ...known } = patch
    core.amend(id, (s) => ({ ...s, ticket: { ...s.ticket, ...known, ...(project === null ? { project: null } : {}) } }))
    if (project !== undefined && project !== null) core.quicken()
  }

  const create = async (ticket: Draft): Promise<string> => {
    const id = await io.tickets.create(ticket)
    core.quicken()
    return id
  }

  const specSubject = async (id: string): Promise<Subject> => {
    const standing = core.subjectOf(id)
    if (standing !== undefined) return standing
    await core.refresh()
    const refreshed = core.subjectOf(id)
    if (refreshed === undefined) throw new Error(`${id} is no longer on the board.`)
    return refreshed
  }

  const respecRouteOf = (subject: Subject): string | null => factsOf(subject, core.read().engine, io.settings.me).isSpecced ? routeOf(subject, "spec") : null

  const specced = async (id: string, body: string) => {
    const subject = await specSubject(id)
    await core.effect(id, "spec", postSpec(subject, body, stampOf(subject), respecRouteOf(subject)))
  }

  const APPLY: { [K in Proposal["kind"]]: (id: string, proposal: Extract<Proposal, { kind: K }>) => Promise<void> } = {
    spec: (id, proposal) => specced(id, proposal.body),
    comment: async (_id, proposal) => { await io.tickets.comment(proposal.id, proposal.text) },
    create: async (_id, proposal) => { for (const ticket of proposal.tickets) await create(ticket) },
    update: async (_id, proposal) => { await update(proposal.id, proposal.patch) },
  }

  const tellProposer = async (id: string, draft: Pick<Proposal, "kind" | "by">, words: string) => {
    const session = draft.by === undefined || draft.kind === "spec" || !lanes.some((lane) => lane.name === draft.by && doesOwnSessions(lane)) ? undefined : core.memoryOf(id).sessions[draft.by]
    if (session !== undefined) await io.workers.send(session, words, ["brief"], `proposer-${session.id}-${session.startedAt}`)
  }

  const restack = (id: string) => core.amend(id, (s) => ({ ...s, stacked: io.stacks.of(id) }))
  const isLaneDraft = (id: string, which: string | null): boolean => which === LANE_DRAFT || (which === null && core.memoryOf(id).draft !== null)
  const stackedNamed = (id: string, which: string | null): Stacked => {
    const waiting = io.stacks.of(id)
    const named = which === null ? waiting[0] : waiting.find((each) => each.stackId === which)
    if (named === undefined) throw new Error(`${id} has nothing to post or discard by that name`)
    return named
  }

  const whyNotStart = (subject: Subject) => evaluateWork(pressed(asStarted(subject)), "start", core.read().engine, io.settings.me).checks.filter((check) => !check.passed && !check.doesWait).map((check) => check.reason)
  const explain = (id: string) => {
    const subject = core.subjectOf(id)
    if (subject === undefined) throw new Error(`${id} is no longer on the board.`)
    const { switches, engine } = core.read()
    return {
      spec: evaluateWork(asSeenBy<Subject, Kept, LaneName>(subject, "spec", switches.speccing), "spec", engine, io.settings.me),
      start: evaluateWork(asSeenBy<Subject, Kept, LaneName>(subject, "start", switches.starting), "start", engine, io.settings.me),
    }
  }

  /** The ticket a session's work was carried into, and the squashed ticket it came from. */
  const carriedInto = (sessionId: string): { from: string; into: string } | null => {
    const last = core.lastAssignmentOf(sessionId)
    const assignment = last === null ? undefined : core.read().engine.assignments.find((entry) => entry.id === last.assignmentId)
    const from = assignment?.ids.find((id) => id.startsWith(CARRIED))
    return assignment === undefined || from === undefined ? null : { from: from.slice(CARRIED.length), into: assignment.scope }
  }
  /** The session a report is filed as: a squashed ticket's builder reports as the session its ticket was carried to. */
  const reportingSession = (sessionId: string): string => {
    const carried = carriedInto(sessionId)
    if (carried === null || core.sessionOwnerOf(sessionId) !== null) return sessionId
    return core.memoryOf(carried.into).bindings.start?.sessionId ?? sessionId
  }
  /** A ticket and the squashed tickets carried into it, any of which a batch Worker may name for a report on it. */
  const reportTicketsOf = (ticket: string): string[] => {
    const named = ticket.toUpperCase()
    const route = ticketRouteOf(named, "start")
    const carried = core.read().engine.assignments.filter((assignment) => assignment.route === route).flatMap((assignment) => assignment.ids.filter((id) => id.startsWith(CARRIED)).map((id) => id.slice(CARRIED.length)))
    return [named, ...carried]
  }
  const closedUnder = (sessionId: string): string | null => {
    const last = core.lastAssignmentOf(sessionId)
    if (last === null || last.lane !== "start") return null
    const subject = core.subjectOf(last.key)
    return subject === undefined || subject.ticket.isGone ? last.key : null
  }

  const validateReport = (sessionId: string, filed: Report): Report => {
    const current = core.assignmentOfSession(sessionId)
    if (current === null) {
      const closed = closedUnder(sessionId)
      throw new Error(closed === null ? NO_ASSIGNMENT : closedRefusal(closed))
    }
    const report: Report = { ...filed, assignmentId: current.assignmentId }
    const owning = core.reportOfSession(sessionId, report)
    if (owning.kind === "unknown") throw new Error(NO_ASSIGNMENT)
    if (owning.kind === "held") throw new Error("Backlog has not read this item since it started, so this report cannot be admitted yet.")
    const refusal = reportRefusalOf(owning.lane, report)
    if (refusal !== null) throw new Error(refusal)
    if (owning.admission.kind !== "accepted") throw new Error(`This report cannot complete the session's current assignment (${owning.admission.kind}).`)
    return report
  }

  const uncertainClaim = (id: string) => {
    const claims = Object.entries(core.memoryOf(id).uncertainEffects).filter(([, effect]) => isUnresolvedEffect(effect))
    const only = claims.length === 1 ? claims[0]! : null
    return only !== null && only[1].status === "uncertain" ? { key: only[0], claim: only[1] } : null
  }
  const verifiable = (id: string) => (core.isOccupied(id) ? null : uncertainClaim(id))

  const verify = async (id: string): Promise<void> => {
    const subject = core.subjectOf(id)
    const found = verifiable(id)
    if (subject === undefined || found === null) return
    const { key, claim } = found
    const memory = core.memoryOf(id)
    if (claim.kind === "manual" && claim.lane === "start") {
      const ticket = await io.tickets.read(id)
      if (verifiable(id) === null) return
      const effectId = manualEffectId(key)
      if (ticket.id !== id || ticket.isGone || ticket.status !== "inProgress") {
        await core.retract(id, "start", effectId)
        return
      }
      await core.settle(id, "start", effectId, startStatus(id, null), { kind: "verified", result: undefined })
      core.amend(id, (current) => ({ ...current, ticket }))
      await core.actions.press(id, "start")
      return
    }
    if (claim.kind === "manual" && claim.lane === "spec") {
      const before = claim.intent === null ? null : specBeforeOf(claim.intent.payload)
      if (claim.intent === null || before === null) throw new Error("the interrupted spec has no verifiable comment identity.")
      const effectId = manualEffectId(key)
      const posted = postSpec(subject, specBodyOf(claim.intent.payload), before, null)
      const ticket = await io.tickets.read(id)
      if (verifiable(id) === null) return
      const comment = ticket.id === id && !ticket.isGone ? matchingSpecCommentOf(ticket, effectId) : null
      if (comment === null || comment.body !== posted.intent(effectId).payload) await core.retract(id, "spec", effectId)
      else await core.settle(id, "spec", effectId, posted, { kind: "verified", result: { commentId: comment.id, stamp: stampThrough(ticket, ticket.comments!.indexOf(comment) + 1) } })
      core.quicken()
      return
    }
    if (claim.kind === "report") {
      const session = memory.sessions[claim.lane]
      const pending = session === undefined ? null : await io.reports.peek?.(session)
      if (session === undefined || pending?.id !== key || reportRefusalOf(claim.lane, pending.report) !== null || claim.assignmentId === null || pending.report.assignmentId !== claim.assignmentId) throw new Error("the interrupted report no longer matches its worker.")
      if (claim.lane === "spec" && pending.report.kind === "spec" && pending.report.land) {
        const ticket = await io.tickets.read(id)
        if (verifiable(id) === null) return
        const effectId = `report:${id}:${claim.assignmentId}`
        const comment = ticket.id === id && !ticket.isGone ? matchingSpecCommentOf(ticket, effectId) : null
        if (comment === null || !comment.body.startsWith(`${pending.report.body}\n\n`)) await core.reconcileReport(id, "spec", key, { kind: "retry-if-uncertain" })
        else {
          const index = ticket.comments!.findIndex((entry) => entry.id === comment.id)
          await core.reconcileReport(id, "spec", key, { kind: "settled", outcome: { kind: "handled", session: { ...session, running: false }, stamp: stampThrough(ticket, index + 1), sourceVersion: comment.id, by: "spec", landing: { land: true, why: pending.report.why, heldFor: [] } } })
        }
        core.quicken()
        return
      }
      const review = reviewOf(memory)
      const decision = claim.lane === "spec-review" && pending.report.kind === "reviewed" && review !== null ? decisionOf(review, pending.report) : null
      if (decision !== null && decision.kind === "lands" && decision.kept.spec.land) {
        const ticket = await io.tickets.read(id)
        if (verifiable(id) === null) return
        const effectId = `report:${id}:${claim.assignmentId}`
        const comment = ticket.id === id && !ticket.isGone ? matchingSpecCommentOf(ticket, effectId) : null
        if (comment === null || !comment.body.startsWith(`${decision.body}\n\n`)) await core.reconcileReport(id, "spec-review", key, { kind: "retry-if-uncertain" })
        else {
          const index = ticket.comments!.findIndex((entry) => entry.id === comment.id)
          await core.reconcileReport(id, "spec-review", key, { kind: "settled", outcome: { kind: "handled", session: { ...session, running: false }, stamp: stampThrough(ticket, index + 1), sourceVersion: comment.id, by: "spec", kept: decision.kept, landing: { land: true, why: decision.kept.spec.why, heldFor: [] } } })
        }
        core.quicken()
        return
      }
      await core.reconcileReport(id, claim.lane, key, { kind: "retry-if-uncertain" })
      core.quicken()
      return
    }
    throw new Error("the interrupted outcome cannot be verified from its source.")
  }

  const CHECK_FAILED = "Tend could not check whether this write reached the ticket source: "
  const isCheckNote = (note: string | null | undefined): boolean => note !== null && note !== undefined && note.startsWith(CHECK_FAILED)
  const noteCheckFailed = async (id: string, why: string): Promise<void> => {
    const current = core.memoryOf(id).actionError ?? null
    const note = `${CHECK_FAILED}${why}`
    if (current !== note && (current === null || current === UNCERTAIN_WORD || isCheckNote(current))) await core.update(id, (memory) => ({ ...memory, actionError: note }))
  }
  const clearStaleChecks = async (): Promise<void> => {
    for (const [id, memory] of core.read().memories) {
      if (isCheckNote(memory.actionError) && uncertainClaim(id) === null) await core.update(id, (current) => (isCheckNote(current.actionError) ? { ...current, actionError: null } : current))
    }
  }

  const verifyInterrupted = async () => {
    for (const id of [...core.read().memories.keys()].filter((each) => verifiable(each) !== null)) {
      try { await verify(id) }
      catch (error) {
        if (uncertainClaim(id) !== null) await noteCheckFailed(id, error instanceof Error ? error.message : String(error))
      }
    }
    await clearStaleChecks()
  }

  const clearLimitGiveUps = async () => {
    for (const subject of core.read().subjects) {
      const cleared = givenUpAt(subject.memory, stampOf(subject)).filter(([, failure]) => isLimitGiveUpFromBefore(failure)).map(([lane]) => lane)
      if (cleared.length > 0) await core.update(subject.ticket.id, (memory) => cleared.reduce((kept, lane) => untroubled(untroubled({ ...kept, failures: without(kept.failures, lane) }, "worker", lane), "report", lane), memory))
    }
  }

  const keepLateReport = async (sessionId: string, report: Report): Promise<boolean> => {
    const owner = core.sessionOwnerOf(sessionId)
    const subject = owner === null ? undefined : core.subjectOf(owner.key)
    if (owner === null || subject === undefined || !hasLaneGivenUp(subject.memory, stampOf(subject), owner.lane)) return false
    await io.stacks.add(owner.key, { kind: "comment", id: owner.key, text: lateReportText(report), why: FILED_AFTER_GIVE_UP, by: owner.lane })
    restack(owner.key)
    return true
  }

  const tick = async () => {
    await clearLimitGiveUps()
    await core.tick()
    await tellCarried()
    await verifyInterrupted()
  }

  const actions = {
    spec:    async (id: string, said: Said | null = null) => {
      const subject = core.subjectOf(id)
      if (subject === undefined) throw new Error(`${id} is no longer on the board.`)
      if (isInLoop(subject) && !hasGivenUp(subject)) throw new Error(`${id} is under spec review; wait for it to land.`)
      await core.update(id, (memory) => ({ ...memory, kept: null }))
      return core.actions.press(id, "spec", said, { undoes: true, reopen: {
        route: routeOf(subject, "spec"),
        relay: async (session, words, assignment, io) => {
          await io.workers.relay(session, words)
        },
      } })
    },
    start:   async (id: string, said: Said | null = null) => {
      const subject = core.subjectOf(id)
      if (subject === undefined) throw new Error(`${id} is no longer on the board.`)
      const refused = whyNotStart(subject)
      if (refused.length > 0) throw new Error(`Cannot start ${id}: ${refused.join(", ")}.`)
      if (!isNow(subject.ticket.status)) {
        await core.effect(id, "start", startStatus(id, assignmentFor(pressed(subject), "start", core.read().engine, io.settings.me) === null ? routeOf(subject, "start") : null))
        core.amend(id, (current) => ({ ...current, ticket: { ...current.ticket, status: "inProgress" } }))
      }
      return core.actions.press(id, "start", said)
    },
    open:    (id: string) => core.actions.tell(id, "start", "Open the pull request."),
    keep:    async (id: string) => {
      const subject = await specSubject(id)
      await core.effect(id, "spec", kept(subject, respecRouteOf(subject)))
    },
    answer:  core.actions.answer,
    notNow:  (id: string) => core.actions.mute(id, "*"),
    buildOnceSpecced: async (id: string, isOn: boolean, by: BuildSetter) => {
      if (isOn) await io.builds.add(id, by)
      else await io.builds.remove([id])
      core.amend(id, withBuild(io.builds))
    },
    retrySpec: async (id: string) => {
      await io.owedSpecs.retry(id)
      core.amend(id, withOwedSpec(io.owedSpecs))
    },
    unmute:  core.actions.unmute,
    stop:    core.actions.stop,
    propose: async (id: string, proposal: StackInput): Promise<Stacked> => {
      if (core.subjectOf(id) === undefined) throw new Error(`${id} is no longer on the board.`)
      const stacked = await io.stacks.add(id, proposal)
      restack(id)
      return stacked
    },
    post:    async (id: string, which: string | null = null) => {
      const draft = proposalOf(core.memoryOf(id).draft)
      if (isLaneDraft(id, which)) {
        if (draft === null) throw new Error(`${id} has nothing to post`)
        await (APPLY[draft.kind] as (id: string, proposal: Proposal) => Promise<void>)(id, draft)
        if (draft.kind !== "spec") await core.actions.discard(id)
        await tellProposer(id, draft, `A person posted your ${draft.kind} on ${id}; it is on ${io.tickets.name} now.`)
        return
      }
      const stacked = stackedNamed(id, which)
      await (APPLY[stacked.kind] as (id: string, proposal: Proposal) => Promise<void>)(id, stacked)
      await io.stacks.take(id, stacked.stackId)
      restack(id)
      await tellProposer(id, stacked, `A person posted your ${stacked.kind} on ${id}; it is on ${io.tickets.name} now.`)
    },
    discard: async (id: string, which: string | null = null) => {
      const draft = proposalOf(core.memoryOf(id).draft)
      if (isLaneDraft(id, which)) {
        await core.actions.discard(id)
        if (draft !== null) await tellProposer(id, draft, `A person discarded your ${draft.kind} on ${id}.`)
        return
      }
      const stacked = stackedNamed(id, which)
      await io.stacks.take(id, stacked.stackId)
      restack(id)
      await tellProposer(id, stacked, `A person discarded your ${stacked.kind} on ${id}.`)
    },
    update,
    create,
    specced,
    adopt:   (id: string, lane: LaneName, session: Session) => core.actions.adopt(id, lane, session),
    settleEffect: (id: string, lane: string, settling: Settling) => core.settleEffect(id, lane, settling),
    setSwitch: core.actions.setSwitch,
  }

  const isFinished = (ticket: string) => {
    const subject = core.subjectOf(ticket)
    if (subject === undefined) return false
    return subject.ticket.isGone || subject.ticket.status === "done"
  }
  const pruneIntents = async () => {
    await io.builds.remove(io.builds.all().map((build) => build.ticket).filter(isFinished))
    await io.owedSpecs.remove(io.owedSpecs.tickets().filter(isFinished))
    await io.filedAs.remove(io.filedAs.tickets().filter(isFinished))
  }

  return { io, read: core.read, rows, listed, pruneIntents, isFinished, factsOf: (subject: Subject) => factsOf(subject, core.read().engine, io.settings.me), subjectOf: core.subjectOf, memoryOf: core.memoryOf, explain, validateReport, reportingSession, reportTicketsOf, carriedInto, keepLateReport, load: core.load, refresh: core.refresh, quicken: core.quicken, tick, restingUntil: core.restingUntil, actions }
}
