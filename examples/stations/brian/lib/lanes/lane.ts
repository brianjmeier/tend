
import { asReadBy, hasGivenUp, unheardBy, isBusy, isHandledBy, isHandledFor, isMutedAt, isRunning, isStopping, sessionsOf, type LedgerRecord, type Mode, type Outcome, type Ref, type Refusal, type Remembered, type Session, type Stamp } from "./memory"
import { doesPass, rule, wait, type Rule, type Skip } from "../rules-engine/rules"
import type { Execution } from "./bridge"
import type { Assignment } from "../rules-engine"
import { isParkedAt, withChangeOpening } from "./parking"

export type CallerKind = "user" | "agent"
/** Brian's own words Safety found for an agent's press, and the session he said them to. */
export type BrianWords = { quote: string; to: string }
/** An agent speaks from its session, which hears how its press ended; `brian` holds his words when Safety found them, so the press counts as his ask. */
export type Speaker = { by: "user" } | { by: "agent"; callsign: string; sessionId: string | null; brian: BrianWords | null } | { by: "station" }
export type Said = Speaker & { text: string }
export const saidOf = (text: string | null, speaker: Speaker): Said | null => (text === null ? null : { ...speaker, text })
export const personsWords = (said: Said | null): Said | null => (said !== null && said.by === "user" ? said : null)
export const othersWords = (said: Said | null): string | null => {
  if (said === null || said.by === "user") return null
  if (said.by === "station") return said.text
  return said.brian === null ? `${said.callsign} says: ${said.text}` : `Brian, in words to ${said.brian.to}: “${said.brian.quote}”\n${said.callsign} says, for him: ${said.text}`
}

export type Workers = {
  findOrCreate: (remembered: Session | null, input: { goal: string; branch: string; refs?: Ref[]; model?: string; thinkingLevel?: string; checkout?: string }) => Promise<{ session: Session; isNew: boolean }>
  /** `requestId` names this one logical send: a retry of it with the same
   *  words goes once; a different send never shares it. */
  send: (session: Session, body: string, tags: string[], requestId: string) => Promise<void>
  relay: (session: Session, said: Said) => Promise<void>
  stop: (session: Session) => Promise<void>
  retire: (session: Session) => Promise<void>
  abort?: (session: Session) => Promise<void>
  compact?: (session: Session) => Promise<void>
}

export type LaneIo<R> = {
  settings: { me: string; capacity: number; statePath: string }
  configuration: () => string | null
  now: () => number
  file: { read: (path: string) => Promise<string | null>; write: (path: string, text: string) => Promise<void>; exists: (path: string) => Promise<boolean> }
  roster: () => Promise<Session[]>
  workers: Workers
  reports: {
    take: (session: Session) => Promise<R | null>
    peek?: (session: Session) => Promise<{ id: string; report: R } | null>
    ack?: (id: string) => Promise<void>
  }
  ledger: { append: (record: LedgerRecord) => Promise<void> }
  warn: (line: string) => void
}

export type Handoff<S, L extends string> = (from: L, to: L, subject: S) => Session | null
export const fresh = <S, L extends string>(): Handoff<S, L> => () => null

export type Lane<S, D, Io, W extends string = string, L extends string = string, C extends string = string> = {
  readonly name: L
  readonly switch: W | null
  readonly needsWorker: boolean
  readonly rules: readonly Rule<S>[]
  /** What a subject must pass before this lane's worker hears words that are not the person's own: an agent's, or the station's. */
  readonly hears: readonly Rule<S>[]
  readonly work: (subject: S, io: Io, handoff: Handoff<S, L>, execution: Execution) => Promise<Outcome<D, L, C>>
  readonly ownsSessions?: boolean
  /** At most this many subjects start work in one tick, in `startOrder`. */
  readonly startsPerTick?: { readonly count: number; readonly startOrder: (a: S, b: S) => number }
  /** The one short message a press with words sends, in place of the brief, to this lane's worker already briefed at the subject's stamp: the words when they are not the person's own, the new assignment and how to report it. */
  readonly rebrief: ((subject: S, said: Said | null, assignment: Assignment, io: Io) => string) | null
}

export const doesOwnSessions = <S, D, Io>(lane: Pick<Lane<S, D, Io>, "ownsSessions">) => lane.ownsSessions !== false

const readAtOf = <S extends Remembered<unknown>>(subject: S) => subject.readAt ?? Infinity
export const hasCaughtUp = <S extends Remembered<unknown>>(subject: S) => readAtOf(subject) > subject.memory.actedAt

export const pressSkip = <F>(subjectOf: (facts: F) => { memory: { pressed: boolean } }): Skip<F> => ({ reason: "press", when: (facts) => subjectOf(facts).memory.pressed })
export const skipOnPress = <S extends { memory: { pressed: boolean } }, I>(check: Rule<S, I>): Rule<S, I> => ({ ...check, skip: pressSkip((subject: S) => subject) })

