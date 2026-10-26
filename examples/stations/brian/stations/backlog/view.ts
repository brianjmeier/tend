
import { PR_REF_KIND, type Project } from "./lib/projects"
import { lanes } from "./lanes"
import { pressed } from "./lib/lanes/lane"
import { isWaitingForMemory } from "./lib/lanes/memory"
import { isParkedAt, waitingWordOf } from "./lib/lanes/parking"
import { stationTroubleHeadline, stationTroubleOf } from "./lib/lanes/station-trouble"
import { LEAD_NAME } from "./lead-ref"
import { pick } from "./lib/rules-engine/rules"
import { currentSession, hasLandedAt, heldWordOf, isHeldAt, wordOf, type Facts, type Landed, type LaneName, type Memory, type Proposal, proposalOf, type Session, type Subject, type WornRef } from "./memory"
import { PLATE_OF_STATUS } from "./page"
import type { Ledger } from "./lib/rules-engine"
import { evaluateWork, factsOf } from "./policy"
import { isInLoop as isLoopRunning, loopOf, type LoopRow } from "./loop"
import { givenUpAt } from "./lib/lanes/memory"
import { hasBuilder, hasChangedSinceSpec, isMuted, isSpeccing, ME, postedSpecOf, stampOf, waits, type Holds, type PostedSpec } from "./rules"
import type { Priority, Status } from "./sources/contract"
import type { Stacked } from "./stacks"

export type { PostedSpec } from "./rules"

export type Plate = "now" | "next" | "later" | "notNow"
export type Tone = "bad" | "warn" | "ok" | "none"
export type Press = "spec" | "start" | "open" | "answer" | "post" | "stop" | "unmute" | "retry" | "retrySpec" | null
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
  buildsOnceSpecced: boolean; canSetBuildOnceSpecced: boolean
  landing: Landed<LaneName> | null
  question: string | null; draft: Proposal | null; stacked: readonly Stacked[]; instruction: string | null
  sessions: Partial<Record<LaneName, Session>>
  session: Session | null
  whyNot: { spec: string[]; start: string[] }
  loop: LoopRow | null
  isInLoop: boolean
  questions: readonly OpenQuestion[]
  askedOn: string | null
}

export type OpenQuestion = { readonly text: string; readonly options: readonly { readonly label: string; readonly consequence: string }[] }

const questionsOf = (s: Subject): readonly OpenQuestion[] => {
  if (s.asked !== undefined) return s.asked.questions
  return s.memory.question === null ? [] : [{ text: s.memory.question.text, options: s.memory.question.options.map(({ label, consequence }) => ({ label, consequence })) }]
}

const asksYou: Holds     = (s) => s.memory.question !== null
const isInLoop: Holds    = isLoopRunning
const isPending: Holds   = (s) => s.memory.pending !== null
const isUnspecced = (f: Facts) => !f.isSpecced
const gaveUpHeadline = (s: Subject): string => {
  const failure = givenUpAt(s.memory, stampOf(s))[0]?.[1]
  return [`Failed ${failure?.count ?? 0} times`, failure?.why ?? ""].filter((part) => part !== "").join(" · ")
}
const NOTHING_STACKED: readonly Stacked[] = []
const stackedOf = (s: Subject): readonly Stacked[] => s.stacked ?? NOTHING_STACKED
const draftOf = (s: Subject): Proposal[] => {
  const draft = proposalOf(s.memory.draft)
  return draft === null ? [] : [draft]
}
const waitingOf = (s: Subject): Proposal[] => [...draftOf(s), ...stackedOf(s)]
const firstWaitingOf = (s: Subject): Proposal | null => waitingOf(s)[0] ?? null
const hasDraft: Holds    = (s) => waitingOf(s).length > 0
const isBlocked: Holds   = (s) => s.ticket.blockedBy.length > 0
const isInReview: Holds  = (s) => s.ticket.status === "inReview"
const isBackToSpec = (f: Facts) => !f.isSpecced && f.memory.instruction !== null && !f.memory.pressed
const isBuildHeld: Holds = (s) => isHeldAt(s.memory, stampOf(s), "start")
const hasSpecStalled = (f: Facts) => f.specStalled !== undefined && !f.isSpecced
const hasBuildLanded: Holds = (s) => hasLandedAt(s.memory, stampOf(s), "start")
const hasSpecLanded: Holds = (s) => hasLandedAt(s.memory, stampOf(s), "spec")
const heldHeadline = (word: string, s: Subject) => heldWordOf(word, wordOf(s.memory))
const prWord = (s: Subject) => s.memory.refs.find((ref) => ref.kind === PR_REF_KIND)?.id ?? null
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

