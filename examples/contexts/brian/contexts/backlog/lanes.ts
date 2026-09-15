// lanes.ts — groom a new ticket, start a ticket in Now, retire a worker whose ticket left the source. Imports memory, rules, sources/contract, lib/lanes.

import { startWorker as startLaneWorker, type Lane as LaneOf, type LaneIo } from "./lib/lanes/lane"
import type { Filed } from "./lib/lanes/store"
import type { Brief, LaneName, Mode, Outcome, Report, Subject, Switches, SwitchName } from "./memory"
import { hasNoDraft, hasNoOpenQuestion, hasSession, isAllowed, isGone, isInNow, isListed, isMine, isNew, isNotBusy, isNotGivenUp, isNotHandled, isNotMuted, isUnblocked } from "./rules"
import type { TicketSource } from "./sources/contract"

export type Settings = { me: string; capacity: number; statePath: string; branch: string }

export type Io = LaneIo<Report> & {
  settings: Settings
  tickets: TicketSource
}

export type Lane = LaneOf<Subject, Brief, Io, SwitchName, LaneName>

const lines = (parts: Array<string | false | null>) => parts.filter((part): part is string => typeof part === "string").join("\n")

const GROOM_LEASH: Record<Mode, string> = {
  auto: "Your brief is posted to the ticket as filed.",
  ask: "Your brief waits for Brian as a draft; never post it yourself.",
  off: "Your brief waits for Brian as a draft; never post it yourself.",
}
const START_LEASH: Record<Mode, string> = {
  auto: "Open the pull request when done.",
  ask: "Commit without pushing and file `question` saying what you changed and asking whether to push; push after Brian says go.",
  off: "Commit without pushing and file `question` saying what you changed and asking whether to push; push after Brian says go.",
}

export const groomBrief = (subject: Subject) => lines([
  `Groom ticket ${subject.ticket.id}: ${subject.ticket.title}.`,
  "Read the ticket and the code it names. Write a brief: what it is, where in the code it lives, its size, its risks, and any ticket it duplicates or depends on.",
  "Do not write code and do not change the ticket yourself; the Backlog context posts.",
  GROOM_LEASH[subject.memory.mode],
  "Finish by filing `actions.backlog.report` — the report is the completion boundary, never prose alone:",
  "- kind `brief` with `body` (the brief, markdown) and `findings` (one line each: a duplicate, a blocker, a scope doubt);",
  "- kind `question` with `question` when only Brian can decide — one concrete question;",
  "- kind `failed` with `reason` when you could not finish.",
  subject.memory.instruction !== null && `\nBrian says: ${subject.memory.instruction}`,
])

export const startBrief = (subject: Subject) => lines([
  `Work ticket ${subject.ticket.id}: ${subject.ticket.title}.`,
  subject.ticket.body.length > 0 && `\n${subject.ticket.body}\n`,
  "Start with `git status`; test and typecheck the touched scope; commit only this ticket's branch.",
  START_LEASH[subject.memory.mode],
  "Finish by filing `actions.backlog.report` — the report is the completion boundary, never prose alone:",
  "- kind `done` with `summary` once the pull request is open;",
  "- kind `question` with `question` when only Brian can decide — one concrete question;",
  "- kind `nothing` with `reason` when there was nothing to do;",
  "- kind `failed` with `reason` when you could not finish.",
  subject.memory.instruction !== null && `\nBrian says: ${subject.memory.instruction}`,
])

const branchOf = (subject: Subject, io: Io) => `${io.settings.branch}/${subject.ticket.id.toLowerCase()}`

export const startWorker = (subject: Subject, lane: LaneName, io: Io, brief: string): Promise<Outcome> =>
  startLaneWorker(subject, lane, io, brief, subject.ticket.updatedAt, branchOf(subject, io))

// The source's reasons come first in every lane, the switch last: the row's headline is the leading refusal.
const unclaimed = [isNotMuted, isNotBusy, hasNoOpenQuestion, hasNoDraft]

export const groomLane: Lane = {
  name: "groom",
  switch: "grooming",
  needsWorker: true,
  rules: [isListed, isNew, ...unclaimed, isNotHandled("groom"), isNotGivenUp, isAllowed],
  work: (subject, io) => startWorker(subject, "groom", io, groomBrief(subject)),
}

export const startLane: Lane = {
  name: "start",
  switch: "starting",
  needsWorker: true,
  rules: [isListed, isInNow, isMine, isUnblocked, ...unclaimed, isNotHandled("start"), isNotGivenUp, isAllowed],
  work: (subject, io) => startWorker(subject, "start", io, startBrief(subject)),
}

export const cleanupLane: Lane = {
  name: "cleanup",
  switch: null,
  needsWorker: false,
  rules: [isGone, hasSession],
  work: async (subject, io) => {
    for (const session of Object.values(subject.memory.sessions)) await io.workers.retire(session)
    return { kind: "retired", session: null }
  },
}

export const lanes: Lane[] = [groomLane, startLane, cleanupLane]

export const settle = async (subject: Subject, report: Report, filed: Filed<LaneName>, switches: Switches, io: Io): Promise<Outcome> => {
  const session = { ...filed.session, running: false }
  const stamp = subject.ticket.updatedAt
  switch (report.kind) {
    case "done":     return { kind: "handled", session, stamp, by: "start" }
    case "nothing":  return { kind: "handled", session, stamp, by: "start" }
    case "question": return { kind: "question", session, question: report.question }
    case "failed":   return { kind: "failed", session, stamp }
    case "brief": {
      if (switches.grooming !== "auto") return { kind: "drafted", session, draft: { ...report, stamp } }
      await io.tickets.comment(subject.ticket.id, report.body)
      return { kind: "handled", session, stamp, by: "groom" }
    }
  }
}
