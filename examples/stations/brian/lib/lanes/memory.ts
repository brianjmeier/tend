
import type { TurnEnd } from "tend"

import { decodeLedger, type Ledger } from "../rules-engine"
import { parseJsonFile } from "../json-file"
import type { BrianWords, Said } from "./lane"
import { githubOutageOf, isGithubOutage } from "../errors"
import { isSameRef } from "../same-ref"
import { CARD_REFUSAL_PREFIX } from "../session-gone"
import type { Parked, WaitsOn } from "./parking"

export type Stamp = string
export type Key = string | number

export type FailureError = { category: string; message: string; retryable: boolean; httpStatus?: number }

export type Session = { id: string; running: boolean; checkout: string; startedAt: number; lastActiveAt: number; briefedAt?: Stamp; inputRevision?: number; lastPromptAt?: number; heldBy: string | null; handle?: string; reported?: boolean; seenLive?: boolean; error?: FailureError; turnEnd?: TurnEnd; progress?: string; reportedFailure?: string; offBoard?: boolean; waitingForAgent?: boolean; waitingUntil?: number; alive?: boolean; limited?: boolean; waitingForMemory?: boolean; adopted?: boolean; cardRefused?: string; remindedFor?: string }

export type Ref = { kind: string; id: string; url?: string; target?: { station: string; desk: string } }

export type Mode = "off" | "on"

export type Landing<C extends string = string> = { land: boolean; why: string; verdict?: string; heldFor: readonly C[] }
export type Landed<L extends string = string, C extends string = string> = Landing<C> & { by: L; stamp: Stamp }

export type LedgerSubject = { id: string; url: string; title: string }
export const NO_URL = ""
export type LedgerRecord = { at: number; station: string; lane: string; subject: LedgerSubject; stamp: Stamp; land: boolean; why: string; session: string }
export const ledgerIdentityOf = (record: LedgerRecord): string => JSON.stringify([record.at, record.station, record.lane, record.subject.id, record.stamp, record.session])

export type Refusal = { why: string }
export const NO_REFUSAL: Refusal = { why: "" }

export type QuestionOption = { label: string; consequence: string; press: string | null; guidance: string | null }
export type Question = { text: string; options: QuestionOption[] }

export type Released<L extends string = string> = { by: L; stamp: Stamp }
export type ExecutionBinding = { sessionId: string; assignmentId: string; phase: "running" | "ready" | "drafted" | "completed" }
export type LastAssignment<L extends string = string> = { lane: L; assignmentId: string; head: Stamp }
export type HeldBinding = { sessionId: string; assignmentId: string; phase: "ready" | "drafted" }
export type EffectIntent = { readonly kind: string; readonly payload: string }
export type UncertainEffect<L extends string> =
  | { kind: "report"; lane: L; sessionId: string; assignmentId: string | null; status: "processing" | "committed" | "uncertain" | "acknowledging"; claimedAt: number | null }
  | { kind: "manual"; lane: L; assignmentId: string; created: boolean; status: "uncertain" | "resolved"; intent: EffectIntent | null; claimedAt: number | null }

export const isUnresolvedEffect = <L extends string>(effect: UncertainEffect<L>): boolean => effect.status === "uncertain" || (effect.kind === "report" && (effect.status === "processing" || effect.status === "committed"))

const MANUAL_EFFECT_PREFIX = "manual:"
export const manualEffectKey = (id: string): string => `${MANUAL_EFFECT_PREFIX}${id}`
export const manualEffectId = (key: string): string => key.slice(MANUAL_EFFECT_PREFIX.length)

export type HeardWords = { text: string; sessions: readonly string[] }

export type Memory<D, L extends string = string, C extends string = string> = {
  sessions: Partial<Record<L, Session>>
  bindings: Partial<Record<L, ExecutionBinding>>
  heldBindings: Partial<Record<L, HeldBinding>>
  lastAssignments: Record<string, LastAssignment<L>>
  reserved: Partial<Record<L, string>>
  uncertainEffects: Record<string, UncertainEffect<L>>
  question: Question | null
  instruction: Said | null
  writes: boolean
  heardWords: HeardWords | null
  draft: D | null
  kept: D | null
  handled: Partial<Record<L, Stamp>>
  handledSources: Partial<Record<L, Stamp>>
  refs: Ref[]
  acted: Partial<Record<L, Stamp>>
  actedAt: number
  landing: Landed<L, C> | null
  released: Released<L> | null
  refusal: Refusal | null
  parked: Parked<L> | null
  /** Each lane's worker failures at the stamp they happened at, until the subject settles. */
  failures: Partial<Record<L, Failure>>
  mutedAt: Stamp | "*" | null
  troubles: Trouble<L>[]
  unledgered: LedgerRecord[]
  unstopped: Session[]
  pending: L | null
  actionError: string | null
  pressed: boolean
  pressedFor: L | null
  asked: boolean
  mode: Mode
}

export type Failure = { at: Stamp; count: number; why: string; retryable: boolean; by: "worker" | "station"; limitsKnown: boolean }

export const TROUBLE_KINDS = ["start", "settle", "ack", "halt", "stop", "effect", "ledger", "worker", "report", "station", "pass"] as const
export type TroubleKind = typeof TROUBLE_KINDS[number]
export type Trouble<L extends string = string> = { kind: TroubleKind; lane: L | null; at: Stamp; since: number; attempts: number; retryable: boolean; why: string; wait: number; routed: boolean; configuration?: string }
export const TROUBLE_ATTEMPTS = 5
export type TroubleSeen<L extends string = string> = Pick<Trouble<L>, "kind" | "lane" | "why" | "retryable" | "configuration">

