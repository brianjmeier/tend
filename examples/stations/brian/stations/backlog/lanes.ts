
import { startWorker, type Lane as LaneOf, type LaneIo } from "./lib/lanes/lane"
import type { Execution } from "./lib/lanes/bridge"
import type { Filed } from "./lib/lanes/store"
import { stationFailed } from "./lib/lanes/station-trouble"
import { quietly } from "./lib/errors"
import type { SessionAsks } from "./asks"
import type { Ask } from "./lib/asks"
import { branchOf, buildBrief, specBrief, specReviewBrief } from "./briefs"
import { batchOf, buildShapeOf, shapeOf } from "./batching"
import { closingOf, type Closing } from "./closing"
import { reportRefusalOf } from "./report"
import { decisionOf, isRevisionDue, isSimpleTicket, nextRoundOf, reviewOf } from "./loop"
import { proposalOf, type Kept, type LaneName, type Outcome, type Proposal, type Report, type Session, type Spec, type SpecReview, type Subject, type SwitchName, type WornRef } from "./memory"
import { isNotQueued, hasNoBuilder, hasNoDraft, hasNoOpenQuestion, hasSession, isAllowedOrBuilding, isCaughtUp, isGone, isInNow, isListed, isMine, isNotBusy, isNotGivenUp, isNotParked, isNotStopping, isNotMuted, isUnblocked, specCommentOf, stampOf, stampWithComment } from "./rules"
import type { Settings } from "./settings"
import type { Filter, TicketSource } from "./sources/contract"
import type { Stacks } from "./stacks"
import type { Builds } from "./builds"
import type { OwedSpecs } from "./owed-specs"
import type { FiledAsTickets } from "./filed-as"
import { PR_REF_KIND, refsOnTicket } from "./lib/projects"
import { withChangeOpening, type Conditions } from "./lib/lanes/parking"


export type Builders = {
  /** The Worker session building under a handle: the batch Worker for a queued request, else the handle itself. */
  workerOf: (handle: string) => string
  delegate: (input: { ticket: string; goal: string; instruction: string | null; refs: WornRef[]; assignmentId: string; batch: { project: string } | null }) => Promise<Session>
}

export type RosterRead = { sessions: Session[]; unarchived: ReadonlyMap<string, string> }

export type Io = LaneIo<Report> & {
  settings: Settings
  /** This station's id: the desk a ticket's project ref opens. */
  station: string
  tickets: TicketSource
  filter: () => Filter
  asks: () => readonly Ask[]
  sessionAsks: () => SessionAsks
  conversations: () => ReadonlyMap<string, string>
  /** One roster read: the sessions the lanes hold, and the tickets whose
   *  spec worker could not be archived, with why. */
  rosterRead: () => Promise<RosterRead>
  builders: Builders
  /** Stop a worker's program, its conversation kept and revivable: nothing wakes it by itself. */
  rest: (session: Session) => Promise<void>
  stacks: Stacks
  builds: Builds
  owedSpecs: OwedSpecs
  filedAs: FiledAsTickets
  lead: { mail: (body: string, requestId: string) => Promise<void> }
  /** Whether what a parked ticket waits on has changed. */
  conditions: Conditions
  /** What the store does for a builder whose ticket closed under it. */
  closing: Record<Exclude<Closing, "none">, (subject: Subject) => Promise<void>>
}

/** The Io a station hands the store; the store adds `closing`. */
export type StationIo = Omit<Io, "closing">

export type Lane = LaneOf<Subject, Kept, Io, SwitchName, LaneName>

const refsOf = (subject: Subject, io: Io): WornRef[] => refsOnTicket(subject.ticket, io.station)

const assignmentIdOf = (execution: Execution): string => {
  if (execution.kind !== "assignment") throw new Error("Backlog work needs a captured assignment")
  return execution.assignment.id
}

