// lanes.ts — spec a ticket, start a specced ticket in Now with a Workers-owned builder, retire what is ours when the ticket leaves the source. Imports memory, rules, sources/contract, lib/lanes. The briefs here are placeholders the verbs-and-briefs lane replaces.

import { startWorker as startLaneWorker, type Handoff, type Lane as LaneOf, type LaneIo } from "./lib/lanes/lane"
import type { Filed } from "./lib/lanes/store"
import type { LaneName, Mode, Outcome, Ref, Report, Session, Spec, Subject, Switches, SwitchName } from "./memory"
import { hasNoBuilder, hasNoDraft, hasNoOpenQuestion, hasSession, isAllowed, isGone, isInNow, isListed, isMine, isNotBusy, isNotGivenUp, isNotMuted, isNotSpecced, isNotStarted, isSpecced, isUnblocked, ME, stampOf } from "./rules"
import type { Filter, TicketSource } from "./sources/contract"

export type Settings = { me: string; capacity: number; statePath: string; branch: string }

/** A builder delegated to another context with the ticket's ref: the session it answers stands by its `handle` until the roster names its id. */
export type Builders = { delegate: (input: { ticket: string; goal: string; refs: Ref[] }) => Promise<Session> }

export type Io = LaneIo<Report> & {
  settings: Settings
  tickets: TicketSource
  /** The saved filter as it stands: it drives the source's read. */
  filter: () => Filter
  builders: Builders
}

export type Lane = LaneOf<Subject, Spec, Io, SwitchName, LaneName>

const lines = (parts: Array<string | false | null>) => parts.filter((part): part is string => typeof part === "string").join("\n")

const SPEC_LEASH: Record<Mode, string> = {
  auto: "Your spec is posted to the ticket as filed.",
  ask: "Your spec waits for Brian as a draft; never post it yourself.",
  off: "Your spec waits for Brian as a draft; never post it yourself.",
}

export const specBrief = (subject: Subject) => lines([
  `Spec ticket ${subject.ticket.id}: ${subject.ticket.title}.`,
  "Read the ticket and the code it names. Write the spec a builder can start from: what it is, where in the code it lives, the approach, the risks, and any ticket it duplicates or depends on. Ask, don't assume.",
  "Do not write code and do not change the ticket yourself; the Backlog context posts.",
  SPEC_LEASH[subject.memory.mode],
  "Finish by filing `actions.backlog.report` — the report is the completion boundary, never prose alone:",
  "- kind `spec` with `body` (the spec, markdown) and `findings` (one line each: a duplicate, a blocker, a scope doubt);",
  "- kind `failed` with `reason` when you could not finish.",
  subject.memory.instruction !== null && `\n${subject.memory.instruction}`,
])

export const buildBrief = (subject: Subject) => lines([
  `Build ticket ${subject.ticket.id}: ${subject.ticket.title}.`,
  subject.ticket.body.length > 0 && `\n${subject.ticket.body}\n`,
  "The spec is the ticket's latest spec comment. Start with `git status`; test and typecheck the touched scope; commit only this ticket's branch. Open the pull request when done and babysit it.",
  "Finish by filing `actions.backlog.report` — the report is the completion boundary, never prose alone:",
  "- kind `done` with `summary` and `pr` once the pull request is open;",
  "- kind `unclear` with `questions` when the scope is not pinned — the ticket goes back to Spec with them;",
  "- kind `nothing` with `reason` when there was nothing to do;",
  "- kind `failed` with `reason` when you could not finish.",
  subject.memory.instruction !== null && `\n${subject.memory.instruction}`,
])

const branchOf = (subject: Subject, io: Io) => `${io.settings.branch}/${subject.ticket.id.toLowerCase()}`

export const startWorker = (subject: Subject, lane: LaneName, io: Io, brief: string, handoff: Handoff<Subject, LaneName>): Promise<Outcome> =>
  startLaneWorker(subject, lane, io, brief, stampOf(subject), branchOf(subject, io), handoff)

export const refOf = (subject: Subject): Ref => ({ kind: "ticket", id: subject.ticket.id, ...(subject.ticket.url === null ? {} : { url: subject.ticket.url }) })

/** A builder is asked for, not started: the delegation is Workers' to fulfil, and the session it answers is remembered under Start's lane by its handle. */
const delegateBuilder = async (subject: Subject, io: Io): Promise<Outcome> => {
  const session = await io.builders.delegate({ ticket: subject.ticket.id, goal: buildBrief(subject), refs: [refOf(subject)] })
  const now = io.now()
  return { kind: "started", session: { ...session, running: true, startedAt: now, lastActiveAt: now }, stamp: stampOf(subject) }
}

// The source's reasons come first in every lane, the switch last: the row's headline is the leading refusal.
const unclaimed = [isNotMuted, isNotBusy, hasNoBuilder, hasNoOpenQuestion, hasNoDraft]
/** What the source says Start would take — in Now, mine, unblocked — before any memory: the spec lane runs in auto for these when starting is auto. */
const startable = [isListed, isInNow, isMine, isUnblocked]
const wouldStart = (subject: Subject) => [...startable, isNotMuted].every((entry) => entry.holds(subject, ME))
// A ticket Start would take under auto is specced under auto too, whatever the speccing switch says: the first place the Backlog writes to the source unasked.
export const specModeOf = (switches: Switches, subject: Subject): Mode => (switches.starting === "auto" && wouldStart(subject) ? "auto" : switches.speccing)

export const specLane: Lane = {
  name: "spec",
  switch: "speccing",
  needsWorker: true,
  asksBeforeStarting: true,
  rules: [isListed, ...unclaimed, isNotSpecced, isNotGivenUp, isAllowed],
  modeOf: specModeOf,
  work: (subject, io, handoff) => startWorker(subject, "spec", io, specBrief(subject), handoff),
}

export const startLane: Lane = {
  name: "start",
  switch: "starting",
  needsWorker: false,
  ownsSessions: false,
  asksBeforeStarting: true,
  rules: [...startable, ...unclaimed, isSpecced, isNotStarted, isNotGivenUp, isAllowed],
  work: delegateBuilder,
}

export const cleanupLane: Lane = {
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

const questionsText = (questions: string[]) => lines(["The builder sent the ticket back to Spec with questions:", ...questions.map((question) => `- ${question}`)])

export const settle = async (subject: Subject, report: Report, filed: Filed<LaneName>, switches: Switches, io: Io): Promise<Outcome> => {
  const session = { ...filed.session, running: false }
  const stamp = stampOf(subject)
  switch (report.kind) {
    case "done":    return { kind: "handled", session, stamp, by: "start" }
    case "nothing": return { kind: "handled", session, stamp, by: filed.lane }
    case "failed":  return { kind: "failed", session, stamp }
    case "unclear": return { kind: "cleared", session, clears: "spec", instruction: questionsText(report.questions) }
    case "spec": {
      if (specModeOf(switches, subject) !== "auto") return { kind: "drafted", session, draft: report }
      await io.tickets.comment(subject.ticket.id, report.body)
      return { kind: "handled", session, stamp, by: "spec" }
    }
  }
}