const isTroubleOf = <L extends string>(trouble: Trouble<L>, kind: TroubleKind, lane: L | null): boolean => trouble.kind === kind && trouble.lane === lane
export const troubleOf = <D, L extends string, C extends string>(memory: Memory<D, L, C>, kind: TroubleKind, lane: L | null): Trouble<L> | undefined =>
  memory.troubles.find((trouble) => isTroubleOf(trouble, kind, lane))

export const troubled = <D, L extends string, C extends string>(memory: Memory<D, L, C>, seen: TroubleSeen<L>, at: Stamp, now: number): Memory<D, L, C> => {
  const standing = troubleOf(memory, seen.kind, seen.lane)
  if (isGithubOutage(seen.why)) return { ...memory, troubles: [...untroubled(memory, seen.kind, seen.lane).troubles, { ...seen, why: (githubOutageOf(seen.why) ?? seen.why).slice(0, 240), retryable: true, at, since: standing?.since ?? now, attempts: standing?.attempts ?? 0, wait: 0, routed: standing?.routed ?? false }] }
  const attempts = (standing?.attempts ?? 0) + 1
  const wait = seen.configuration === undefined ? 2 ** ((seen.retryable ? Math.min(attempts, TROUBLE_ATTEMPTS) : TROUBLE_ATTEMPTS) - 1) : 0
  const trouble: Trouble<L> = { ...seen, why: seen.why.slice(0, 240), at, since: standing?.since ?? now, attempts, wait, routed: standing?.routed ?? false }
  return { ...memory, troubles: [...untroubled(memory, seen.kind, seen.lane).troubles, trouble] }
}
export const isStuck = (trouble: Trouble<string>): boolean => !trouble.retryable || trouble.attempts >= TROUBLE_ATTEMPTS
export const aged = <D, L extends string, C extends string>(memory: Memory<D, L, C>): Memory<D, L, C> =>
  ({ ...memory, troubles: memory.troubles.map((trouble) => (trouble.wait === 0 ? trouble : { ...trouble, wait: trouble.wait - 1 })) })
export const isHeldForConfiguration = <D, L extends string, C extends string>(memory: Memory<D, L, C>, lane: L, configuration: string | null): boolean =>
  configuration !== null && troubleOf(memory, "start", lane)?.configuration === configuration
export const isWaitingOut = <D, L extends string, C extends string>(memory: Memory<D, L, C>, kind: TroubleKind, lane: L | null): boolean =>
  (troubleOf(memory, kind, lane)?.wait ?? 0) > 0
export const untroubled = <D, L extends string, C extends string>(memory: Memory<D, L, C>, kind: TroubleKind, lane: L | null): Memory<D, L, C> =>
  ({ ...memory, troubles: memory.troubles.filter((trouble) => !isTroubleOf(trouble, kind, lane)) })
export const routedTrouble = <D, L extends string, C extends string>(memory: Memory<D, L, C>, kind: TroubleKind, lane: L | null): Memory<D, L, C> =>
  ({ ...memory, troubles: memory.troubles.map((trouble) => (isTroubleOf(trouble, kind, lane) ? { ...trouble, routed: true } : trouble)) })
const NO_FAILURE = { failures: {} } as const

export const emptyMemory = <D, L extends string = string, C extends string = string>(): Memory<D, L, C> =>
  ({ sessions: {}, bindings: {}, heldBindings: {}, lastAssignments: {}, reserved: {}, uncertainEffects: {}, question: null, instruction: null, writes: true, heardWords: null, draft: null, kept: null, handled: {}, handledSources: {}, refs: [], acted: {}, actedAt: 0, landing: null, released: null, refusal: null, parked: null, ...NO_FAILURE, mutedAt: null, troubles: [], unledgered: [], unstopped: [], pending: null, actionError: null, pressed: false, pressedFor: null, asked: false, mode: "off" })

export type Remembered<D, L extends string = string, C extends string = string> = { memory: Memory<D, L, C>; readAt?: number }

export const MAX_ATTEMPTS = 4
export const MAX_UNREPORTED_BRIEFS = 2

export type Outcome<D, L extends string = string, C extends string = string> =
  | { kind: "started"; session: Session; stamp: Stamp; relayed: Said | null; from?: L }
  | { kind: "handled"; session: Session; stamp: Stamp; by: L; sourceVersion?: Stamp; refs?: Ref[]; acted?: boolean; landing?: Landing<C>; keepDraft?: boolean; kept?: D | null; flag?: string }
  | { kind: "drafted"; session: Session; stamp: Stamp; draft: D; landing?: Landing<C>; kept: D | null }
  | { kind: "question"; session: Session; question: Question; draft: D | null }
  | { kind: "failed"; session: Session | null; stamp: Stamp; error?: FailureError | null; why?: string }
  | { kind: "noted"; session: Session; why: string }
  | { kind: "parked"; session: Session; stamp: Stamp; assignmentId: string; waitsOn: WaitsOn; reason: string }
  | { kind: "retired"; session: null }
  | { kind: "acted"; stamp?: Stamp }
  | { kind: "cleared"; session: Session; clears: L; instruction: Said }

export const without = <L extends string, V>(record: Partial<Record<L, V>>, lane: L): Partial<Record<L, V>> => {
  const { [lane]: _, ...rest } = record
  return rest as Partial<Record<L, V>>
}
const withRefs = (standing: Ref[], added: Ref[] = []): Ref[] => [...standing.filter((ref) => !added.some((next) => isSameRef(ref, next))), ...added]
const withSession = <L extends string>(sessions: Partial<Record<L, Session>>, lane: L, session: Session | null): Partial<Record<L, Session>> =>
  session === null ? without(sessions, lane) : { ...sessions, [lane]: session }
