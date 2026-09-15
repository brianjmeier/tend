// view.ts — a ticket's situation, and the one record the page draws from it. The plate is the source's status; the situation gives the press and the headline. Imports memory, rules, lanes, lib/lanes.

import { specLane, specModeOf, startLane } from "./lanes"
import { pressed } from "./lib/lanes/lane"
import { pick } from "./lib/lanes/rules"
import { currentSession, type LaneName, type Proposal, type Session, type Subject, type Switches } from "./memory"
import { hasBuilder, hasChangedSinceSpec, hasGivenUp, isMuted, isSpeccedFor, isSpeccing, ME, refusals, type Holds } from "./rules"
import type { Priority, Status } from "./sources/contract"

export type Plate = "now" | "next" | "later" | "notNow"
export type Tone = "bad" | "warn" | "ok" | "none"
export type Press = "spec" | "start" | "go" | "answer" | "post" | "stop" | "unmute" | null

/** Now = In progress ∪ In review · Next = Prioritized · Later = Backlog and Triage. A done ticket the source still lists is as close to done as Now gets. */
export const PLATE_OF_STATUS: Readonly<Record<Status, Plate>> = { triage: "later", backlog: "later", prioritized: "next", inProgress: "now", inReview: "now", done: "now" }

export type Row = {
  id: string; title: string; url: string | null; project: string | null; parent: string | null
  priority: Priority; status: Status; state: string
  plate: Plate
  isMine: boolean; isMuted: boolean; isBlocked: boolean; blockedBy: readonly string[]
  /** Since the source last saw it change. */
  ageHours: number
  pending: LaneName | null
  actionError: string | null
  headline: string
  headlineTone: Tone
  press: Press
  isSpecced: boolean; changedSinceSpec: boolean
  /** The lane waiting for Go, under ask. */
  wants: LaneName | null
  question: string | null; draft: Proposal | null; instruction: string | null
  sessions: Partial<Record<LaneName, Session>>
  /** The session the ticket is with now: the running one, else the latest. */
  session: Session | null
  /** What would still refuse the lane after a press: empty where Spec or Start starts something. Start's is asked as if the press had moved the ticket into Now. */
  whyNot: { spec: string[]; start: string[] }
}

const asksYou: Holds     = (s) => s.memory.question !== null
const hasDraft: Holds    = (s) => s.memory.draft !== null
const isBlocked: Holds   = (s) => s.ticket.blockedBy.length > 0
const isInReview: Holds  = (s) => s.ticket.status === "inReview"
/** A builder sent it back: unspecced, with the builder's questions remembered and no press or worker on it yet. */
const isBackToSpec: Holds = (s) => !isSpeccedFor(s) && s.memory.instruction !== null && !s.memory.pressed
const wantsTo = (lane: LaneName): Holds => (s) => s.memory.wants === lane

const blockedHeadline = (s: Subject) => `Blocked by ${s.ticket.blockedBy.join(", ")}`
const ticketsWord = (count: number) => (count === 1 ? "a ticket" : `${count} tickets`)
/** What waits for Post, by kind; the table ends in the spec. */
const DRAFT_HEADLINES: Readonly<Record<Proposal["kind"], (draft: Proposal) => string>> = {
  comment: () => "Proposes a comment",
  create: (draft) => `Proposes ${ticketsWord((draft as Extract<Proposal, { kind: "create" }>).tickets.length)}`,
  update: (draft) => `Proposes an update to ${(draft as Extract<Proposal, { kind: "update" }>).id}`,
  spec: () => "Spec drafted",
}
const draftHeadline = (draft: Proposal | null) => (draft === null ? "" : DRAFT_HEADLINES[draft.kind](draft))

type Situation = { holds: Holds; press: Press; headline: (s: Subject, me: string) => string; tone: Tone }

