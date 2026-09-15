// view.ts — a ticket's situation, and the one record the page draws from it. The plate is Brian's rank; the situation gives the press and the headline. Imports memory, rules, lanes, lib/lanes.

import { groomLane, startLane } from "./lanes"
import { pressed } from "./lib/lanes/lane"
import { pick } from "./lib/lanes/rules"
import { currentSession, type Brief, type LaneName, type Session, type Subject, type Switches } from "./memory"
import { hasGivenUp, isGroomedAtStamp, isMuted, isRunning, leadingRefusal, refusals, type Holds } from "./rules"

export type Plate = "new" | "now" | "next" | "later" | "notNow"
export type Tone = "bad" | "warn" | "ok" | "none"
export type Press = "groom" | "start" | "answer" | "post" | "stop" | "unmute" | null

export type Row = {
  id: string; title: string; url: string | null; project: string | null; size: string | null
  plate: Plate
  pending: LaneName | null
  actionError: string | null
  headline: string
  headlineTone: Tone
  press: Press
  question: string | null; draft: Brief | null; session: Session | null
  /** What would still refuse the lane after a press: empty where Groom or Start starts something. */
  whyNot: { groom: string[]; start: string[] }
}

const asksYou: Holds   = (s) => s.memory.question !== null
const hasDraft: Holds  = (s) => s.memory.draft !== null
const isWorking: Holds = (s) => isRunning(currentSession(s.memory))
const isNew = (s: Subject) => s.ticket.rank === null
const isBlocked: Holds = (s) => s.ticket.blockedBy.length > 0
const canStart: Holds  = (s, me) => refusals(startLane.rules, pressed(s), me).length === 0

const blockedHeadline = (s: Subject) => `blocked by ${s.ticket.blockedBy.join(", ")}`
const draftHeadline = (draft: Brief | null) => (draft === null ? "" : `brief drafted · ${draft.findings.length} findings`)
const facts = (s: Subject) => [s.ticket.size, s.ticket.project].filter((fact): fact is string => fact !== null).join(" · ")

type Situation = { holds: Holds; press: Press; headline: (s: Subject, me: string) => string; tone: Tone }

// Read top-down; the first situation that holds is the row. Order is the priority.
export const SITUATIONS: Situation[] = [
  { holds: (s) => isMuted(s),            press: "unmute", headline: () => "not now",                                     tone: "none" },
  { holds: (s) => Boolean(s.memory.pending), press: "stop", headline: () => "Pending",                                   tone: "warn" },
  { holds: asksYou,                      press: "answer", headline: (s) => `asks you · ${s.memory.question}`,          tone: "warn" },
  { holds: isWorking,                    press: "stop",   headline: (s) => (isNew(s) ? "grooming" : "working"),    tone: "ok" },
  { holds: hasDraft,                     press: "post",   headline: (s) => draftHeadline(s.memory.draft),              tone: "warn" },
  { holds: (s) => hasGivenUp(s) && isNew(s), press: "groom", headline: () => "failed twice at this ticket",        tone: "bad" },
  { holds: (s) => hasGivenUp(s),         press: "start",  headline: () => "failed twice at this ticket",               tone: "bad" },
  { holds: (s) => isNew(s) && isGroomedAtStamp(s), press: null, headline: (s) => `groomed · ${facts(s)}`,                 tone: "none" },
  { holds: isNew,                        press: "groom",  headline: (s) => `new · ${facts(s)}`,                        tone: "none" },
  { holds: isBlocked,                    press: null,     headline: blockedHeadline,                                    tone: "warn" },
  { holds: canStart,                     press: "start",  headline: (s) => `ready · ${facts(s)}`,                      tone: "none" },
  { holds: () => true,                   press: null,     headline: (s, me) => leadingRefusal(startLane.rules, s, me).reason, tone: "none" },
]

const plateOf = (s: Subject): Plate => {
  if (isMuted(s)) return "notNow"
  return s.ticket.rank ?? "new"
}

export const rowOf = (subject: Subject, me: string, switches: Switches): Row => {
  const { ticket, memory } = subject
  const situation = pick(SITUATIONS, subject, me)
  const grooming: Subject = { ...subject, memory: { ...memory, mode: switches.grooming } }
  const starting: Subject = { ...subject, memory: { ...memory, mode: switches.starting } }
  return {
    id: ticket.id, title: ticket.title, url: ticket.url, project: ticket.project, size: ticket.size,
    plate: plateOf(subject),
    pending: memory.pending, actionError: memory.actionError,
    headline: situation.headline(subject, me), headlineTone: situation.tone, press: situation.press,
    question: memory.question, draft: memory.draft, session: currentSession(memory),
    whyNot: {
      groom: refusals(groomLane.rules, pressed(grooming), me).map((rule) => rule.reason),
      start: refusals(startLane.rules, pressed(starting), me).map((rule) => rule.reason),
    },
  }
}