const withLanding = <L extends string, C extends string>(standing: Landed<L, C> | null, landing: Landing<C> | undefined, by: L, stamp: Stamp): Landed<L, C> | null => {
  if (landing !== undefined) return { ...landing, by, stamp }
  const isSuperseded = standing !== null && standing.by === by && standing.stamp === stamp
  return isSuperseded ? null : standing
}

export const landingOf = <D, L extends string, C extends string>(outcome: Outcome<D, L, C>): (Landing<C> & { stamp: Stamp; session: Session }) | null => {
  if (outcome.kind !== "handled" && outcome.kind !== "drafted") return null
  if (outcome.landing === undefined) return null
  return { ...outcome.landing, stamp: outcome.stamp, session: outcome.session }
}

export const heardBy = <D, L extends string, C extends string>(memory: Memory<D, L, C>, sessionId: string, said: Said | null): Memory<D, L, C> => {
  if (said === null) return memory
  const standing = memory.heardWords !== null && memory.heardWords.text === said.text ? memory.heardWords.sessions.filter((id) => id !== sessionId) : []
  return { ...memory, heardWords: { text: said.text, sessions: [...standing, sessionId] } }
}
export const unheardBy = <D, L extends string, C extends string>(memory: Memory<D, L, C>, sessionId: string, said: Said | null): Said | null =>
  said !== null && memory.heardWords !== null && memory.heardWords.text === said.text && memory.heardWords.sessions.includes(sessionId) ? null : said

const unparked = <L extends string>(parked: Parked<L> | null, lane: L): Parked<L> | null => (parked?.lane === lane ? null : parked)

const releaseAfter = <L extends string>(released: Released<L> | null, lane: L): Released<L> | null => (released !== null && released.by === lane ? null : released)

const retired = <D, L extends string, C extends string>({ handled, handledSources, acted, actedAt, mutedAt, pressedFor, uncertainEffects, unledgered, unstopped, lastAssignments }: Memory<D, L, C>): Memory<D, L, C> =>
  ({ ...emptyMemory<D, L, C>(), handled, handledSources, acted, actedAt, mutedAt, pressedFor, uncertainEffects, unledgered, unstopped, lastAssignments })

export const workerDiedWords = (label: string, lane: string): string => `${label}'s ${lane} worker died; its work was let go.`
const WORKER_DIED = /'s (\S+) worker died; its work was let go\.$/

export const STALLED_WITHOUT_A_WORD = "stalled without a word"
export const QUIT_WITHOUT_REPORTING = "quit without reporting"
const turnEndFailureOf = (ended: TurnEnd): string | null => {
  if (ended.kind === "interrupted" && ended.by !== "person") return "its turn was interrupted"
  if (ended.kind === "exited" && ended.code !== 0) return `its program exited with code ${ended.code ?? "unknown"}`
  return null
}
const turnEndWordOf = (session: Session | null): string | null =>
  session?.turnEnd === undefined ? null : turnEndFailureOf(session.turnEnd)
const failedWhyOfOutcome = (outcome: Extract<Outcome<unknown, string>, { kind: "failed" }>): string =>
  (outcome.why ?? outcome.error?.message ?? turnEndWordOf(outcome.session) ?? (outcome.session === null ? STALLED_WITHOUT_A_WORD : QUIT_WITHOUT_REPORTING)).slice(0, 160)

export const remember = <D, L extends string, C extends string>(memory: Memory<D, L, C>, outcome: Outcome<D, L, C>, lane: L): Memory<D, L, C> => {
  if (outcome.kind === "acted") return { ...memory, mode: "off", acted: outcome.stamp === undefined ? memory.acted : { ...memory.acted, [lane]: outcome.stamp } }
  if (outcome.kind === "retired") return retired(memory)
  if (outcome.kind === "noted") return { ...memory, released: releaseAfter(memory.released, lane), sessions: withReportedFailure(memory.sessions, lane, outcome.why) }
  const sessions = withSession(memory.sessions, lane, outcome.session)
  const settled: Memory<D, L, C> = { ...memory, mode: "off", pending: null, actionError: null, pressed: false, asked: false, sessions, draft: null, question: null, instruction: null, writes: true, heardWords: null, released: releaseAfter(memory.released, lane), parked: unparked(memory.parked, lane), ...NO_FAILURE }
  switch (outcome.kind) {
    case "started":  return { ...heardBy(memory, outcome.session.id, outcome.relayed), mode: "off", pending: null, actionError: null, parked: unparked(memory.parked, lane), sessions: outcome.from === undefined ? sessions : without(sessions, outcome.from) }
    case "failed": {
      const standing = memory.failures[lane]
      const count = standing?.at === outcome.stamp ? standing.count + 1 : 1
      const retryable = outcome.error?.retryable !== false
      const failure: Failure = { at: outcome.stamp, count, why: failedWhyOfOutcome(outcome), retryable, by: outcome.error?.category === "station" ? "station" : "worker", limitsKnown: true }
      const session = outcome.session === null ? null : { ...outcome.session, running: false }
      return { ...settled, sessions: withSession(memory.sessions, lane, session), pressed: memory.pressed && retryable && count < attemptsOf(memory, failure), asked: memory.asked, failures: { ...memory.failures, [lane]: failure }, draft: memory.draft, question: memory.question, instruction: memory.instruction, writes: memory.writes, heardWords: memory.heardWords }
    }
    case "parked":   return { ...settled, draft: memory.draft, parked: { lane, assignmentId: outcome.assignmentId, waitsOn: outcome.waitsOn, stamp: outcome.stamp, reason: outcome.reason, met: false, pressed: memory.pressed && (memory.pressedFor === null || memory.pressedFor === lane) } }
    case "question": return { ...settled, question: outcome.question, draft: outcome.draft, instruction: memory.instruction, writes: memory.writes, heardWords: memory.heardWords }
    case "drafted":  return { ...settled, draft: outcome.draft, kept: outcome.kept ?? memory.kept, landing: withLanding(memory.landing, outcome.landing, lane, outcome.stamp) }
    case "handled":  return { ...settled, actionError: outcome.flag ?? null, draft: outcome.keepDraft === true ? memory.draft : null, kept: outcome.kept ?? memory.kept, handled: { ...memory.handled, [outcome.by]: outcome.stamp }, handledSources: outcome.sourceVersion === undefined ? without(memory.handledSources, outcome.by) : { ...memory.handledSources, [outcome.by]: outcome.sourceVersion }, refs: withRefs(memory.refs, outcome.refs), landing: outcome.keepDraft === true && memory.draft !== null ? memory.landing : withLanding(memory.landing, outcome.landing, outcome.by, outcome.stamp) }
    case "cleared":  return { ...settled, sessions: without(memory.sessions, lane), handled: without(memory.handled, outcome.clears), handledSources: without(memory.handledSources, outcome.clears), pressedFor: outcome.clears, instruction: outcome.instruction, landing: null }
  }
}