type Situation = { holds: (f: Facts, me: string) => boolean; press: Press; headline: (s: Subject, me: string, ledger: Ledger) => string; tone: Tone; state: RowState }

const pendingHeadline = (subject: Subject, me: string): string => {
  const behind = lanes.filter((lane) => lane.name === subject.memory.pending).flatMap((lane) => waits(lane.rules, subject, me)).map((rule) => rule.reason)
  return [`Pending ${subject.memory.pending}`, ...behind].join(" · ")
}

const waitsForMemory: Holds = (s) => isWaitingForMemory(s.memory)

const cannotLeave = (f: Facts) => f.unarchived !== undefined

const withTrouble = (s: Subject, situation: Situation, headline: string): string => {
  const trouble = stationTroubleOf(s.memory)
  if (trouble === undefined || situation.state === "needs") return headline
  return stationTroubleHeadline(trouble.why, trouble.routed, LEAD_NAME)
}
const parkedOn = (s: Subject, lane: LaneName): boolean => s.memory.parked?.lane === lane && isParkedAt(s.memory.parked, stampOf(s))
const parkedHeadline = (s: Subject): string => {
  const word = s.memory.parked === null ? "" : waitingWordOf(s.memory.parked.waitsOn)
  return `${word.charAt(0).toUpperCase()}${word.slice(1)}`
}
const hasWorkerGivenUp = (s: Subject): boolean => givenUpAt(s.memory, stampOf(s)).some(([, failure]) => failure.by === "worker")

export const SITUATIONS: Situation[] = [
  { holds: cannotLeave,                      press: "retry",  headline: (s) => `Couldn't archive its spec worker · ${s.unarchived}`, tone: "bad", state: "broken" },
  { holds: isMuted,                          press: "unmute", headline: () => "Not now",                          tone: "none", state: "resting" },
  { holds: isPending,                        press: "stop",   headline: pendingHeadline,                          tone: "warn", state: "working" },
  { holds: asksYou,                          press: "answer", headline: (s) => `Asks you · ${s.memory.question?.text}`, tone: "warn", state: "needs" },
  { holds: hasDraft,                         press: "post",   headline: waitingHeadline,                          tone: "warn", state: "needs" },
  { holds: isBuildHeld,                      press: "open",   headline: (s) => heldHeadline("Build ready", s),    tone: "warn", state: "needs" },
  { holds: waitsForMemory,                   press: "stop",   headline: () => "Waiting for memory",               tone: "none", state: "working" },
  { holds: (f) => hasWorkerGivenUp(f) && !f.isSpecced, press: "spec", headline: gaveUpHeadline,                 tone: "bad",  state: "needs" },
  { holds: hasWorkerGivenUp,                 press: "start",  headline: gaveUpHeadline,                           tone: "bad",  state: "needs" },
  { holds: isInLoop,                         press: "stop",   headline: (s) => loopOf(s)?.headline ?? "",         tone: "ok",   state: "working" },
  { holds: isSpeccing,                       press: "stop",   headline: () => "Speccing",                         tone: "ok",   state: "working" },
  { holds: hasBuildLanded,                   press: null,     headline: builtHeadline,                            tone: "ok",   state: "resting" },
  { holds: isInReview,                       press: null,     headline: () => "In review",                        tone: "ok",   state: "resting" },
  { holds: hasBuilder,                       press: null,     headline: () => "Building",                         tone: "ok",   state: "working" },
  { holds: (f) => parkedOn(f, "spec"),       press: "spec",   headline: parkedHeadline,                           tone: "none", state: "resting" },
  { holds: (f) => parkedOn(f, "start"),      press: "start",  headline: parkedHeadline,                           tone: "none", state: "resting" },
  { holds: hasSpecStalled,                   press: "retrySpec", headline: (s) => `Spec did not start · ${s.specStalled}`, tone: "bad", state: "needs" },
  { holds: isBackToSpec,                     press: "spec",   headline: () => "Back to spec",                     tone: "warn", state: "resting" },
  { holds: isUnspecced,                      press: "spec",   headline: () => "No spec",                          tone: "none", state: "resting" },
  { holds: isBlocked,                        press: null,     headline: blockedHeadline,                          tone: "warn", state: "resting" },
  { holds: hasChangedSinceSpec,              press: "start",  headline: () => "Changed since spec",               tone: "warn", state: "resting" },
  { holds: () => true,                       press: "start",  headline: speccedHeadline,                          tone: "none", state: "resting" },
]

