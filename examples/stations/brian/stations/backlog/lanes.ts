
import { startWorker, type Lane as LaneOf, type LaneIo } from "./lib/lanes/lane"
import type { Execution } from "./lib/lanes/bridge"
import type { Filed } from "./lib/lanes/store"
import type { Ask } from "./lib/asks"
import { branchOf, buildBrief, specBrief } from "./briefs"
import { reportRefusalOf } from "./report"
import type { LaneName, Outcome, Proposal, Ref, Report, Session, Subject, SwitchName, WornRef } from "./memory"
import { hasNoBuilder, hasNoDraft, hasNoOpenQuestion, hasSession, isAllowedOrBuilding, isCaughtUp, isGone, isInNow, isListed, isMine, isNotBusy, isNotGivenUp, isNotStopping, isNotMuted, isUnblocked, specCommentOf, stampOf, stampWithComment } from "./rules"
import type { Settings } from "./settings"
import type { Filter, TicketSource } from "./sources/contract"
import type { Stacks } from "./stacks"
import type { Builds } from "./builds"
import type { OwedSpecs } from "./owed-specs"
import { ticketProjectRef, wearingProject } from "./lib/projects"


export type Builders = { delegate: (input: { ticket: string; goal: string; instruction: string | null; refs: WornRef[]; assignmentId: string }) => Promise<Session> }

export type RosterRead = { sessions: Session[]; unarchived: ReadonlyMap<string, string> }

export type Io = LaneIo<Report> & {
  settings: Settings
  /** This station's id: the desk a ticket's project ref opens. */
  station: string
  tickets: TicketSource
  filter: () => Filter
  asks: () => readonly Ask[]
  conversations: () => ReadonlyMap<string, string>
  /** One roster read: the sessions the lanes hold, and the tickets whose
   *  spec worker could not be archived, with why. */
  rosterRead: () => Promise<RosterRead>
  builders: Builders
  stacks: Stacks
  builds: Builds
  owedSpecs: OwedSpecs
}

export type Lane = LaneOf<Subject, Proposal, Io, SwitchName, LaneName>

const ticketWornBy = (subject: Subject): Ref => ({ kind: "ticket", id: subject.ticket.id, ...(subject.ticket.url === null ? {} : { url: subject.ticket.url }) })
const refsOf = (subject: Subject, io: Io): WornRef[] => wearingProject<WornRef>([ticketWornBy(subject)], ticketProjectRef(subject.ticket.project, io.station))

const assignmentIdOf = (execution: Execution): string => {
  if (execution.kind !== "assignment") throw new Error("Backlog work needs a captured assignment")
  return execution.assignment.id
}

const delegateBuilder: Lane["work"] = async (subject, io, _handoff, execution) => {
  const assignmentId = assignmentIdOf(execution)
  const { goal, instruction } = buildBrief(subject, io.settings, assignmentId)
  const session = await io.builders.delegate({ ticket: subject.ticket.id, goal, instruction, refs: refsOf(subject, io), assignmentId })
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
  rules: [isCaughtUp, isListed, ...unclaimed, isNotGivenUp, isAllowedOrBuilding],
  work: (subject, io, handoff, execution) => startWorker(subject, "spec", io, { brief: specBrief(subject, io.settings, assignmentIdOf(execution)), instruction: subject.memory.instruction, stamp: stampOf(subject), branch: branchOf(subject, io.settings), handoff, refs: refsOf(subject, io) }),
}

export const startLane: Lane = {
  name: "start",
  switch: "starting",
  needsWorker: false,
  rebrief: null,
  ownsSessions: false,
  rules: [isCaughtUp, ...startable, ...unclaimed, isNotGivenUp, isAllowedOrBuilding],
  work: delegateBuilder,
}

const cleanupLane: Lane = {
  name: "cleanup",
  switch: null,
  needsWorker: false,
  rebrief: null,
  rules: [isGone, hasSession],
  work: async (subject, io) => {
    const spec = subject.memory.sessions.spec
    if (spec !== undefined) await io.workers.retire(spec)
    return { kind: "retired", session: null }
  },
}

export const lanes: Lane[] = [specLane, startLane, cleanupLane]

const questionsText = (questions: string[]) => ["The builder sent the ticket back to Spec with questions:", ...questions.map((question) => `- ${question}`)].join("\n")

export const proposalWaitsText = (id: string, standing: Proposal) => `A proposal (${standing.kind}) already waits on ${id}; a person posts or discards it first. End your turn and wait.`

const PR_NUMBER = /(\d+)$/
const isUrl = (text: string) => /^https?:\/\//.test(text)
const prRefNamed = (pr: string): WornRef | null => {
  const named = pr.trim()
  const match = PR_NUMBER.exec(named)
  if (match === null) return null
  return { kind: "pr", id: `#${match[1]}`, ...(isUrl(named) ? { url: named } : {}) }
}
const prRefsOf = (report: Extract<Report, { kind: "done" }>): WornRef[] => {
  const ref = report.pr === undefined ? null : prRefNamed(report.pr)
  return ref === null ? [] : [ref]
}

export const settle = async (subject: Subject, report: Report, filed: Filed<LaneName> & { execution: Execution }, io: Io): Promise<Outcome> => {
  const session = { ...filed.session, running: false }
  const refusal = reportRefusalOf(filed.lane, report)
  if (refusal !== null) return { kind: "question", session, question: { text: `The worker's report ${refusal}.`, options: [] }, draft: null }
  const stamp = stampOf(subject)
  switch (report.kind) {
    case "done":    return { kind: "handled", session, stamp, by: "start", refs: prRefsOf(report), landing: { land: true, why: report.why, heldFor: [] } }
    case "ready":   return { kind: "handled", session, stamp, by: "start", landing: { land: false, why: report.why, heldFor: [] } }
    case "nothing": return { kind: "handled", session, stamp, by: filed.lane }
    case "failed":  return { kind: "failed", session, stamp }
    case "unclear": return { kind: "cleared", session, clears: "spec", instruction: { text: questionsText(report.questions), by: "station" } }
    case "spec": {
      const standing = subject.memory.draft
      if (standing !== null) {
        await io.workers.send(session, proposalWaitsText(subject.ticket.id, standing), ["brief"], `proposal-waits-${session.id}-${session.startedAt}`)
        return { kind: "acted" }
      }
      if (!report.land) return { kind: "drafted", session, stamp, draft: { ...report, by: filed.lane }, landing: { land: false, why: report.why, heldFor: [] } }
      const effectId = `report:${subject.ticket.id}:${assignmentIdOf(filed.execution)}`
      const postedBody = specCommentOf(report.body, effectId, stamp)
      const commentId = await io.tickets.comment(subject.ticket.id, postedBody)
      return { kind: "handled", session, stamp: stampWithComment(subject, postedBody), sourceVersion: commentId, by: "spec", landing: { land: true, why: report.why, heldFor: [] } }
    }
  }
}