const withReportedFailure = <L extends string>(sessions: Partial<Record<L, Session>>, lane: L, why: string): Partial<Record<L, Session>> => {
  const session = sessions[lane]
  return session === undefined ? sessions : { ...sessions, [lane]: { ...session, reportedFailure: why } }
}

export const NOTHING_CHANGED = "its turn ended with nothing changed"
export const NOTHING_CHANGED_AFTER_REMINDER = "its turn ended with nothing changed after a reminder"
export const wokenAt = (session: Session, progress: string): Session => {
  const { reportedFailure: _, ...rest } = session
  return { ...rest, progress }
}
export const isUnobserved = (session: Session): boolean =>
  session.offBoard === true && session.alive !== false && session.turnEnd === undefined && session.error === undefined
export const unreportedSeenOf = (session: Session, failure: Failure): string => {
  if (session.seenLive !== true) return "its session was never seen running"
  return failure.why === QUIT_WITHOUT_REPORTING ? "its session ended without a report" : "its turn ended without a report"
}
export const isStoppedByPerson = (session: Session): boolean => session.turnEnd?.kind === "interrupted" && session.turnEnd.by === "person"
export const hasMovedNothing = (session: Session, progress: string): boolean => session.progress === progress

export const endedTurn = <D, L extends string, C extends string>(memory: Memory<D, L, C>, lane: L, session: Session): Memory<D, L, C> =>
  ({ ...memory, mode: "off", pending: null, actionError: null, sessions: withSession(memory.sessions, lane, { ...session, running: false }), released: releaseAfter(memory.released, lane) })

export const asReported = <D, L extends string, C extends string>(outcome: Outcome<D, L, C>): Outcome<D, L, C> => {
  if (outcome.kind === "acted" || outcome.kind === "retired" || outcome.kind === "noted" || outcome.session === null) return outcome
  return { ...outcome, session: { ...outcome.session, reported: true } }
}

export const unstarted = <D, L extends string, C extends string>(memory: Memory<D, L, C>, actionError: string): Memory<D, L, C> =>
  ({ ...memory, pending: null, actionError })

export const refused = <D, L extends string, C extends string>(memory: Memory<D, L, C>, why: string): Memory<D, L, C> =>
  ({ ...memory, refusal: { why } })
export const heard = <D, L extends string, C extends string>(memory: Memory<D, L, C>): Memory<D, L, C> =>
  ({ ...memory, refusal: null })
export const refusalOf = <D, L extends string, C extends string>(memory: Memory<D, L, C>): Refusal => memory.refusal ?? NO_REFUSAL

export const presses = {
  press:    <D, L extends string, C extends string>(m: Memory<D, L, C>, lane: L, words: Said | null, undoes: L | null = null, writes = true): Memory<D, L, C> =>
    ({ ...m, pressed: true, pressedFor: lane, asked: false, instruction: words ?? m.instruction, writes, question: null, handled: undoes === null ? m.handled : without(m.handled, undoes), handledSources: undoes === null ? m.handledSources : without(m.handledSources, undoes) }),
  ask:      <D, L extends string, C extends string>(m: Memory<D, L, C>, lane: L, words: Said, undoes: L | null, writes = true): Memory<D, L, C> =>
    ({ ...presses.press(m, lane, words, undoes, writes), asked: true }),
  undo:     <D, L extends string, C extends string>(m: Memory<D, L, C>, lane: L): Memory<D, L, C> => ({ ...m, handled: without(m.handled, lane), handledSources: without(m.handledSources, lane) }),
  answer:   <D, L extends string, C extends string>(m: Memory<D, L, C>, said: Said): Memory<D, L, C> => ({ ...m, pressed: true, pressedFor: null, asked: false, instruction: said, question: null }),
  mute:     <D, L extends string, C extends string>(m: Memory<D, L, C>, at: Stamp | "*"): Memory<D, L, C> => ({ ...m, mutedAt: at }),
  unmute:   <D, L extends string, C extends string>(m: Memory<D, L, C>): Memory<D, L, C> => ({ ...m, mutedAt: null }),
  discard:  <D, L extends string, C extends string>(m: Memory<D, L, C>): Memory<D, L, C> => ({ ...m, draft: null, kept: null }),
  release:  <D, L extends string, C extends string>(m: Memory<D, L, C>, by: L, stamp: Stamp): Memory<D, L, C> => ({ ...m, released: { by, stamp } }),
  postDone: <D, L extends string, C extends string>(m: Memory<D, L, C>, stamp: Stamp, by: L): Memory<D, L, C> => ({ ...m, draft: null, handled: { ...m.handled, [by]: stamp } }),
  stopped:  <D, L extends string, C extends string>(m: Memory<D, L, C>, lanes: readonly L[], keeps = false): Memory<D, L, C> =>
    ({ ...m, pressed: false, pending: null, actionError: null, refusal: null, sessions: lanes.filter((lane) => isRunning(m.sessions[lane])).reduce((sessions, lane) => (keeps ? { ...sessions, [lane]: { ...sessions[lane]!, reported: true } } : without(sessions, lane)), m.sessions) }),
  adopt:    <D, L extends string, C extends string>(m: Memory<D, L, C>, lane: L, session: Session): Memory<D, L, C> => ({ ...m, pressed: true, pressedFor: null, asked: false, sessions: { ...m.sessions, [lane]: session } }),
} as const