const stateOf = (situation: Situation, notice: string | null): RowState => (situation.state === "resting" && notice !== null ? "broken" : situation.state)

const plateOf = (s: Subject): Plate => (isMuted(s) ? "notNow" : PLATE_OF_STATUS[s.ticket.status])

const HOUR_MS = 3_600_000
const ageHoursOf = (updatedAt: string, now: number) => (updatedAt === "" ? 0 : Math.max(0, now - Date.parse(updatedAt)) / HOUR_MS)

const BUILT_OR_BUILDING: readonly Status[] = ["done", "inReview"]
const canSetBuildOnceSpecced = (subject: Subject) => !BUILT_OR_BUILDING.includes(subject.ticket.status) && !hasBuilder(subject)

const standsInNow = (status: Status) => PLATE_OF_STATUS[status] === "now"
export const asStarted = (s: Subject): Subject => ({ ...s, ticket: { ...s.ticket, status: standsInNow(s.ticket.status) ? s.ticket.status : "inProgress" } })

export const rowOf = (subject: Subject, me: string, now: number, ledger: Ledger): Row => {
  const { ticket, memory } = subject
  const facts = factsOf(subject, ledger, me)
  const situation = pick(SITUATIONS, facts, me)
  const evaluatedStart = evaluateWork(pressed(asStarted(subject)), "start", ledger, me)
  const evaluatedSpec = evaluateWork(pressed(subject), "spec", ledger, me)
  const refused = (evaluation: typeof evaluatedStart) => evaluation.checks.filter((check) => !check.passed && !check.doesWait).map((check) => check.reason)
  const startRefusals = refused(evaluatedStart)
  const press = situation.press === "start" && startRefusals.length > 0 ? null : situation.press
  return {
    id: ticket.id, title: ticket.title, url: ticket.url, project: ticket.project, parent: ticket.parent,
    priority: ticket.priority, status: ticket.status,
    plate: plateOf(subject),
    state: stateOf(situation, memory.actionError),
    refs: memory.refs,
    isMine: ticket.assignee === ME, isMuted: isMuted(subject), isBlocked: ticket.blockedBy.length > 0, blockedBy: ticket.blockedBy,
    ageHours: ageHoursOf(ticket.updatedAt, now),
    pending: memory.pending, actionError: memory.actionError,
    headline: withTrouble(subject, situation, situation.headline(subject, me, ledger)), headlineTone: situation.tone, press,
    isSpecced: facts.isSpecced, changedSinceSpec: hasChangedSinceSpec(facts),
    buildsOnceSpecced: subject.buildsOnceSpecced === true,
    canSetBuildOnceSpecced: canSetBuildOnceSpecced(subject),
    landing: memory.landing,
    loop: loopOf(subject),
    isInLoop: isLoopRunning(subject),
    questions: questionsOf(subject),
    askedOn: subject.asked === undefined ? null : subject.asked.session,
    question: memory.question?.text ?? null, draft: firstWaitingOf(subject), stacked: stackedOf(subject), instruction: memory.instruction === null ? null : memory.instruction.text,
    sessions: memory.sessions, session: currentSession(memory),
    whyNot: {
      spec: refused(evaluatedSpec),
      start: startRefusals,
    },
  }
}

export type DeskFacts = { body: string; cycle: number | null; spec: PostedSpec | null }

export const drawnRowOf = (subject: Subject, me: string, now: number, ledger: Ledger): Row & DeskFacts =>
  ({ ...rowOf(subject, me, now, ledger), body: subject.ticket.body, cycle: subject.ticket.cycle, spec: postedSpecOf(subject) })
