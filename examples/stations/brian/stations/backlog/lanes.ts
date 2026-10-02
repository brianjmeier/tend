// lanes.ts — spec a ticket, start a specced ticket in Now with a Workers-owned builder, retire what is ours when the ticket leaves the source. Imports memory, rules, briefs, settings (a type), sources/contract, lib/lanes, lib/asks (a type).

import { startWorker, type Lane as LaneOf, type LaneIo } from "./lib/lanes/lane"
import type { Filed } from "./lib/lanes/store"
import type { Ask } from "./lib/asks"
import { branchOf, buildBrief, specBrief } from "./briefs"
import type { LaneName, Outcome, Proposal, Ref, Report, Session, Subject, SwitchName, WornRef } from "./memory"
import { hasNoBuilder, hasNoDraft, hasNoOpenQuestion, hasSession, isAllowed, isCaughtUp, isGone, isInNow, isListed, isMine, isNotBusy, isNotGivenUp, isNotStopping, isNotMuted, isNotSpecced, isNotStarted, isSpecced, isUnblocked, stampOf, stampWithComment } from "./rules"
import type { Settings } from "./settings"
import type { Filter, TicketSource } from "./sources/contract"
import type { Stacks } from "./stacks"


/** A builder delegated to another station with the ticket's ref: the session it answers stands by its `handle` until the roster names its id. */
export type Builders = { delegate: (input: { ticket: string; goal: string; refs: Ref[] }) => Promise<Session> }

export type Io = LaneIo<Report> & {
  settings: Settings
  tickets: TicketSource
  /** The saved filter as it stands: it drives the source's read. */
  filter: () => Filter
  /** The open asks of the shared record (lib/asks): the one to Brian about a ticket is its `question`. */
  asks: () => readonly Ask[]
  /** The spec conversation standing on each ticket, by the ticket's id (conversation.ts). */
  conversations: () => ReadonlyMap<string, string>
  builders: Builders
  /** The held writes waiting on each ticket, several at once (stacks.ts). */
  stacks: Stacks
}

export type Lane = LaneOf<Subject, Proposal, Io, SwitchName, LaneName>

const refOf = (subject: Subject): Ref => ({ kind: "ticket", id: subject.ticket.id, ...(subject.ticket.url === null ? {} : { url: subject.ticket.url }) })

/** A builder is asked for, not started: the delegation is Workers' to fulfil, and the session it answers is remembered under Start's lane by its handle. */
const delegateBuilder = async (subject: Subject, io: Io): Promise<Outcome> => {
  const session = await io.builders.delegate({ ticket: subject.ticket.id, goal: buildBrief(subject, io.settings), refs: [refOf(subject)] })
  const now = io.now()
  return { kind: "started", session: { ...session, running: true, startedAt: now, lastActiveAt: now }, stamp: stampOf(subject) }
}

// The source's reasons come first in every lane, the switch last: the row's headline is the leading refusal. A read older than Tend's last write to the ticket answers nothing yet.
const unclaimed = [isNotMuted, isNotStopping, isNotBusy, hasNoBuilder, hasNoOpenQuestion, hasNoDraft]
/** What the source says Start would take — in Now, mine, unblocked — before any memory. */
const startable = [isListed, isInNow, isMine, isUnblocked]

export const specLane: Lane = {
  name: "spec",
  switch: "speccing",
  needsWorker: true,
  rules: [isCaughtUp, isListed, ...unclaimed, isNotSpecced, isNotGivenUp, isAllowed],
  // The worker is started wearing the ticket's ref; the station fills in the desk it targets.
  work: (subject, io, handoff) => startWorker(subject, "spec", io, { brief: specBrief(subject, io.settings), stamp: stampOf(subject), branch: branchOf(subject, io.settings), handoff, refs: [refOf(subject)] }),
}

export const startLane: Lane = {
  name: "start",
  switch: "starting",
  needsWorker: false,
  ownsSessions: false,
  rules: [isCaughtUp, ...startable, ...unclaimed, isSpecced, isNotStarted, isNotGivenUp, isAllowed],
  work: delegateBuilder,
}

const cleanupLane: Lane = {
  name: "cleanup",
  switch: null,
  needsWorker: false,
  rules: [isGone, hasSession],
  // Ours are retired; a builder is Workers' and is only forgotten.
  work: async (subject, io) => {
    const spec = subject.memory.sessions.spec
    if (spec !== undefined) await io.workers.retire(spec)
    return { kind: "retired", session: null }
  },
}

export const lanes: Lane[] = [specLane, startLane, cleanupLane]

const questionsText = (questions: string[]) => ["The builder sent the ticket back to Spec with questions:", ...questions.map((question) => `- ${question}`)].join("\n")

/** What a session is told when it would make a second proposal on a ticket, whichever way it tried. */
export const proposalWaitsText = (id: string, standing: Proposal) => `A proposal (${standing.kind}) already waits on ${id}; a person posts or discards it first. End your turn and wait.`

const PR_NUMBER = /(\d+)$/
const isUrl = (text: string) => /^https?:\/\//.test(text)
/** The pull request as the builder named it — `#212`, `212` or its url — as the ref the ticket keeps. */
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

// The worker's report is its word on landing; no switch is read. A build `done` is landed with its pull request; one `ready` is held — the branch pushed, the PR not opened — and stands as started until Open tells the builder to open it. A spec the worker lands goes onto the ticket; one it holds waits as a draft for Post.
export const settle = async (subject: Subject, report: Report, filed: Filed<LaneName>, io: Io): Promise<Outcome> => {
  const session = { ...filed.session, running: false }
  const stamp = stampOf(subject)
  switch (report.kind) {
    case "done":    return { kind: "handled", session, stamp, by: "start", refs: prRefsOf(report), landing: { land: true, why: report.why, heldFor: [] } }
    case "ready":   return { kind: "handled", session, stamp, by: "start", landing: { land: false, why: report.why, heldFor: [] } }
    case "nothing": return { kind: "handled", session, stamp, by: filed.lane }
    case "failed":  return { kind: "failed", session, stamp }
    case "unclear": return { kind: "cleared", session, clears: "spec", instruction: questionsText(report.questions) }
    case "spec": {
      const standing = subject.memory.draft
      if (standing !== null) {
        await io.workers.send(session, proposalWaitsText(subject.ticket.id, standing), ["brief"])
        return { kind: "acted" }
      }
      if (!report.land) return { kind: "drafted", session, stamp, draft: { ...report, by: filed.lane }, landing: { land: false, why: report.why, heldFor: [] } }
      await io.tickets.comment(subject.ticket.id, report.body)
      return { kind: "handled", session, stamp: stampWithComment(subject, report.body), by: "spec", landing: { land: true, why: report.why, heldFor: [] } }
    }
  }
}