export const isRunning = (session: Session | null | undefined) => session?.running === true
export const hasEndedByItself = (session: Session): boolean =>
  session.offBoard !== true && session.error === undefined &&
  session.turnEnd !== undefined && turnEndFailureOf(session.turnEnd) === null
export const sessionsOf = <D, L extends string, C extends string>(memory: Memory<D, L, C>): [L, Session][] => Object.entries(memory.sessions) as [L, Session][]
export const cardRefusalOf = <D, L extends string, C extends string>(memory: Memory<D, L, C>): string | null =>
  sessionsOf(memory).find(([, session]) => session.cardRefused !== undefined)?.[1].cardRefused ?? null
export const ANSWER_KEPT = "The Worker that asked is gone; your answer goes to the next one"
const asSentence = (text: string): string => /[.?!]$/.test(text) ? text : `${text}.`
const pickedIn = (question: Question, said: Said): string => {
  const who = said.by === "agent" ? said.callsign : "Brian"
  const option = question.options.find((candidate) => candidate.label === said.text)
  if (option === undefined) return `${who} answered: ${asSentence(said.text)}`
  return `${who} chose: ${asSentence(option.label)} ${option.consequence}`
}
export const answerForNext = <D, L extends string, C extends string>(memory: Memory<D, L, C>, said: Said): Said => {
  const answered = memory.question === null ? said.text : `You asked: ${asSentence(memory.question.text)} ${pickedIn(memory.question, said)}`
  return { by: "station", text: memory.instruction === null ? answered : `${memory.instruction.text}\n${answered}` }
}

export const currentSession = <D, L extends string, C extends string>(memory: Memory<D, L, C>): Session | null =>
  sessionsOf(memory).map(([, session]) => session).sort((a, b) => Number(b.running) - Number(a.running) || b.lastActiveAt - a.lastActiveAt)[0] ?? null
export const isBusy = <D, L extends string, C extends string>(memory: Memory<D, L, C>) => sessionsOf(memory).some(([, session]) => isRunning(session))
export const isWaitingForMemory = <D, L extends string, C extends string>(memory: Memory<D, L, C>) => sessionsOf(memory).some(([, session]) => isRunning(session) && session.waitingForMemory === true && session.reported !== true)
export const isStopping = <D, L extends string, C extends string>(memory: Memory<D, L, C>) => isBusy(memory) && sessionsOf(memory).filter(([, session]) => isRunning(session)).every(([, session]) => session.reported === true)
export const asReadBy = <D, L extends string, C extends string>(memory: Memory<D, L, C>, lane: L): Memory<D, L, C> =>
  memory.pressedFor === null || memory.pressedFor === lane ? memory : { ...memory, pressed: false }
export const isNeverReported = <D, L extends string, C extends string>(memory: Memory<D, L, C>, failure: Failure): boolean =>
  memory.refusal === null && (failure.why === QUIT_WITHOUT_REPORTING || failure.why === NOTHING_CHANGED || failure.why === NOTHING_CHANGED_AFTER_REMINDER)
const REMINDED_STRIKES = 1
const attemptsOf = <D, L extends string, C extends string>(memory: Memory<D, L, C>, failure: Failure): number => {
  if (!isNeverReported(memory, failure)) return MAX_ATTEMPTS
  return failure.why === NOTHING_CHANGED_AFTER_REMINDER ? REMINDED_STRIKES : MAX_UNREPORTED_BRIEFS
}
const isGivenUp = <D, L extends string, C extends string>(memory: Memory<D, L, C>, failure: Failure | undefined, stamp: Stamp): failure is Failure =>
  failure !== undefined && failure.at === stamp && (!failure.retryable || failure.count >= attemptsOf(memory, failure))
/** The lanes whose workers gave up at this stamp, each with its failure. */
export const givenUpAt = <D, L extends string, C extends string>(memory: Memory<D, L, C>, stamp: Stamp): [L, Failure][] =>
  (Object.entries(memory.failures) as [L, Failure | undefined][]).filter((entry): entry is [L, Failure] => isGivenUp(memory, entry[1], stamp))