export const memoryRules = <S extends Remembered<unknown, L>, L extends string = string>(stampOf: (subject: S) => Stamp, source = "the source") => ({
  isCaughtUp:        wait<S>("isCaughtUp",        `${source} has not caught up`, hasCaughtUp),
  isNotMuted:        rule<S>("isNotMuted",        "muted",                     (s) => !isMutedAt(s.memory, stampOf(s))),
  isNotStopping:     wait<S>("isNotStopping",     "stopping",                  (s) => !isStopping(s.memory)),
  isNotWaitingOnSubWorker: wait<S>("isNotWaitingOnSubWorker", "waiting on its sub-Worker", (s) => sessionsOf(s.memory).every(([, session]) => session.heldBy === null)),
  isNotBusy:         rule<S>("isNotBusy",         "a worker is on it",         (s) => !isBusy(s.memory) || isStopping(s.memory)),
  hasSession:        rule<S>("hasSession",        "no worker",                 (s) => sessionsOf(s.memory).length > 0),
  hasNoOpenQuestion: rule<S>("hasNoOpenQuestion", "asks you",                  (s) => s.memory.question === null),
  hasNoDraft:        rule<S>("hasNoDraft",        "draft waits for Post",      (s) => s.memory.draft === null),
  isNotHandled:      (lane: L, how: { durable?: boolean; reason?: string } = {}) =>
    skipOnPress(rule<S>("isNotHandled", how.reason ?? "handled at this stamp", (s) => !(how.durable === true ? isHandledFor(s.memory, lane) : isHandledBy(s.memory, stampOf(s), lane)))),
  isNotGivenUp:      skipOnPress(rule<S>("isNotGivenUp", "gave up at this head", (s) => !hasGivenUp(s.memory, stampOf(s)))),
  isNotParked:       (lane: L) => skipOnPress(rule<S>("isNotParked", "parked until what it waits on changes", (s) => s.memory.parked?.lane !== lane || !isParkedAt(s.memory.parked, stampOf(s)))),
  isAllowed:         skipOnPress(rule<S>("isAllowed", "switch off", (s) => s.memory.mode !== "off")),
} as const)

export const underMode = <S extends Remembered<D, L>, D, L extends string>(subject: S, mode: Mode): S => ({ ...subject, memory: { ...subject.memory, mode } })
export const asSeenBy = <S extends Remembered<D, L>, D, L extends string>(subject: S, lane: L, mode: Mode): S => ({ ...subject, memory: { ...asReadBy(subject.memory, lane), mode } })
export const pressed = <S extends Remembered<D, L>, D, L extends string>(subject: S): S => ({ ...subject, memory: { ...subject.memory, pressed: true } })

export const sessionToWake = <S extends Remembered<D, L>, D, L extends string>(subject: S, lane: L, handoff: Handoff<S, L>): { session: Session | null; from?: L } => {
  const own = subject.memory.sessions[lane]
  if (own !== undefined) return { session: own }
  const handed = sessionsOf(subject.memory).filter(([from]) => from !== lane).map(([from]) => ({ from, session: handoff(from, lane, subject) })).find(({ session }) => session !== null)
  return handed ?? { session: null }
}

export type DraftOf<S> = S extends Remembered<infer D, string> ? D : never
export type LaneOf<S> = S extends Remembered<unknown, infer L> ? L : never
export type CriterionOf<S> = S extends Remembered<unknown, string, infer C> ? C : never

/** `instruction` is the words left for this work: the person's are said after
 *  the brief as their own turn, once to each session, and anyone else's ride
 *  the brief. */
export type Start<S, L extends string> = { brief: string; instruction: Said | null; stamp: Stamp; branch: string; handoff?: Handoff<S, L>; refs?: Ref[]; launch?: { model?: string; thinkingLevel?: string; checkout?: string }; compactAfterIdleMs?: number }

const compactIfCold = async <R>(io: LaneIo<R>, session: Session, afterIdleMs: number | undefined) => {
  const isCold = afterIdleMs !== undefined && io.now() - session.lastActiveAt >= afterIdleMs
  if (!isCold || io.workers.compact === undefined) return
  try { await io.workers.compact(session) } catch { return }
}

export const reaskOf = (refusal: Refusal): string => `Your last report was refused: it ${refusal.why}. File it again in the shape the brief asks for.`

export const startWorker = async <S extends Remembered<D, L, C>, D = DraftOf<S>, L extends string = LaneOf<S>, C extends string = CriterionOf<S>, R = unknown>(subject: S, lane: NoInfer<L>, io: LaneIo<R>, { brief, instruction, stamp, branch, handoff = fresh(), refs = [], launch = {}, compactAfterIdleMs }: Start<S, NoInfer<L>>): Promise<Outcome<D, L, C>> => {
  const wake = sessionToWake(subject, lane, handoff)
  const opened = withChangeOpening(brief, subject.memory.parked?.lane === lane ? subject.memory.parked : null, stamp)
  const asked = subject.memory.refusal === null ? opened : `${opened}\n\n${reaskOf(subject.memory.refusal)}`
  const { session, isNew } = await io.workers.findOrCreate(wake.session, { goal: asked, branch, refs, ...launch })
  if (!isNew) {
    await compactIfCold(io, session, compactAfterIdleMs)
    await io.workers.send(session, asked, ["brief"], `brief-${session.id}-${session.startedAt}`)
  }
  const relayed = unheardBy(subject.memory, session.id, personsWords(instruction))
  if (relayed !== null) await io.workers.relay(session, relayed)
  const now = io.now()
  return { kind: "started", session: { ...session, running: true, reported: false, startedAt: now, lastActiveAt: now, briefedAt: stamp }, stamp, relayed, ...(wake.from === undefined ? {} : { from: wake.from }) }
}

export const candidates = <S extends Remembered<unknown>, D, Io>(lane: Lane<S, D, Io>, subjects: S[], me: string, order: (subjects: S[]) => S[] = (same) => same) =>
  order(subjects.filter((subject) => doesPass(lane.rules, subject, me)))
export const activeWorkers = <S extends Remembered<unknown, L>, L extends string>(subjects: S[], lanes: readonly L[]) =>
  subjects.filter((subject) => sessionsOf(subject.memory).some(([lane, session]) => lanes.includes(lane) && isRunning(session))).length
export const withinCapacity = <S>(subjects: S[], capacity: number, active: number) => subjects.slice(0, Math.max(0, capacity - active))
