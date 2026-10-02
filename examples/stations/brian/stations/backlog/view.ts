// view.ts — a ticket's situation, and the one record the page draws from it. The plate is the source's status (page.ts's table); the situation gives the press and the headline. Imports memory, rules, lanes, page, lib/lanes.

import { lanes, specLane, startLane } from "./lanes"
import { pressed } from "./lib/lanes/lane"
import { pick } from "./lib/lanes/rules"
import { currentSession, hasLandedAt, heldWordOf, isHeldAt, wordOf, type Landed, type LaneName, type Proposal, type Session, type Subject, type WornRef } from "./memory"
import { PLATE_OF_STATUS } from "./page"
import { hasBuilder, hasChangedSinceSpec, hasGivenUp, isMuted, isSpeccedFor, isSpeccing, ME, postedSpecOf, stampOf, stops, waits, type Holds, type PostedSpec } from "./rules"
import type { Priority, Status } from "./sources/contract"
import type { Stacked } from "./stacks"

export type { PostedSpec } from "./rules"

export type Plate = "now" | "next" | "later" | "notNow"
export type Tone = "bad" | "warn" | "ok" | "none"
/** `open`: the builder held its branch for Brian's eyes; Open tells it to open the pull request. */
export type Press = "spec" | "start" | "open" | "answer" | "post" | "stop" | "unmute" | null
/** The row's life, the kit's words: needs — a press waits on Brian, or a worker gave up at this text · working — a lane is on it · broken — a start the daemon refused · resting otherwise; a wait on another party rests. */
export type RowState = "needs" | "working" | "broken" | "resting"

export { PLATE_OF_STATUS }

export type Row = {
  id: string; title: string; url: string | null; project: string | null; parent: string | null
  priority: Priority; status: Status
  plate: Plate
  state: RowState
  /** What the ticket's workers left on it and Tend keeps: the builder's pull request, after the builder has gone. */
  refs: WornRef[]
  isMine: boolean; isMuted: boolean; isBlocked: boolean; blockedBy: readonly string[]
  /** Since the source last saw it change. */
  ageHours: number
  pending: LaneName | null
  actionError: string | null
  headline: string
  headlineTone: Tone
  press: Press
  isSpecced: boolean; changedSinceSpec: boolean
  /** The worker's last word on landing its work — landed or held, by which lane at which stamp, and why — as the headline says it; null before any. */
  landing: Landed<LaneName> | null
  /** `draft` is what Post takes first: the lane's held spec, else the first stacked write; `stacked` every held write waiting on the ticket (stacks.ts). */
  question: string | null; draft: Proposal | null; stacked: readonly Stacked[]; instruction: string | null
  sessions: Partial<Record<LaneName, Session>>
  /** The session the ticket is with now: the running one, else the latest. */
  session: Session | null
  /** What would still refuse the lane after a press: empty where Spec or Start starts something. Start's is asked as if the press had moved the ticket into Now. */
  whyNot: { spec: string[]; start: string[] }
}

const asksYou: Holds     = (s) => s.memory.question !== null
const isPending: Holds   = (s) => s.memory.pending !== null
const isUnspecced: Holds = (s) => !isSpeccedFor(s)
const gaveUpHeadline = (s: Subject): string => `Failed ${s.memory.failedCount} times`
const NOTHING_STACKED: readonly Stacked[] = []
const stackedOf = (s: Subject): readonly Stacked[] => s.stacked ?? NOTHING_STACKED
/** What waits on the ticket for Post, the lane's held spec first. */
const waitingOf = (s: Subject): Proposal[] => [...(s.memory.draft === null ? [] : [s.memory.draft]), ...stackedOf(s)]
const firstWaitingOf = (s: Subject): Proposal | null => waitingOf(s)[0] ?? null
const hasDraft: Holds    = (s) => waitingOf(s).length > 0
const isBlocked: Holds   = (s) => s.ticket.blockedBy.length > 0
const isInReview: Holds  = (s) => s.ticket.status === "inReview"
/** A builder sent it back: unspecced, with the builder's questions remembered and no press or worker on it yet. */
const isBackToSpec: Holds = (s) => !isSpeccedFor(s) && s.memory.instruction !== null && !s.memory.pressed
/** The builder held its branch, the pull request not opened: Open tells it to. */
const isBuildHeld: Holds = (s) => isHeldAt(s.memory, stampOf(s), "start")
const hasBuildLanded: Holds = (s) => hasLandedAt(s.memory, stampOf(s), "start")
const hasSpecLanded: Holds = (s) => hasLandedAt(s.memory, stampOf(s), "spec")
/** The worker's reason after the state word, never a setting: `Build ready · held: touches the auth middleware`. */
const heldHeadline = (word: string, s: Subject) => heldWordOf(word, wordOf(s.memory))
const prWord = (s: Subject) => s.memory.refs.find((ref) => ref.kind === "pr")?.id ?? null
const builtHeadline = (s: Subject) => ["Built", prWord(s), wordOf(s.memory).why].filter((fact) => fact !== null && fact !== "").join(" · ")
const speccedHeadline = (s: Subject, me: string) => (hasSpecLanded(s, me) ? `Specced · ${wordOf(s.memory).why}` : "Specced")