export const hasGivenUp = <D, L extends string, C extends string>(memory: Memory<D, L, C>, stamp: Stamp): boolean => givenUpAt(memory, stamp).length > 0
export const hasLaneGivenUp = <D, L extends string, C extends string>(memory: Memory<D, L, C>, stamp: Stamp, lane: L): boolean => isGivenUp(memory, memory.failures[lane], stamp)
export const isMutedAt = <D>(memory: Memory<D>, stamp: Stamp) => memory.mutedAt === "*" || memory.mutedAt === stamp
export const isHandledBy = <D, L extends string, C extends string>(memory: Memory<D, L, C>, stamp: Stamp, lane: L) => memory.handled[lane] === stamp
export const isHandledFor = <D, L extends string, C extends string>(memory: Memory<D, L, C>, lane: L) => memory.handled[lane] !== undefined
export const NO_WORD: Landing<never> = { land: false, why: "", heldFor: [] }
export const wordOf = <D, L extends string, C extends string>(memory: Memory<D, L, C>): Landing<C> => memory.landing ?? NO_WORD
export const heldWordOf = (word: string, landing: Pick<Landing, "why">): string => (landing.why === NO_WORD.why ? word : `${word} · held: ${landing.why}`)
export const hasLandedAt = <D, L extends string, C extends string>(memory: Memory<D, L, C>, stamp: Stamp, lane: L) => memory.landing !== null && memory.landing.land && memory.landing.by === lane && memory.landing.stamp === stamp
export const isReleasedAt = <D, L extends string, C extends string>(memory: Memory<D, L, C>, stamp: Stamp, lane: L) => memory.released !== null && memory.released.by === lane && memory.released.stamp === stamp
export const isHeldAt = <D, L extends string, C extends string>(memory: Memory<D, L, C>, stamp: Stamp, lane: L) => memory.landing !== null && !memory.landing.land && memory.landing.by === lane && memory.landing.stamp === stamp && !isReleasedAt(memory, stamp, lane)

const STALL_MS = 20 * 60_000
const CEILING_MS = 120 * 60_000
export const isAbandoned = (session: Session, now: number) => !session.running && now - session.lastActiveAt > STALL_MS
export const isPastCeiling = (session: Session, now: number) => now - session.startedAt > CEILING_MS
export const waitingOf = (alive: boolean, wait: { readonly until: string | null }): Pick<Session, "waitingForAgent" | "waitingUntil" | "alive"> =>
  ({ waitingForAgent: true, alive, ...(typeof wait.until === "string" ? { waitingUntil: Date.parse(wait.until) } : {}) })
const isWaitingForAgent = (session: Session, now: number) =>
  session.waitingForAgent === true && session.alive !== false && (session.waitingUntil === undefined || session.waitingUntil > now)
export const isStalled = (session: Session, now: number) =>
  session.running && !isWaitingForAgent(session, now) && ((session.waitingForMemory !== true && session.heldBy === null && now - session.lastActiveAt > STALL_MS) || isPastCeiling(session, now))


export type Switches<W extends string> = Record<W, Mode>
export type PersistedState<D, W extends string> = { version: number; switches: Switches<W>; memories: Record<string, Memory<D>>; engine: Ledger }

const INDENT = "  "
const textsAt = new Map<number, WeakMap<object, string>>()
const textAt = (value: unknown, depth: number): string => {
  if (typeof value !== "object" || value === null) return JSON.stringify(value)
  const texts = textsAt.get(depth) ?? new WeakMap<object, string>()
  textsAt.set(depth, texts)
  const known = texts.get(value)
  if (known !== undefined) return known
  const text = JSON.stringify(value, null, INDENT).replaceAll("\n", `\n${INDENT.repeat(depth)}`)
  texts.set(value, text)
  return text
}
const objectText = (entries: readonly (readonly [string, string])[], depth: number): string => entries.length === 0
  ? "{}"
  : `{\n${entries.map(([key, text]) => `${INDENT.repeat(depth + 1)}${JSON.stringify(key)}: ${text}`).join(",\n")}\n${INDENT.repeat(depth)}}`
const arrayText = (items: readonly object[], depth: number): string => items.length === 0
  ? "[]"
  : `[\n${items.map((item) => `${INDENT.repeat(depth + 1)}${textAt(item, depth + 1)}`).join(",\n")}\n${INDENT.repeat(depth)}]`
const memoriesText = <D>(memories: Map<Key, Memory<D>>): string => {
  const byKey = new Map([...memories].map(([key, memory]) => [String(key), memory] as const))
  return objectText(Object.keys(Object.fromEntries(byKey)).map((key) => [key, textAt(byKey.get(key), 2)] as const), 1)
}
const engineText = (engine: Ledger): string =>
  objectText(Object.entries(engine).map(([key, value]) => [key, key === "assignments" || key === "receipts" ? arrayText(value as readonly object[], 2) : textAt(value, 2)] as const), 1)

export const encodeState = <D, W extends string>(version: number, memories: Map<Key, Memory<D>>, switches: Switches<W>, engine: Ledger): string =>
  objectText([["version", JSON.stringify(version)], ["switches", textAt(switches, 1)], ["memories", memoriesText(memories)], ["engine", engineText(engine)]], 0)

const modeOf = (value: unknown): Mode => (value === "on" ? "on" : "off")

const bindingIn = (value: unknown): value is ExecutionBinding => {
  if (typeof value !== "object" || value === null) return false
  const binding = value as Record<string, unknown>
  if (typeof binding.sessionId !== "string" || binding.sessionId.length === 0) return false
  return typeof binding.assignmentId === "string" && binding.assignmentId.length > 0 && ["running", "ready", "drafted", "completed"].includes(String(binding.phase))
}

const heldBindingIn = (value: unknown): value is HeldBinding => {
  return bindingIn(value) && (value.phase === "ready" || value.phase === "drafted")
}