const delegateBuilder: Lane["work"] = async (subject, io, _handoff, execution) => {
  const assignmentId = assignmentIdOf(execution)
  const shape = shapeOf(buildShapeOf(subject.ticket).value)
  const { goal, instruction } = buildBrief(subject, io.settings, shape)
  const opened = withChangeOpening(goal, subject.memory.parked?.lane === "start" ? subject.memory.parked : null, stampOf(subject))
  const session = await io.builders.delegate({ ticket: subject.ticket.id, goal: opened, instruction, refs: refsOf(subject, io), assignmentId, batch: batchOf(subject.ticket, shape) })
  const now = io.now()
  return { kind: "started", session: { ...session, running: true, startedAt: now, lastActiveAt: now }, stamp: stampOf(subject), relayed: null }
}

const unclaimed = [isNotMuted, isNotStopping, isNotBusy, hasNoBuilder, hasNoOpenQuestion, hasNoDraft]
const startable = [isListed, isInNow, isMine, isUnblocked]

export const specLane: Lane = {
  name: "spec",
  switch: "speccing",
  needsWorker: true,
  rebrief: null,
  hears: [],
  rules: [isCaughtUp, isListed, ...unclaimed, isNotParked("spec"), isNotGivenUp, isAllowedOrBuilding, isNotQueued],
  work: (subject, io, handoff, execution) => startWorker(subject, "spec", io, { brief: specBrief(subject, io.settings), instruction: subject.memory.instruction, stamp: stampOf(subject), branch: branchOf(subject, io.settings), handoff, refs: refsOf(subject, io) }),
}

const isSameRound = (subject: Subject, execution: Execution) => subject.memory.bindings["spec-review"]?.assignmentId === assignmentIdOf(execution)

const withNewReviewer = async (subject: Subject, io: Io, execution: Execution): Promise<Subject> => {
  const { "spec-review": previous, ...others } = subject.memory.sessions
  if (previous === undefined || isSameRound(subject, execution)) return subject
  await quietly(io.workers.retire(previous))
  return { ...subject, memory: { ...subject.memory, sessions: others } }
}

export const specReviewLane: Lane = {
  name: "spec-review",
  switch: "speccing",
  needsWorker: true,
  rebrief: null,
  hears: [],
  rules: [isCaughtUp, isListed, ...unclaimed, isNotGivenUp, isAllowedOrBuilding],
  work: async (subject, io, handoff, execution) => {
    const reviewer = await withNewReviewer(subject, io, execution)
    return startWorker(reviewer, "spec-review", io, { brief: specReviewBrief(reviewer), instruction: null, stamp: stampOf(reviewer), branch: branchOf(reviewer, io.settings), handoff, refs: refsOf(reviewer, io) })
  },
}

export const startLane: Lane = {
  name: "start",
  switch: "starting",
  needsWorker: false,
  rebrief: null,
  hears: [],
  ownsSessions: false,
  rules: [isCaughtUp, ...startable, ...unclaimed, isNotParked("start"), isNotGivenUp, isAllowedOrBuilding],
  work: delegateBuilder,
}

const cleanupLane: Lane = {
  name: "cleanup",
  switch: null,
  needsWorker: false,
  rebrief: null,
  hears: [],
  rules: [isGone, hasSession],
  work: async (subject, io) => {
    const closing = closingOf(subject).value
    if (closing !== "none") await io.closing[closing](subject)
    for (const session of [subject.memory.sessions.spec, subject.memory.sessions["spec-review"]]) {
      if (session !== undefined) await io.workers.retire(session)
    }
    return { kind: "retired", session: null }
  },
}

export const lanes: Lane[] = [specLane, specReviewLane, startLane, cleanupLane]

const questionsText = (questions: string[]) => ["The builder sent the ticket back to Spec with questions:", ...questions.map((question) => `- ${question}`)].join("\n")

export const proposalWaitsText = (id: string, standing: Proposal) => `A proposal (${standing.kind}) already waits on ${id}; a person posts or discards it first. End your turn and wait.`

const PR_NUMBER = /(\d+)$/
const isUrl = (text: string) => /^https?:\/\//.test(text)
const prRefNamed = (pr: string): WornRef | null => {
  const named = pr.trim()
  const match = PR_NUMBER.exec(named)
  if (match === null) return null
  return { kind: PR_REF_KIND, id: `#${match[1]}`, ...(isUrl(named) ? { url: named } : {}) }
}
const prRefsOf = (report: Extract<Report, { kind: "done" }>): WornRef[] => {
  const ref = report.pr === undefined ? null : prRefNamed(report.pr)
  return ref === null ? [] : [ref]
}

