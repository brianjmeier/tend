
import { lanes, specLane, startLane } from "./lanes"
import type { Project } from "./lib/inbox"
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
export type Press = "spec" | "start" | "open" | "answer" | "post" | "stop" | "unmute" | null
export type RowState = "needs" | "working" | "broken" | "resting"

export { PLATE_OF_STATUS }

export type Row = {
  id: string; title: string; url: string | null; project: Project | null; parent: string | null
  priority: Priority; status: Status
  plate: Plate
  state: RowState
  refs: WornRef[]
  isMine: boolean; isMuted: boolean; isBlocked: boolean; blockedBy: readonly string[]
  ageHours: number
  pending: LaneName | null
  actionError: string | null
  headline: string
  headlineTone: Tone
  press: Press
  isSpecced: boolean; changedSinceSpec: boolean
  landing: Landed<LaneName> | null
  question: string | null; draft: Proposal | null; stacked: readonly Stacked[]; instruction: string | null
  sessions: Partial<Record<LaneName, Session>>
  session: Session | null
  whyNot: { spec: string[]; start: string[] }
}

const asksYou: Holds     = (s) => s.memory.question !== null
const isPending: Holds   = (s) => s.memory.pending !== null
const isUnspecced: Holds = (s) => !isSpeccedFor(s)
const gaveUpHeadline = (s: Subject): string => `Failed ${s.memory.failedCount} times`
const NOTHING_STACKED: readonly Stacked[] = []
const stackedOf = (s: Subject): readonly Stacked[] => s.stacked ?? NOTHING_STACKED
const waitingOf = (s: Subject): Proposal[] => [...(s.memory.draft === null ? [] : [s.memory.draft]), ...stackedOf(s)]
const firstWaitingOf = (s: Subject): Proposal | null => waitingOf(s)[0] ?? null
const hasDraft: Holds    = (s) => waitingOf(s).length > 0
const isBlocked: Holds   = (s) => s.ticket.blockedBy.length > 0
const isInReview: Holds  = (s) => s.ticket.status === "inReview"
const isBackToSpec: Holds = (s) => !isSpeccedFor(s) && s.memory.instruction !== null && !s.memory.pressed
const isBuildHeld: Holds = (s) => isHeldAt(s.memory, stampOf(s), "start")
const hasBuildLanded: Holds = (s) => hasLandedAt(s.memory, stampOf(s), "start")
const hasSpecLanded: Holds = (s) => hasLandedAt(s.memory, stampOf(s), "spec")
const heldHeadline = (word: string, s: Subject) => heldWordOf(word, wordOf(s.memory))
const prWord = (s: Subject) => s.memory.refs.find((ref) => ref.kind === "pr")?.id ?? null
const builtHeadline = (s: Subject) => ["Built", prWord(s), wordOf(s.memory).why].filter((fact) => fact !== null && fact !== "").join(" · ")
const speccedHeadline = (s: Subject, me: string) => (hasSpecLanded(s, me) ? `Specced · ${wordOf(s.memory).why}` : "Specced")

const blockedHeadline = (s: Subject) => `Blocked by ${s.ticket.blockedBy.join(", ")}`
const ticketsWord = (count: number) => (count === 1 ? "a ticket" : `${count} tickets`)
const DRAFT_HEADLINES: Readonly<{ [K in Proposal["kind"]]: (draft: Extract<Proposal, { kind: K }>) => string }> = {
  comment: () => "Proposes a comment",
  create: (draft) => `Proposes ${ticketsWord(draft.tickets.length)}`,
  update: (draft) => `Proposes an update to ${draft.id}`,
  spec: () => "Spec ready",
}
const draftHeadline = (draft: Proposal | null) => (draft === null ? "" : heldWordOf((DRAFT_HEADLINES[draft.kind] as (draft: Proposal) => string)(draft), draft))
const waitingHeadline = (s: Subject) => {
  const more = waitingOf(s).length - 1
  return [draftHeadline(firstWaitingOf(s)), ...(more > 0 ? [`${more} more waiting`] : [])].join(" · ")
}

type Situation = { holds: Holds; press: Press; headline: (s: Subject, me: string) => string; tone: Tone; state: RowState }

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

const wasRefused: Holds = (s) => s.memory.actionError !== null
const stateOf = (situation: Situation, s: Subject): RowState => (situation.state === "resting" && wasRefused(s, ME) ? "broken" : situation.state)

const plateOf = (s: Subject): Plate => (isMuted(s) ? "notNow" : PLATE_OF_STATUS[s.ticket.status])

const HOUR_MS = 3_600_000
const ageHoursOf = (updatedAt: string, now: number) => (updatedAt === "" ? 0 : Math.max(0, now - Date.parse(updatedAt)) / HOUR_MS)

const standsInNow = (status: Status) => PLATE_OF_STATUS[status] === "now"
export const asStarted = (s: Subject): Subject => ({ ...s, ticket: { ...s.ticket, status: standsInNow(s.ticket.status) ? s.ticket.status : "inProgress" } })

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

export type DeskFacts = { body: string; cycle: number | null; spec: PostedSpec | null }

export const drawnRowOf = (subject: Subject, me: string, now: number): Row & DeskFacts =>
  ({ ...rowOf(subject, me, now), body: subject.ticket.body, cycle: subject.ticket.cycle, spec: postedSpecOf(subject) })