const uncertainIn = (value: unknown): value is UncertainEffect<string> => {
  if (typeof value !== "object" || value === null) return false
  const claim = value as Record<string, unknown>
  if (typeof claim.lane !== "string" || claim.lane.length === 0 || typeof claim.assignmentId !== "string" && claim.assignmentId !== null) return false
  if (claim.claimedAt !== undefined && claim.claimedAt !== null && typeof claim.claimedAt !== "number") return false
  if (claim.kind === "manual") {
    if (claim.status !== "uncertain" && claim.status !== "resolved") return false
    const intent = claim.intent
    if (intent !== null && (typeof intent !== "object" || Array.isArray(intent) || typeof (intent as Record<string, unknown>).kind !== "string" || (intent as EffectIntent).kind.length === 0 || typeof (intent as Record<string, unknown>).payload !== "string")) return false
    return typeof claim.assignmentId === "string" && claim.assignmentId.length > 0 && typeof claim.created === "boolean"
  }
  return claim.kind === "report" && typeof claim.sessionId === "string" && claim.sessionId.length > 0 && (claim.status === "processing" || claim.status === "committed" || claim.status === "uncertain" || claim.status === "acknowledging")
}

const known = <D, L extends string, C extends string>(raw: Record<string, unknown>): Memory<D, L, C> => {
  const empty = emptyMemory<D, L, C>()
  const memory = { ...empty, ...Object.fromEntries(Object.entries(raw).filter(([field]) => field in empty)) } as Memory<D, L, C>
  if (typeof raw.bindings !== "object" || raw.bindings === null || Array.isArray(raw.bindings) || !Object.values(raw.bindings).every(bindingIn)) throw new Error("Invalid lane execution bindings")
  if (typeof raw.heldBindings !== "object" || raw.heldBindings === null || Array.isArray(raw.heldBindings) || !Object.values(raw.heldBindings).every(heldBindingIn)) throw new Error("Invalid held assignment bindings")
  if ((typeof raw.reserved !== "object" || raw.reserved === null || Array.isArray(raw.reserved) || !Object.values(raw.reserved).every((id) => typeof id === "string" && id.length > 0))) throw new Error("Invalid lane assignment reservations")
  if (typeof raw.uncertainEffects !== "object" || raw.uncertainEffects === null || Array.isArray(raw.uncertainEffects)) throw new Error("Invalid uncertain effect history")
  if (!Object.entries(memory.uncertainEffects).every(([id, value]) => id.length > 0 && uncertainIn(value))) throw new Error("Invalid uncertain effect history")
  memory.uncertainEffects = Object.fromEntries(Object.entries(memory.uncertainEffects).map(([id, claim]) => [id, { ...claim, claimedAt: claim.claimedAt ?? null }]))
  if (!Array.isArray(memory.unledgered) || !memory.unledgered.every((record) => isRecord(record) && typeof record.lane === "string" && typeof record.stamp === "string")) throw new Error("Invalid unledgered landings")
  if (!isRecord(memory.lastAssignments) || !Object.values(memory.lastAssignments).every((last) => isRecord(last) && typeof last.lane === "string" && typeof last.assignmentId === "string" && typeof last.head === "string")) throw new Error("Invalid last assignments")
  if (!Array.isArray(memory.unstopped) || !memory.unstopped.every((session) => isRecord(session) && typeof session.id === "string")) throw new Error("Invalid sessions still to stop")
  return { ...memory, actionError: standingActionError(memory), instruction: instructionIn(memory.instruction), writes: memory.writes !== false, heardWords: heardIn(memory.heardWords), troubles: troublesIn<L>(memory.troubles), question: questionIn(memory.question), failures: failuresIn<L>(memory.failures), parked: parkedIn<L>(memory.parked) }
}

const standingActionError = <D, L extends string, C extends string>(memory: Memory<D, L, C>): string | null => {
  const error = memory.actionError
  if (error === null || error.startsWith(CARD_REFUSAL_PREFIX)) return null
  const lane = WORKER_DIED.exec(error)?.[1] as L | undefined
  if (lane === undefined) return error
  const isHeld = (memory.bindings[lane] !== undefined && memory.bindings[lane].phase !== "completed") || memory.reserved[lane] !== undefined || isRunning(memory.sessions[lane])
  return isHeld ? error : null
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value)

const brianWordsIn = (value: unknown): BrianWords | null =>
  isRecord(value) && typeof value.quote === "string" && typeof value.to === "string" ? { quote: value.quote, to: value.to } : null

/** An instruction written before it named who said it is plain words, and an
 *  agent's written before it carried a callsign names nobody: both ride the
 *  brief as the station's. */
const instructionIn = (value: unknown): Said | null => {
  if (value === null) return null
  if (typeof value === "string") return { text: value, by: "station" }
  if (!isRecord(value) || typeof value.text !== "string") throw new Error("Invalid lane instruction")
  if (value.by === "user" || value.by === "station") return { text: value.text, by: value.by }
  if (value.by === "agent" && typeof value.callsign === "string") return { text: value.text, by: "agent", callsign: value.callsign, sessionId: typeof value.sessionId === "string" ? value.sessionId : null, brian: brianWordsIn(value.brian) }
  if (value.by === "agent") return { text: value.text, by: "station" }
  throw new Error("Invalid lane instruction")
}