const landed = async (subject: Subject, spec: Spec, body: string, session: Session, stamp: string, io: Io, effectId: string, review: SpecReview | null): Promise<Outcome> => {
  const landing = { land: spec.land, why: spec.why, heldFor: [] }
  if (!spec.land) return { kind: "drafted", session, stamp, draft: { ...spec, body, by: "spec" }, kept: review, landing }
  const postedBody = specCommentOf(body, effectId, stamp)
  const commentId = await io.tickets.comment(subject.ticket.id, postedBody)
  return { kind: "handled", session, stamp: stampWithComment(subject, postedBody), sourceVersion: commentId, by: "spec", kept: review, landing }
}

const filedForReview = (subject: Subject, spec: Spec, session: Session, stamp: string): Outcome => {
  const previous = reviewOf(subject.memory)
  const findings = previous !== null && previous.verdict === "changes" ? previous.findings : []
  const kept: SpecReview = { kind: "spec-review", spec: { kind: "spec", body: spec.body, land: spec.land, why: spec.why }, round: nextRoundOf(subject), verdict: "pending", findings }
  return { kind: "handled", session, stamp, by: "spec-review", kept }
}

const reviewed = async (subject: Subject, report: Extract<Report, { kind: "reviewed" }>, session: Session, stamp: string, filed: Filed<LaneName> & { execution: Execution }, io: Io): Promise<Outcome> => {
  const review = reviewOf(subject.memory)
  if (review === null || review.verdict !== "pending") return stationFailed(session, stamp, "A spec review was filed for a spec that Tend no longer holds.")
  const decision = decisionOf(review, report)
  if (decision.kind === "changes") return { kind: "handled", session, stamp, by: "spec-review", kept: decision.kept }
  return landed(subject, decision.kept.spec, decision.body, session, stamp, io, `report:${subject.ticket.id}:${assignmentIdOf(filed.execution)}`, decision.kept)
}

export const settle = async (subject: Subject, report: Report, filed: Filed<LaneName> & { execution: Execution }, io: Io): Promise<Outcome> => {
  const session = { ...filed.session, running: false }
  const refusal = reportRefusalOf(filed.lane, report)
  const stamp = stampOf(subject)
  if (refusal !== null) return stationFailed(session, stamp, `The worker's report ${refusal}.`)
  switch (report.kind) {
    case "done":    return { kind: "handled", session, stamp, by: "start", refs: prRefsOf(report), landing: { land: true, why: report.why, heldFor: [] } }
    case "ready":   return { kind: "handled", session, stamp, by: "start", landing: { land: false, why: report.why, heldFor: [] } }
    case "nothing": return isRevisionDue(subject) ? { kind: "failed", session, stamp, why: "it filed nothing while a spec review's findings stood" } : { kind: "handled", session, stamp, by: filed.lane }
    case "failed":  return { kind: "failed", session, stamp, why: report.reason }
    case "blocked": return { kind: "parked", session, stamp, assignmentId: assignmentIdOf(filed.execution), waitsOn: report.waitsOn, reason: report.reason }
    case "unclear": return { kind: "cleared", session, clears: "spec", instruction: { text: questionsText(report.questions), by: "station" } }
    case "spec": {
      const standing = proposalOf(subject.memory.draft)
      if (standing !== null) {
        await io.workers.send(session, proposalWaitsText(subject.ticket.id, standing), ["brief"], `proposal-waits-${session.id}-${session.startedAt}`)
        return { kind: "acted" }
      }
      if (isRevisionDue(subject) || !isSimpleTicket(subject)) return filedForReview(subject, report, session, stamp)
      return landed(subject, report, report.body, session, stamp, io, `report:${subject.ticket.id}:${assignmentIdOf(filed.execution)}`, null)
    }
    case "reviewed": return reviewed(subject, report, session, stamp, filed, io)
  }
}