// Read top-down; the first situation that holds is the row. Order is the priority. State words are capitalized where they stand as a state.
export const SITUATIONS: Situation[] = [
  { holds: (s) => isMuted(s),                press: "unmute", headline: () => "Not now",                          tone: "none" },
  { holds: (s) => Boolean(s.memory.pending), press: "stop",   headline: () => "Pending",                          tone: "warn" },
  { holds: asksYou,                          press: "answer", headline: (s) => `Asks you · ${s.memory.question}`, tone: "warn" },
  { holds: wantsTo("spec"),                  press: "go",     headline: () => "Wants to spec",                    tone: "warn" },
  { holds: wantsTo("start"),                 press: "go",     headline: () => "Wants to build",                   tone: "warn" },
  { holds: hasDraft,                         press: "post",   headline: (s) => draftHeadline(s.memory.draft),     tone: "warn" },
  { holds: isSpeccing,                       press: "stop",   headline: () => "Speccing",                         tone: "ok" },
  { holds: hasBuilder,                       press: null,     headline: () => "Building",                         tone: "ok" },
  { holds: (s) => hasGivenUp(s) && !isSpeccedFor(s), press: "spec", headline: () => "Failed twice",              tone: "bad" },
  { holds: hasGivenUp,                       press: "start",  headline: () => "Failed twice",                     tone: "bad" },
  { holds: isBackToSpec,                     press: "spec",   headline: () => "Back to spec",                     tone: "warn" },
  { holds: (s) => !isSpeccedFor(s),          press: "spec",   headline: () => "No spec",                          tone: "none" },
  { holds: isInReview,                       press: null,     headline: () => "In review",                        tone: "ok" },
  { holds: isBlocked,                        press: null,     headline: blockedHeadline,                          tone: "warn" },
  { holds: hasChangedSinceSpec,              press: "start",  headline: () => "Changed since spec",               tone: "warn" },
  { holds: () => true,                       press: "start",  headline: () => "Specced",                          tone: "none" },
]

const plateOf = (s: Subject): Plate => (isMuted(s) ? "notNow" : PLATE_OF_STATUS[s.ticket.status])

const HOUR_MS = 3_600_000
const ageHoursOf = (updatedAt: string, now: number) => (updatedAt === "" ? 0 : Math.max(0, now - Date.parse(updatedAt)) / HOUR_MS)

/** The ticket as a press of Start would leave it before the lane looks: in Now. */
const asStarted = (s: Subject): Subject => ({ ...s, ticket: { ...s.ticket, status: s.ticket.status === "done" || s.ticket.status === "inReview" ? s.ticket.status : "inProgress" } })

export const rowOf = (subject: Subject, me: string, switches: Switches, now: number): Row => {
  const { ticket, memory } = subject
  const situation = pick(SITUATIONS, subject, me)
  const speccing: Subject = { ...subject, memory: { ...memory, mode: specModeOf(switches, subject) } }
  const starting: Subject = asStarted({ ...subject, memory: { ...memory, mode: switches.starting } })
  const startRefusals = refusals(startLane.rules, pressed(starting), me).map((rule) => rule.reason)
  const press = situation.press === "start" && startRefusals.length > 0 ? null : situation.press
  return {
    id: ticket.id, title: ticket.title, url: ticket.url, project: ticket.project, parent: ticket.parent,
    priority: ticket.priority, status: ticket.status, state: ticket.state,
    plate: plateOf(subject),
    isMine: ticket.assignee === ME, isMuted: isMuted(subject), isBlocked: ticket.blockedBy.length > 0, blockedBy: ticket.blockedBy,
    ageHours: ageHoursOf(ticket.updatedAt, now),
    pending: memory.pending, actionError: memory.actionError,
    headline: situation.headline(subject, me), headlineTone: situation.tone, press,
    isSpecced: isSpeccedFor(subject), changedSinceSpec: hasChangedSinceSpec(subject),
    wants: memory.wants,
    question: memory.question, draft: memory.draft, instruction: memory.instruction,
    sessions: memory.sessions, session: currentSession(memory),
    whyNot: {
      spec: refusals(specLane.rules, pressed(speccing), me).map((rule) => rule.reason),
      start: startRefusals,
    },
  }
}