const troubleIn = <L extends string>(value: unknown): Trouble<L> => {
  if (isRecord(value) && (TROUBLE_KINDS as readonly unknown[]).includes(value.kind) && (value.lane === null || typeof value.lane === "string") && typeof value.at === "string" && typeof value.since === "number" && typeof value.attempts === "number" && typeof value.retryable === "boolean" && typeof value.why === "string" && typeof value.wait === "number" && typeof value.routed === "boolean" && (value.configuration === undefined || typeof value.configuration === "string")) return value as Trouble<L>
  throw new Error("Invalid lane trouble")
}
const troublesIn = <L extends string>(value: unknown): Trouble<L>[] => {
  if (!Array.isArray(value)) throw new Error("Invalid lane trouble")
  return value.map((each) => troubleIn<L>(each))
}

const questionIn = (value: unknown): Question | null => {
  if (value === null) return null
  if (!isRecord(value) || typeof value.text !== "string" || (value.options !== undefined && !Array.isArray(value.options))) throw new Error("Invalid lane question")
  return { text: value.text, options: (value.options ?? []) as QuestionOption[] }
}

const failuresIn = <L extends string>(value: unknown): Partial<Record<L, Failure>> => {
  if (!isRecord(value)) throw new Error("Invalid lane failures")
  return Object.fromEntries(Object.entries(value).map(([lane, failure]) => [lane, failureIn(failure)])) as Partial<Record<L, Failure>>
}

const failureIn = (value: unknown): Failure => {
  if (!isRecord(value) || typeof value.at !== "string" || typeof value.count !== "number" || typeof value.why !== "string" || typeof value.retryable !== "boolean") throw new Error("Invalid lane failure")
  if (value.by !== undefined && value.by !== "worker" && value.by !== "station") throw new Error("Invalid lane failure")
  return { at: value.at, count: value.count, why: value.why, retryable: value.retryable, by: value.by ?? "worker", limitsKnown: value.limitsKnown === true }
}

const waitsOnIn = (value: unknown): WaitsOn => {
  if (isRecord(value) && value.kind === "pr-merged" && typeof value.pr === "number") return { kind: "pr-merged", pr: value.pr }
  if (isRecord(value) && value.kind === "lease-ready" && typeof value.requestId === "string") return { kind: "lease-ready", requestId: value.requestId }
  if (isRecord(value) && value.kind === "checker-back" && typeof value.at === "number") return { kind: "checker-back", at: value.at }
  if (isRecord(value) && value.kind === "decision-saved" && typeof value.sessionId === "string" && typeof value.since === "number" && typeof value.failed === "string") return { kind: "decision-saved", sessionId: value.sessionId, since: value.since, failed: value.failed }
  throw new Error("Invalid lane parking")
}

const parkedIn = <L extends string>(value: unknown): Parked<L> | null => {
  if (value === null) return null
  if (!isRecord(value) || typeof value.lane !== "string" || typeof value.assignmentId !== "string" || typeof value.stamp !== "string" || typeof value.reason !== "string" || typeof value.met !== "boolean" || typeof value.pressed !== "boolean") throw new Error("Invalid lane parking")
  return { lane: value.lane as L, assignmentId: value.assignmentId, waitsOn: waitsOnIn(value.waitsOn), stamp: value.stamp, reason: value.reason, met: value.met, pressed: value.pressed }
}

const heardIn = (value: unknown): HeardWords | null => {
  if (value === null) return null
  if (isRecord(value) && typeof value.text === "string" && Array.isArray(value.sessions) && value.sessions.every((id) => typeof id === "string")) return { text: value.text, sessions: value.sessions }
  throw new Error("Invalid lane heard words")
}

export type StateSpec<W extends string, K extends Key> = { name: string; path: string; version: number; keyOf: (key: string) => K; switches: readonly W[] }

export const decodeState = <D, W extends string, K extends Key, L extends string = string, C extends string = string>(text: string, spec: StateSpec<W, K>): { memories: Map<K, Memory<D, L, C>>; switches: Switches<W>; engine: Ledger } => {
  const raw = parseJsonFile(spec.path, text) as PersistedState<D, W>
  if (raw.version > spec.version) throw new Error(`${spec.name} is version ${raw.version}; this build reads ${spec.version}`)
  if (raw.engine === undefined) throw new Error(`${spec.name} was written by an older Tend and carries no rules ledger. Stop its workers in that build, then rename ${spec.name} away and start this one again.`)
  const engine = decodeLedger(raw.engine)
  const unheld = (memory: Memory<D, L, C>): Memory<D, L, C> => ({ ...memory, sessions: Object.fromEntries(sessionsOf(memory).map(([lane, session]) => [lane, { ...session, heldBy: null }])) as Partial<Record<L, Session>> })
  const memories = new Map<K, Memory<D, L, C>>(Object.entries(raw.memories).map(([key, memory]) => [spec.keyOf(key), unheld(known<D, L, C>(memory as Record<string, unknown>))]))
  for (const memory of memories.values()) {
    for (const binding of Object.values(memory.bindings) as ExecutionBinding[]) if (!engine.assignments.some((entry) => entry.id === binding.assignmentId)) throw new Error("Unknown persisted lane assignment")
    for (const binding of Object.values(memory.heldBindings) as HeldBinding[]) if (!engine.assignments.some((entry) => entry.id === binding.assignmentId && entry.status !== "abandoned")) throw new Error("Unknown held assignment")
    for (const assignmentId of Object.values(memory.reserved)) if (!engine.assignments.some((entry) => entry.id === assignmentId)) throw new Error("Unknown persisted lane reservation")
    for (const claim of Object.values(memory.uncertainEffects)) if (claim.assignmentId !== null && !engine.assignments.some((entry) => entry.id === claim.assignmentId)) throw new Error("Unknown uncertain effect assignment")
  }
  return {
    memories,
    switches: Object.fromEntries(spec.switches.map((name) => [name, modeOf(raw.switches?.[name])])) as Switches<W>,
    engine,
  }
}