const blockedHeadline = (s: Subject) => `Blocked by ${s.ticket.blockedBy.join(", ")}`
const ticketsWord = (count: number) => (count === 1 ? "a ticket" : `${count} tickets`)
/** What waits for Post, by kind, with the worker's reason for holding it — a proposal from before reasons were kept says the kind alone; the table ends in the spec. */
const DRAFT_HEADLINES: Readonly<{ [K in Proposal["kind"]]: (draft: Extract<Proposal, { kind: K }>) => string }> = {
  comment: () => "Proposes a comment",
  create: (draft) => `Proposes ${ticketsWord(draft.tickets.length)}`,
  update: (draft) => `Proposes an update to ${draft.id}`,
  spec: () => "Spec ready",
}
const draftHeadline = (draft: Proposal | null) => (draft === null ? "" : heldWordOf((DRAFT_HEADLINES[draft.kind] as (draft: Proposal) => string)(draft), draft))
/** The first waiting proposal's headline, and how many more wait behind it. */
const waitingHeadline = (s: Subject) => {
  const more = waitingOf(s).length - 1
  return [draftHeadline(firstWaitingOf(s)), ...(more > 0 ? [`${more} more waiting`] : [])].join(" · ")
}

type Situation = { holds: Holds; press: Press; headline: (s: Subject, me: string) => string; tone: Tone; state: RowState }

// Read top-down; the first situation that holds is the row. Order is the priority. State words are capitalized where they stand as a state. In review outranks a builder still remembered: the ticket is with its pull request now.
/** A pending press says what it stands behind, in the rules' words; a wait is one time lifts. */
const pendingHeadline = (subject: Subject, me: string): string => {
  const behind = lanes.filter((lane) => lane.name === subject.memory.pending).flatMap((lane) => waits(lane.rules, subject, me)).map((rule) => rule.reason)
  return [`Pending ${subject.memory.pending}`, ...behind].join(" · ")
}

export const SITUATIONS: Situation[] = [
  { holds: isMuted,                          press: "unmute", headline: () => "Not now",                          tone: "none", state: "resting" },
  { holds: isPending,                        press: "stop",   headline: pendingHeadline,                          tone: "warn", state: "working" },
  { holds: asksYou,                          press: "answer", headline: (s) => `Asks you · ${s.memory.question?.text}`, tone: "warn", state: "needs" },
  { holds: hasDraft,                         press: "post",   headline: waitingHeadline,                          tone: "warn", state: "needs" },
  { holds: isBuildHeld,                      press: "open",   headline: (s) => heldHeadline("Build ready", s),    tone: "warn", state: "needs" },
  { holds: isSpeccing,                       press: "stop",   headline: () => "Speccing",                         tone: "ok",   state: "working" },
  { holds: hasBuildLanded,                   press: null,     headline: builtHeadline,                            tone: "ok",   state: "resting" },
  { holds: isInReview,                       press: null,     headline: () => "In review",                        tone: "ok",   state: "resting" },
  { holds: hasBuilder,                       press: null,     headline: () => "Building",                         tone: "ok",   state: "working" },
  { holds: (s) => hasGivenUp(s) && !isSpeccedFor(s), press: "spec", headline: gaveUpHeadline,                    tone: "bad",  state: "needs" },
  { holds: hasGivenUp,                       press: "start",  headline: gaveUpHeadline,                           tone: "bad",  state: "needs" },
  { holds: isBackToSpec,                     press: "spec",   headline: () => "Back to spec",                     tone: "warn", state: "resting" },
  { holds: isUnspecced,                      press: "spec",   headline: () => "No spec",                          tone: "none", state: "resting" },
  { holds: isBlocked,                        press: null,     headline: blockedHeadline,                          tone: "warn", state: "resting" },
  { holds: hasChangedSinceSpec,              press: "start",  headline: () => "Changed since spec",               tone: "warn", state: "resting" },
  { holds: () => true,                       press: "start",  headline: speccedHeadline,                          tone: "none", state: "resting" },
]

/** A start the daemon refused stands on a resting row as broken; a row that needs Brian or is being worked says so first. */
const wasRefused: Holds = (s) => s.memory.actionError !== null
const stateOf = (situation: Situation, s: Subject): RowState => (situation.state === "resting" && wasRefused(s, ME) ? "broken" : situation.state)

const plateOf = (s: Subject): Plate => (isMuted(s) ? "notNow" : PLATE_OF_STATUS[s.ticket.status])

const HOUR_MS = 3_600_000
const ageHoursOf = (updatedAt: string, now: number) => (updatedAt === "" ? 0 : Math.max(0, now - Date.parse(updatedAt)) / HOUR_MS)

const standsInNow = (status: Status) => PLATE_OF_STATUS[status] === "now"
/** The ticket as a press of Start would leave it before the lane looks: in Now. */
export const asStarted = (s: Subject): Subject => ({ ...s, ticket: { ...s.ticket, status: standsInNow(s.ticket.status) ? s.ticket.status : "inProgress" } })

// A press runs the lane past its switch, so what would still refuse it reads the same under either mode.
export const rowOf = (subject: Subject, me: string, now: number): Row => {
  const { ticket, memory } = subject
  const situation = pick(SITUATIONS, subject, me)
  const startRefusals = stops(startLane.rules, pressed(asStarted(subject)), me).map((rule) => rule.reason)
  const press = situation.press === "start" && startRefusals.length > 0 ? null : situation.press
  return {
    id: ticket.id, title: ticket.title, url: ticket.url, project: ticket.project, parent: ticket.parent,
    priority: ticket.priority, status: ticket.status,
    plate: plateOf(subject),
    state: stateOf(situation, subject),
    refs: memory.refs,
    isMine: ticket.assignee === ME, isMuted: isMuted(subject), isBlocked: ticket.blockedBy.length > 0, blockedBy: ticket.blockedBy,
    ageHours: ageHoursOf(ticket.updatedAt, now),
    pending: memory.pending, actionError: memory.actionError,
    headline: situation.headline(subject, me), headlineTone: situation.tone, press,
    isSpecced: isSpeccedFor(subject), changedSinceSpec: hasChangedSinceSpec(subject),
    landing: memory.landing,
    question: memory.question?.text ?? null, draft: firstWaitingOf(subject), stacked: stackedOf(subject), instruction: memory.instruction,
    sessions: memory.sessions, session: currentSession(memory),
    whyNot: {
      spec: stops(specLane.rules, pressed(subject), me).map((rule) => rule.reason),
      start: startRefusals,
    },
  }
}

/** What the desk reads off the ticket beside the row: its description, its cycle, and the spec posted on it. */
export type DeskFacts = { body: string; cycle: number | null; spec: PostedSpec | null }

/** The row with the desk's facts — the one projection the daemon draws and the tests' board builds, so the two cannot drift. */
export const drawnRowOf = (subject: Subject, me: string, now: number): Row & DeskFacts =>
  ({ ...rowOf(subject, me, now), body: subject.ticket.body, cycle: subject.ticket.cycle, spec: postedSpecOf(subject) })
