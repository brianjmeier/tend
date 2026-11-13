
import { activeWorkers, asSeenBy, candidates, doesOwnSessions, fresh, personsWords, sessionToWake, withinCapacity, type Handoff, type Lane, type LaneIo, type Said } from "./lane"
import { abandonAssignment, admitReport, bindExecution, reviveAssignment, captureAssignment, creditAssignment, creditOrContinue, type Accounting, type Admission, type Execution, type Staleness } from "./bridge"
import { emptyLedger, generationOf, onRoute, reopen, type Assignment, type Ledger, type Location } from "../rules-engine"
import { ANSWER_KEPT, answerForNext, ledgerIdentityOf, isUnobserved, unreportedSeenOf, STALLED_WITHOUT_A_WORD, workerDiedWords, NOTHING_CHANGED, NOTHING_CHANGED_AFTER_REMINDER, asReported, endedTurn, hasEndedByItself, hasMovedNothing, isStoppedByPerson, wokenAt, currentSession, decodeState, emptyMemory, encodeState, hasLaneGivenUp, heard, heardBy, isBusy, isAbandoned, isPastCeiling, isRunning, isStopping, isStalled, isUnresolvedEffect, landingOf, manualEffectId, manualEffectKey, presses, refused, remember, sessionsOf, troubled, aged, givenUpAt, isStuck, isHeldForConfiguration, isNeverReported, isWaitingOut, routedTrouble, troubleOf, unstarted, untroubled, without, type Failure, type Trouble, type TroubleKind, type TroubleSeen, type UncertainEffect as UncertainClaim, type EffectIntent, type ExecutionBinding, type HeldBinding, type Key, type LastAssignment, type Landing, type LedgerRecord, type LedgerSubject, type Memory, type Mode, type Outcome, type Remembered, type Session, type Stamp, type Switches } from "./memory"
import { quitsSince, withRoster } from "./roster"
import type { Conditions } from "./parking"
import { reasonsOf, stops } from "../rules-engine/rules"
import { clockOf } from "../text"
import { Refusal } from "../refusal"
import { githubOutageOf } from "../errors"
import { PhaseOverran, type PassWatch } from "../tick-watch"
import { SessionGone } from "../find-or-create-session"

const CADENCE_MS = [60_000, 120_000, 120_000] as const
const HUNG_PASS_MS = 10 * 60_000
const SESSION_TROUBLES: readonly TroubleKind[] = ["settle", "ack", "halt"]
const GIVEN_UP_TROUBLES: readonly TroubleKind[] = ["worker", "report"]
export const UNCERTAIN_WORD = "A post may have reached GitHub; Tend checks and finishes or retries it on its next pass."
type Step = 0 | 1 | 2

const startedSays = (lane: string, asked: Session, reached: Session, gone: string | null): string => {
  if (gone !== null) return `started a new ${lane} worker (${gone})`
  if (reached.id !== asked.id) return `started a new ${lane} worker`
  return asked.offBoard === true ? `brought back ${asked.id}` : `relayed to ${asked.id}`
}

export const seededRefusal = (nextReadAt: number | null, now: number): string => {
  const due = nextReadAt === null || nextReadAt <= now ? "within a minute" : `at ${clockOf(nextReadAt)} (in ${Math.ceil((nextReadAt - now) / 60_000)} min)`
  return `Refused, nothing was queued: this board has not read its source since Tend restarted. Its next read is due ${due}; ask again after it.`
}
export class Resting extends Error { constructor(readonly until: number) { super("The source asked us to rest") } }
export class UncertainEffect extends Error {
  constructor(readonly key: Key, readonly lane: string, readonly envelopeId: string, why: string) { super(why) }
}
export type SettleOutcome = "never-ran" | "ran"
export const SETTLE_OUTCOMES: readonly SettleOutcome[] = ["never-ran", "ran"]
export type Settling = { outcome: SettleOutcome; by: string; reason: string }
const UNHELD_LINE_MS = 30 * 60_000
const ageWords = (claimedAt: number | null, now: number): string => {
  if (claimedAt === null) return "from before Tend kept claim times"
  const minutes = Math.max(0, Math.floor((now - claimedAt) / 60_000))
  return minutes < 120 ? `${minutes} min old` : `${Math.floor(minutes / 60)} h old`
}
const claimNoun = (claim: UncertainClaim<string>): string => (claim.kind === "report" ? "report" : "write")
export class SettlementNotApplied extends Error {}
export class CannotRetry extends Refusal {}
const CANNOT_RETRY_ADVICE = "Retrying cannot fix it."
const CONFIGURATION_ADVICE = "It starts again once the agent settings or accounts change."
const isOversizedMessage = (why: string) => /A message body is at most \d+ KiB/.test(why)
const isConfigurationRefusal = (why: string) => /No .+ is named ".+" on this machine|is not installed on this machine|is outside its fence|crosses the fence/.test(why)
class ConfigurationRefused extends CannotRetry { constructor(why: string, readonly configuration: string) { super(why) } }
const isCheckoutGone = (why: string) => /The working directory .+ could not be resolved/.test(why)
class WorkerGone extends Error { constructor(why: string, readonly gone: string) { super(why) } }
export type Pressed = { status: "pending" | "relayed" | "started"; says: string } | { status: "waiting"; why: string }
export class NotOwed extends Refusal {
  constructor(label: string, lane: string) {
    super(`${label} needs no ${lane} now: nothing is owed`)
  }
}

export class LaneBusy extends Refusal {
  constructor(label: string, lane: string, assignmentId: string) {
    super(`${label}'s ${lane} assignment ${assignmentId} is still held by its worker`)
  }
}

export type Source<F, S extends Remembered<D, L, C>, D, L extends string, K extends Key, C extends string = string> = {
  /** When another station read these facts, for a source that does not read them itself. */
  readAt?: () => number
  read: () => Promise<F[]>
  build: (facts: F[], memories: Map<K, Memory<D, L, C>>) => S[]
  keyOf: (subject: S) => K
  stampOf: (subject: S) => Stamp
  ghost: (key: K, before: S | undefined, memory: Memory<D, L, C>) => S
  fingerprint: (subjects: S[]) => string
  progressOf: (subject: S) => string
  label: (key: K) => string
  order?: (subjects: S[]) => S[]
}

export type Pace = {
  floorMs: (now: number) => number
  restingUntil: (now: number) => number | null
  restAfter: (resting: Resting, now: number) => number
  afterAct: "read" | "wait"
}
const ON_CADENCE: Pace = { floorMs: () => 0, restingUntil: () => null, restAfter: (resting) => resting.until, afterAct: "wait" }

export type Acting<K> = <Args extends unknown[], Result>(change: (key: K, ...args: Args) => Promise<Result>) => (key: K, ...args: Args) => Promise<Result>

export type Filed<L extends string> = { lane: L; session: Session }
type Drafted = { kind: "drafted"; assignment: Assignment } | { kind: "stale" } | { kind: "missing" }

export type Effect<Io, M, T> = {
  intent: (effectId: string) => EffectIntent
  scope: string
  reopenRoute: string | null
  run: (io: Io, effectId: string) => Promise<T>
  then: (memory: M, result: T) => M
  credit: "confirm" | "complete"
}
export type Settled<T> = { kind: "verified"; result: T } | { kind: "absent"; why: string }
export type Verified = "absent" | "unknown"
export type Uncertain<L extends string> = { id: string; effect: UncertainClaim<L> }

export type SettleTarget = { station: string; keyField: string }
export const SETTLE_REASON_ASKED = "<what you checked>"
const literalOf = (value: Key): string => typeof value === "number" ? String(value) : `'${value}'`
export const settleEffectCall = (target: SettleTarget, key: Key, lane: string, reason: string): string =>
  `actions.${target.station}.settleEffect({ ${target.keyField}: ${literalOf(key)}, lane: '${lane}', outcome: 'never-ran', reason: '${reason}' })`
export const settleWordsOf = (target: SettleTarget, key: Key, lane: string): string =>
  `Settle it with ${settleEffectCall(target, key, lane, SETTLE_REASON_ASKED)} or the Settle press on its row.`

export type StoreSpec<F, S extends Remembered<D, L, C>, D, L extends string, W extends string, K extends Key, R, Io extends LaneIo<R>, C extends string = string> = {
  io: Io | ((acting: Acting<K>) => Io)
  source: Source<F, S, D, L, K, C>
  pace?: Partial<Pace>
  lanes: Lane<S, D, Io, W, L, C>[]
  switches: readonly W[]
  state: { name: string; version: number; keyOf: (key: string) => K }
  /** `records` says which landings reach the ledger: a step a station takes inside one landing is not one. */
  ledger: { station: string; subjectOf: (subject: S) => LedgerSubject; records: (landing: Landing<C>) => boolean }
  settle: (subject: S, report: R, filed: Filed<L> & { execution: Execution }, io: Io) => Promise<Outcome<D, L, C>>
  /** The words a worker hears once when its turn ends with nothing changed and no report, before that turn counts against it. */
  reminder: (subject: S, lane: L) => string
  accounting: Accounting<S, D, L, C, R>
  conditions: Conditions
  handoff?: Handoff<S, L>
  onGiveUp?: (subject: S, lane: L, outcome: Outcome<D, L, C>, io: Io) => Promise<void>
  afterSettle?: (key: K, lane: L, outcome: Outcome<D, L, C>) => Promise<void>
  verify?: (subject: S, uncertain: Uncertain<L>, io: Io, neverRan: () => Promise<boolean>) => Promise<Verified>
  settleCall: SettleTarget
  onStuck?: (subject: S | null, trouble: Trouble<L>, io: Io) => Promise<void>
  keepsConversations?: boolean
  watch: PassWatch
}

export type StoreState<S, D, L extends string, W extends string, K extends Key, C extends string = string> = {
  subjects: S[]
  memories: Map<K, Memory<D, L, C>>
  engine: Ledger
  switches: Switches<W>
  refreshedAt: number; factsReadAt: number; rosterObservedAt: number; step: Step; restingUntil: number; fingerprint: string
}

const reminderKeyOf = (assignmentId: string | null, stamp: Stamp): string => `${assignmentId ?? "none"}@${stamp}`
const strikeWhyOf = (ended: Session, reminderKey: string): string => (ended.remindedFor === reminderKey ? NOTHING_CHANGED_AFTER_REMINDER : NOTHING_CHANGED)
const isRemindable = <D, L extends string, C extends string>(memory: Memory<D, L, C>, lane: L): boolean =>
  memory.refusal === null && memory.bindings[lane]?.phase === "running" && memory.sessions[lane]?.reportedFailure === undefined

const currentAssignment = (engine: Ledger, id: string): Assignment | undefined => {
  const assignment = engine.assignments.find((entry) => entry.id === id)
  return assignment !== undefined && assignment.status !== "abandoned" && assignment.generation === generationOf(engine, assignment.route) ? assignment : undefined
}
const standingAssignment = (engine: Ledger, id: string | undefined): Assignment | undefined => {
  const assignment = id === undefined ? undefined : currentAssignment(engine, id)
  return assignment?.status === "assigned" ? assignment : undefined
}

const standingAt = (engine: Ledger, at: Location): Assignment | undefined =>
  onRoute(engine, at.route).assignments.find((entry) => entry.scope === at.scope && entry.generation === generationOf(engine, at.route) && entry.status === "assigned")

const isHeldLive = <D, L extends string, C extends string>(memory: Memory<D, L, C>, assignmentId: string): boolean =>
  sessionsOf(memory).some(([lane, session]) => session.offBoard !== true && [memory.bindings[lane], memory.heldBindings[lane]].some((bound) => bound?.assignmentId === assignmentId && bound.sessionId === session.id))

const ownsAssignment = <D, L extends string, C extends string>(memory: Memory<D, L, C>, lane: L, id: string): boolean =>
  memory.reserved[lane] === id || memory.bindings[lane]?.assignmentId === id || memory.heldBindings[lane]?.assignmentId === id

const STALE_WORDS: Readonly<Record<Staleness["why"], string>> = {
  settled: "its work had already settled",
  replaced: "its session had moved on to newer work",
  closed: "the station had closed its assignment",
  reopened: "the work had reopened under a new assignment",
  "not-held": "it continued work nothing held",
}
const droppedWordOf = (label: string, lane: string, admission: Admission): string | null => {
  if (admission.kind === "unknown") return `${label}'s ${lane} report was dropped at settlement: it names no assignment the station knows.`
  if (admission.kind === "stale") return `${label}'s ${lane} report was dropped at settlement: ${STALE_WORDS[admission.staleness.why]}.`
  return null
}

export const makeLaneStore = <F, S extends Remembered<D, L, C>, D, L extends string, W extends string, K extends Key, R, Io extends LaneIo<R>, C extends string = string>(spec: StoreSpec<F, S, D, L, W, K, R, Io, C>, initial: Partial<StoreState<S, D, L, W, K, C>> = {}) => {
  const { source, lanes } = spec
  const pace: Pace = { ...ON_CADENCE, ...spec.pace }
  const handoff = spec.handoff ?? fresh<S, L>()
  const keeps = spec.keepsConversations === true
  const offSwitches = Object.fromEntries(spec.switches.map((name) => [name, "off"])) as Switches<W>
  let state: StoreState<S, D, L, W, K, C> = { subjects: [], memories: new Map(), engine: emptyLedger(), switches: offSwitches, refreshedAt: 0, factsReadAt: 0, rosterObservedAt: 0, step: 0, restingUntil: 0, fingerprint: "", ...initial }

  const ownedLanes: L[] = lanes.filter(doesOwnSessions).map((lane) => lane.name)
  const isOwned = (lane: L) => ownedLanes.includes(lane)
  const ownedSessions = (memory: Memory<D, L, C>): Session[] => sessionsOf(memory).filter(([lane]) => isOwned(lane)).map(([, session]) => session)

  let isSeededOnly = false
  const requireRead = () => { if (isSeededOnly) throw new Error(seededRefusal(nextReadAt(), io.now())) }
  const beforePress = new Map<K, Memory<D, L, C>>()
  const read = () => state
  const memoryIn = (current: StoreState<S, D, L, W, K, C>, key: K): Memory<D, L, C> => current.memories.get(key) ?? emptyMemory<D, L, C>()
  const subjectIn = (current: StoreState<S, D, L, W, K, C>, key: K): S | undefined => current.subjects.find((subject) => source.keyOf(subject) === key)
  const memoryOf = (key: K): Memory<D, L, C> => memoryIn(state, key)
  const activeReportSettlements = new Set<string>()
  const unresolvedEffect = (memory: Memory<D, L, C>): string | null => Object.entries(memory.uncertainEffects).find(([id, effect]) =>
    isUnresolvedEffect(effect) && !(effect.kind === "report" && effect.status === "committed" && activeReportSettlements.has(id)))?.[0] ?? null
  const settleWords = (key: K, lane: L) => settleWordsOf(spec.settleCall, key, lane)
  const refusalOf = (key: K, memory: Memory<D, L, C>, envelopeId: string): string => {
    const claim = memory.uncertainEffects[envelopeId]
    if (claim === undefined) return `${source.label(key)} has a cut-off write Tend can't find (claim ${envelopeId}).`
    return `${source.label(key)}'s last ${claim.lane} ${claimNoun(claim)} was cut off and Tend can't tell whether it ran (claim ${envelopeId}, ${ageWords(claim.claimedAt, io.now())}). ${settleWords(key, claim.lane)}`
  }
  const uncertainIn = (key: K, laneName: L, memory: Memory<D, L, C>, envelopeId: string) => new UncertainEffect(key, laneName, envelopeId, refusalOf(key, memory, envelopeId))
  const sameIntent = (recorded: EffectIntent | null, expected: EffectIntent): boolean => recorded !== null && recorded.kind === expected.kind && recorded.payload === expected.payload
  const resumable = (memory: Memory<D, L, C>, lane: L, engine: Ledger): Assignment | null => {
    const session = memory.sessions[lane]
    const binding = memory.bindings[lane]
    if (session?.offBoard !== true || binding?.phase !== "running" || binding.sessionId !== session.id) return null
    return standingAssignment(engine, binding.assignmentId) ?? null
  }
  const subjectOf = (key: K) => subjectIn(state, key)
  const sessionOwnerOf = (sessionId: string): { key: K; lane: L; session: Session } | null => {
    for (const [key, memory] of state.memories) for (const [lane, session] of sessionsOf(memory)) if (session.id === sessionId) return { key, lane, session }
    return null
  }
  const assignmentOfSession = (sessionId: string): { assignmentId: string; isHeld: boolean } | null => {
    const owner = sessionOwnerOf(sessionId)
    if (owner === null) return null
    const memory = memoryOf(owner.key)
    const binding = memory.bindings[owner.lane]
    const held = memory.heldBindings[owner.lane]
    const isOpen = binding?.sessionId === sessionId && binding.phase !== "completed"
    if (isOpen) return { assignmentId: binding.assignmentId, isHeld: binding.phase === "ready" || binding.phase === "drafted" }
    if (held?.sessionId === sessionId) return { assignmentId: held.assignmentId, isHeld: true }
    return binding?.sessionId === sessionId ? { assignmentId: binding.assignmentId, isHeld: false } : null
  }
  const lastAssignmentOf = (sessionId: string): (LastAssignment<L> & { key: K }) | null => {
    for (const [key, memory] of state.memories) {
      const last = memory.lastAssignments[sessionId]
      if (last !== undefined) return { ...last, key }
    }
    return null
  }
  const reportOfSession = (sessionId: string, report: R) => {
    const owner = sessionOwnerOf(sessionId)
    if (owner === null) return { kind: "unknown" as const }
    const subject = subjectOf(owner.key)
    if (subject === undefined || isSeededOnly) return { kind: "held" as const, ...owner }
    const admission: Admission = spec.accounting.kind === "obligations" ? admitReport(memoryOf(owner.key), state.engine, owner.lane, owner.session, spec.accounting.reportIdentity(report), source.stampOf(subject)) : { kind: "accepted", assignment: null }
    return { kind: "owner" as const, ...owner, admission }
  }
  const withMemory = (subject: S, memory: Memory<D, L, C>): S => ({ ...subject, memory })
  const withSubjectMemory = (current: StoreState<S, D, L, W, K, C>, key: K, memory: Memory<D, L, C>): StoreState<S, D, L, W, K, C> => ({
    ...current,
    memories: new Map(current.memories).set(key, memory),
    subjects: current.subjects.map((subject) => source.keyOf(subject) === key ? withMemory(subject, memory) : subject),
  })
  const retireHeldAt = (memory: Memory<D, L, C>, engine: Ledger, route: string): { memory: Memory<D, L, C>; engine: Ledger } => {
    let nextEngine = engine
    let nextMemory = memory
    for (const [lane, held] of Object.entries(memory.heldBindings) as [L, HeldBinding][]) {
      const assignment = nextEngine.assignments.find((entry) => entry.id === held.assignmentId && entry.route === route)
      if (assignment === undefined) continue
      if (assignment.status === "assigned") nextEngine = abandonAssignment(nextEngine, assignment, "closed")
      const landing = nextMemory.landing?.by === lane && nextMemory.landing.land === false ? null : nextMemory.landing
      nextMemory = { ...nextMemory, heldBindings: without(nextMemory.heldBindings, lane), landing }
    }
    return { memory: nextMemory, engine: nextEngine }
  }

  let commits: Promise<void> = Promise.resolve()
  const commit = <T>(change: (current: StoreState<S, D, L, W, K, C>) => { next: StoreState<S, D, L, W, K, C>; result: T; durable?: boolean }): Promise<T> => {
    const pending = commits.then(async () => {
      const before = state
      const { next, result, durable } = change(before)
      if (next !== before) {
        if (durable !== false) await io.file.write(io.settings.statePath, encodeState(spec.state.version, next.memories, next.switches, next.engine))
        const subjects = state.subjects === before.subjects ? next.subjects : state.subjects.map((subject) => withMemory(subject, next.memories.get(source.keyOf(subject)) ?? subject.memory))
        state = { ...next, subjects, step: state.step === before.step ? next.step : state.step, refreshedAt: state.refreshedAt === before.refreshedAt ? next.refreshedAt : state.refreshedAt, restingUntil: state.restingUntil === before.restingUntil ? next.restingUntil : state.restingUntil }
      }
      return result
    })
    commits = pending.then(() => {}, () => {})
    return pending
  }
  const update = (key: K, change: (memory: Memory<D, L, C>) => Memory<D, L, C>) => commit((current) => {
    const previous = memoryIn(current, key)
    const memory = change(previous)
    if (memory === previous) return { next: current, result: memory }
    return { next: withSubjectMemory(current, key, memory), result: memory }
  })
  const write = async (key: K, memory: Memory<D, L, C>): Promise<void> => { await update(key, (current) => ({ ...memory, bindings: current.bindings, heldBindings: current.heldBindings, lastAssignments: current.lastAssignments, reserved: current.reserved, uncertainEffects: current.uncertainEffects, troubles: current.troubles, unledgered: current.unledgered, unstopped: current.unstopped, actionError: unresolvedEffect(current) === null ? memory.actionError : UNCERTAIN_WORD })) }

  let clock = 0
  const stamp = () => (clock = Math.max(io.now(), clock + 1))

  const withAct = (memory: Memory<D, L, C>): Memory<D, L, C> => ({ ...memory, actedAt: stamp() })
  const acting: Acting<K> = (change) => async (key, ...args) => {
    const result = await change(key, ...args)
    await update(key, withAct)
    if (pace.afterAct === "read") quicken()
    return result
  }
  const io: Io = typeof spec.io === "function" ? spec.io(acting) : spec.io
  const didAct = (outcome: Outcome<D, L, C>) => outcome.kind === "handled" && outcome.acted === true
  const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error))
  const noteTrouble = async (key: K, seen: TroubleSeen<L>): Promise<void> => {
    io.warn(`${source.label(key)}: ${seen.kind}${seen.lane === null ? "" : ` on the ${seen.lane} lane`} failed: ${seen.why}`)
    const subject = subjectOf(key)
    await update(key, (memory) => troubled(memory, seen, subject === undefined ? "" : source.stampOf(subject), io.now()))
  }
  const clearTrouble = async (key: K, kind: TroubleKind, lane: L | null): Promise<void> => {
    if (troubleOf(memoryOf(key), kind, lane) !== undefined) await update(key, (memory) => untroubled(memory, kind, lane))
  }
  const guarded = async (key: K, kind: TroubleKind, lane: L | null, work: () => Promise<boolean | void>, success: "clears" | "keeps"): Promise<void> => {
    if (isWaitingOut(memoryOf(key), kind, lane)) return
    await spec.watch.subject(source.label(key), async () => {
      let ended: boolean | void
      try { ended = await work() }
      catch (error) {
        if (error instanceof Resting || error instanceof UncertainEffect) throw error
        await noteTrouble(key, { kind, lane, why: messageOf(error), retryable: !(error instanceof CannotRetry), ...(error instanceof ConfigurationRefused ? { configuration: error.configuration } : {}) })
        return
      }
      if (success === "clears" && ended !== false) await clearTrouble(key, kind, lane)
    })
  }
  const appendRecord = async (key: K, record: LedgerRecord): Promise<void> => {
    try { await io.ledger.append(record) }
    catch (error) { throw new Error(`Could not write ${source.label(key)}'s ${record.land ? "landing" : "hold"} to the ledger: ${messageOf(error)}.`) }
  }
  const recordLanding = async (key: K, outcome: Outcome<D, L, C>, lane: L) => {
    const landing = landingOf(outcome)
    const subject = subjectOf(key)
    if (landing === null || subject === undefined || !spec.ledger.records(landing)) return
    const record: LedgerRecord = { at: io.now(), station: spec.ledger.station, lane, subject: spec.ledger.subjectOf(subject), stamp: landing.stamp, land: landing.land, why: landing.why, session: landing.session.id }
    try { await appendRecord(key, record) }
    catch (error) {
      await update(key, (memory) => ({ ...memory, unledgered: [...memory.unledgered, record] }))
      await noteTrouble(key, { kind: "ledger", lane, why: messageOf(error), retryable: true })
    }
  }
  const retryLedger = async () => {
    for (const [key, memory] of [...state.memories]) for (const record of memory.unledgered) await guarded(key, "ledger", record.lane as L, async () => {
      await appendRecord(key, record)
      await update(key, (current) => ({ ...current, unledgered: current.unledgered.filter((each) => ledgerIdentityOf(each) !== ledgerIdentityOf(record)) }))
    }, "clears")
  }
  const givenUpTroubleOf = (memory: Memory<D, L, C>, lane: L, failure: Failure, session: Session | null): TroubleSeen<L> => {
    if (failure.by === "station") return { kind: "report", lane, why: failure.why, retryable: false }
    if (session !== null && isNeverReported(memory, failure)) return { kind: "worker", lane, why: `${session.id} received the brief but never reported: ${unreportedSeenOf(session, failure)}`, retryable: false }
    const times = failure.count === 1 ? "once" : `${failure.count} times`
    return { kind: "worker", lane, why: `its worker failed ${times}: ${failure.why}`, retryable: false }
  }
  const remembered = async (key: K, outcome: Outcome<D, L, C>, lane: L, andThen: (memory: Memory<D, L, C>) => Memory<D, L, C> = (memory) => memory, assignment: Assignment | null = null) => {
    const wasGivenUp = outcome.kind === "failed" && hasLaneGivenUp(memoryOf(key), outcome.stamp, lane)
    const failedBefore = memoryOf(key).failures[lane]?.count ?? 0
    await commit((current) => {
      const previous = memoryIn(current, key)
      const subject = subjectIn(current, key)
      const baselined = outcome.kind === "started" && subject !== undefined ? { ...outcome, session: wokenAt(outcome.session, source.progressOf(subject)) } : outcome
      let memory = andThen(remember(previous, baselined, lane))
      let engine = current.engine
      const previousHeld = previous.heldBindings[lane]
      const doesNotSupersede = outcome.kind === "question" || (outcome.kind === "handled" && outcome.landing === undefined)
      if (previousHeld !== undefined && assignment !== null && previousHeld.assignmentId !== assignment.id && doesNotSupersede) memory = { ...memory, landing: previous.landing, draft: previous.draft }
      if (outcome.kind === "retired") {
        for (const held of Object.values(previous.heldBindings) as HeldBinding[]) {
          if (held === undefined) continue
          const standing = engine.assignments.find((entry) => entry.id === held.assignmentId && entry.status === "assigned")
          if (standing !== undefined) engine = abandonAssignment(engine, standing, "closed")
        }
      }
      if (outcome.kind === "parked") {
        const parkedId = assignment?.id ?? previous.bindings[lane]?.assignmentId ?? previous.reserved[lane]
        if (engine.assignments.some((entry) => entry.id === parkedId && entry.status === "assigned")) memory = { ...memory, reserved: { ...memory.reserved, [lane]: parkedId } }
      }
      if (outcome.kind === "failed") {
        const binding = previous.bindings[lane]
        const assignmentId = assignment?.id ?? binding?.assignmentId ?? previous.reserved[lane]
        const failed = engine.assignments.find((entry) => entry.id === assignmentId && entry.status === "assigned")
        const held = previous.heldBindings[lane]?.assignmentId === assignmentId || (binding !== undefined && binding.assignmentId === assignmentId && (binding.phase === "ready" || binding.phase === "drafted"))
        if (failed !== undefined && !held && (hasLaneGivenUp(memory, outcome.stamp, lane) || outcome.session === null)) {
          const failure = memory.failures[lane]
          const isQuietGiveUp = outcome.session !== null && failure !== undefined && isNeverReported(memory, failure) && hasLaneGivenUp(memory, outcome.stamp, lane)
          engine = abandonAssignment(engine, failed, isQuietGiveUp ? "given-up" : "closed")
          if (memory.reserved[lane] === assignmentId) memory = { ...memory, reserved: without(memory.reserved, lane) }
        } else if (failed !== undefined && !held) {
          memory = { ...memory, reserved: { ...memory.reserved, [lane]: failed.id } }
        }
      }
      if (didAct(outcome)) memory = withAct(memory)
      if (assignment !== null && spec.accounting.kind === "obligations" && outcome.kind !== "noted") {
        if (subject === undefined) throw new Error(`Cannot settle ${source.label(key)} without its subject`)
        const decision = spec.accounting.outcome(subject, outcome, assignment)
        if (decision.kind === "redo") engine = reopen(engine, assignment.route)
        const newHold = decision.kind === "retain" && (decision.phase === "ready" || decision.phase === "drafted")
        const landedOther = decision.kind === "complete" && outcome.kind === "handled" && outcome.landing !== undefined
        if (previousHeld !== undefined && previousHeld.assignmentId !== assignment.id && (newHold || landedOther)) {
          const superseded = engine.assignments.find((entry) => entry.id === previousHeld.assignmentId && entry.status === "assigned")
          if (superseded !== undefined) engine = abandonAssignment(engine, superseded, "closed")
          memory = { ...memory, heldBindings: without(memory.heldBindings, lane) }
        }
        if (decision.kind === "reopen") {
          if (outcome.kind !== "cleared") throw new Error("A reopened assignment needs an explicit cleared outcome")
          for (const route of decision.routes) {
            const retired = retireHeldAt(memory, engine, route)
            memory = retired.memory
            engine = reopen(retired.engine, route)
          }
          const nextSubject = withMemory(subject, memory)
          const selection = spec.accounting.assignment(nextSubject, decision.nextLane, engine, "work")
          if (selection === null || "kind" in selection) throw new Error("Reopen requires a new accounted assignment")
          const begun = captureAssignment(engine, selection)
          engine = begun.engine
          memory = { ...memory, reserved: { ...memory.reserved, [decision.nextLane]: begun.assignment.id } }
        }
        if (decision.kind === "retain" && decision.phase === "ready" && outcome.kind === "handled") engine = creditAssignment(engine, assignment, assignment.scope)
        if (decision.kind === "complete" && outcome.kind !== "failed") engine = creditOrContinue(engine, assignment, decision.scope)
        if (outcome.kind !== "acted" && outcome.kind !== "retired" && outcome.session !== null) {
          let phase: "running" | "completed" | "ready" | "drafted" = "running"
          const previousBinding = previous.bindings[lane]
          if (previousHeld?.assignmentId === assignment.id) phase = previousHeld.phase
          else if (previousBinding !== undefined && previousBinding.assignmentId === assignment.id && (previousBinding.phase === "ready" || previousBinding.phase === "drafted")) phase = previousBinding.phase
          if (decision.kind === "complete" && outcome.kind !== "started" && outcome.kind !== "failed") phase = "completed"
          if (outcome.kind !== "started" && outcome.kind !== "failed" && decision.kind === "retain") phase = decision.phase
          if (outcome.kind === "failed" && engine.assignments.some((entry) => entry.id === assignment.id && entry.status === "abandoned")) phase = "completed"
          memory = bindExecution(memory, lane, assignment, outcome.session, phase)
          if (newHold && (phase === "ready" || phase === "drafted")) memory = { ...memory, heldBindings: { ...memory.heldBindings, [lane]: { sessionId: outcome.session.id, assignmentId: assignment.id, phase } } }
        }
        if (decision.kind === "complete" && previousHeld?.assignmentId === assignment.id) {
          const landing = outcome.kind === "handled" && outcome.landing !== undefined ? memory.landing : null
          memory = { ...memory, heldBindings: without(memory.heldBindings, lane), landing }
        }
        if (memory.reserved[lane] === assignment.id && outcome.kind !== "failed" && outcome.kind !== "parked") memory = { ...memory, reserved: without(memory.reserved, lane) }
      }
      return { next: withSubjectMemory({ ...current, engine }, key, memory), result: undefined }
    })
    if (didAct(outcome) && pace.afterAct === "read") quicken()
    await recordLanding(key, outcome, lane)
    const failure = memoryOf(key).failures[lane]
    if (outcome.kind !== "failed" || failure === undefined || !hasLaneGivenUp(memoryOf(key), outcome.stamp, lane)) return
    if (failure.count > failedBefore) {
      for (const kind of GIVEN_UP_TROUBLES) await clearTrouble(key, kind, lane)
      await noteTrouble(key, givenUpTroubleOf(memoryOf(key), lane, failure, outcome.session))
    }
    const subject = subjectOf(key)
    if (!wasGivenUp && subject !== undefined && spec.onGiveUp !== undefined) await spec.onGiveUp(subject, lane, outcome, io)
  }

  /** Move a lane's session off `from` onto `to` under a credited assignment at `at`, its ids read off the ledger as it stands: it becomes `to`'s session on that lane, unless a running one holds it already, which then takes its reports. */
  const carry = (from: K, lane: L, to: K, at: Location & { ids: (engine: Ledger) => readonly string[] }): Promise<{ session: Session; holder: Session } | null> => commit((current) => {
    const before = memoryIn(current, from)
    const session = before.sessions[lane]
    if (session === undefined) return { next: current, result: null }
    const begun = captureAssignment(current.engine, { route: at.route, scope: at.scope, ids: at.ids(current.engine) })
    const engine = creditAssignment(begun.engine, begun.assignment, at.scope)
    const target = memoryIn(current, to)
    const standing = target.sessions[lane]
    const holder = standing !== undefined && isRunning(standing) ? standing : session
    const bound = holder === session
      ? bindExecution({ ...target, sessions: { ...target.sessions, [lane]: session } }, lane, begun.assignment, session)
      : { ...target, lastAssignments: { ...target.lastAssignments, [session.id]: { lane, assignmentId: begun.assignment.id, head: at.scope } } }
    const { [session.id]: _carried, ...lastAssignments } = before.lastAssignments
    const left: Memory<D, L, C> = { ...before, sessions: without(before.sessions, lane), bindings: without(before.bindings, lane), lastAssignments }
    return { next: withSubjectMemory(withSubjectMemory({ ...current, engine }, from, left), to, bound), result: { session, holder } }
  })

  const amend = (key: K, change: (subject: S) => S) => {
    state = { ...state, subjects: state.subjects.map((subject) => (source.keyOf(subject) === key ? change(subject) : subject)) }
  }
  const amendAll = (change: (subject: S) => S) => {
    state = { ...state, subjects: state.subjects.map(change) }
  }

  const setSwitch = async (lane: W, mode: Mode): Promise<void> => { await commit((current) => ({ next: { ...current, switches: { ...current.switches, [lane]: mode } }, result: undefined })) }

  const load = async () => {
    await commits
    const text = await io.file.read(io.settings.statePath)
    if (text === null) return
    const loaded = decodeState<D, W, K, L, C>(text, { ...spec.state, path: io.settings.statePath, switches: spec.switches })
    state = { ...state, memories: loaded.memories, switches: loaded.switches, engine: loaded.engine }
  }

  type Stopped = { session: Session; assignmentId: string | null; observedAt: number }
  let stoppedNow = new Map<K, Map<L, Stopped>>()
  const noteStopped = (key: K, lane: L, stopped: Stopped) => { stoppedNow.set(key, new Map(stoppedNow.get(key) ?? []).set(lane, stopped)) }

  const wasSteered = (before: Session, after: Session) => before.running && after.running && after.lastPromptAt !== undefined && after.lastPromptAt !== before.lastPromptAt
  const hasTurnBegun = (before: Session | undefined, after: Session) => before !== undefined && after.running && (!before.running || wasSteered(before, after))
  const withTurnsBegun = (current: StoreState<S, D, L, W, K, C>, key: K, before: Memory<D, L, C>, synced: Memory<D, L, C>): Memory<D, L, C> => {
    const begun = sessionsOf(synced).filter(([lane, session]) => isOwned(lane) && hasTurnBegun(before.sessions[lane], session))
    const subject = begun.length === 0 ? undefined : subjectIn(current, key)
    if (subject === undefined) return synced
    const progress = source.progressOf(subject)
    return { ...synced, sessions: { ...synced.sessions, ...Object.fromEntries(begun.map(([lane, session]) => [lane, wokenAt(session, progress)])) } }
  }

  const rosterMemories = (current: StoreState<S, D, L, W, K, C>, roster: Session[], observedAt: number) => {
    const memories = new Map([...current.memories].map(([key, memory]) => {
      const updated = withTurnsBegun(current, key, memory, withRoster(memory, roster, keeps, observedAt))
      return [key, JSON.stringify(updated.sessions) === JSON.stringify(memory.sessions) && updated.actionError === memory.actionError ? memory : updated] as const
    }))
    const quits = [...memories].flatMap(([key, memory]) => quitsSince(current.memories.get(key), memory, isOwned).map(([lane, session]) => {
      const binding = current.memories.get(key)?.bindings[lane]
      return { key, lane, stopped: { session, assignmentId: binding?.assignmentId ?? null, observedAt } }
    }))
    return { memories, quits }
  }

  let onRoster = new Set<string>()
  const readRoster = async () => {
    const observedAt = io.now()
    return { roster: await spec.watch.step("the session roster read", () => io.roster()), observedAt }
  }
  const isStaleRoster = (current: StoreState<S, D, L, W, K, C>, observedAt: number) => observedAt < current.rosterObservedAt
  const tookRoster = (roster: Session[], quits: { key: K; lane: L; stopped: Stopped }[]) => {
    onRoster = new Set(roster.filter((session) => session.offBoard !== true).map((session) => session.id))
    for (const { key, lane, stopped } of quits) noteStopped(key, lane, stopped)
  }
  let isRosterAhead = false
  const syncRoster = async () => {
    const { roster, observedAt } = await readRoster()
    const quits = await spec.watch.step("the state write", () => commit((current) => {
      if (isStaleRoster(current, observedAt)) return { next: current, result: null, durable: false }
      const synced = rosterMemories(current, roster, observedAt)
      const changed = [...synced.memories].some(([key, memory]) => memory !== current.memories.get(key))
      if (changed) isRosterAhead = true
      const next = changed ? { ...current, memories: synced.memories, subjects: current.subjects.map((subject) => withMemory(subject, synced.memories.get(source.keyOf(subject)) ?? subject.memory)) } : current
      return { next: { ...next, rosterObservedAt: observedAt }, result: synced.quits, durable: changed }
    }))
    if (quits !== null) tookRoster(roster, quits)
  }

  const stampsOf = (subjects: readonly S[]): Map<K, Stamp> => new Map(subjects.map((subject) => [source.keyOf(subject), source.stampOf(subject)]))

  const forgottenAtNewStamps = (memories: Map<K, Memory<D, L, C>>, open: S[], previous: readonly S[]): Map<K, Memory<D, L, C>> => {
    const now = stampsOf(open)
    const before = stampsOf(previous)
    const hasMovedOn = (key: K, memory: Memory<D, L, C>) => memory.actionError !== null && unresolvedEffect(memory) === null && now.has(key) && before.has(key) && now.get(key) !== before.get(key)
    return new Map([...memories].map(([key, memory]) => [key, hasMovedOn(key, memory) ? { ...memory, actionError: null } : memory]))
  }

  const refresh = async () => {
    const stampedAt = stamp()
    const factsReadAt = io.now()
    const facts = await source.read()
    isSeededOnly = false
    const readAt = source.readAt === undefined ? stampedAt : source.readAt()
    const { roster, observedAt } = await readRoster()
    const quits = await spec.watch.step("the state write", () => commit((current) => {
      if (current.factsReadAt > factsReadAt) return { next: current, result: null, durable: false }
      const isStale = isStaleRoster(current, observedAt)
      const synced = isStale ? { memories: current.memories, quits: [] } : rosterMemories(current, roster, observedAt)
      const built = source.build(facts, synced.memories)
      const memories = forgottenAtNewStamps(synced.memories, built, current.subjects)
      const hasForgotten = [...memories].some(([key, memory]) => memory !== synced.memories.get(key))
      const open = hasForgotten ? source.build(facts, memories) : built
      const listed = new Set(open.map((subject) => source.keyOf(subject)))
      const ghosts = [...memories].filter(([key, memory]) => sessionsOf(memory).length > 0 && !listed.has(key)).map(([key, memory]) => source.ghost(key, subjectIn(current, key), memory))
      const subjects = [...open, ...ghosts].map((subject): S => ({ ...subject, readAt }))
      const fingerprint = source.fingerprint(subjects)
      const step = fingerprint === current.fingerprint ? Math.min(current.step + 1, 2) as Step : 0
      const changed = hasForgotten || [...memories].some(([key, memory]) => memory !== current.memories.get(key))
      return { next: { ...current, subjects, memories, refreshedAt: io.now(), factsReadAt, rosterObservedAt: isStale ? current.rosterObservedAt : observedAt, step, fingerprint }, result: isStale ? null : synced.quits, durable: changed }
    }))
    isRosterAhead = false
    if (quits !== null) tookRoster(roster, quits)
  }

  const seed = async (facts: F[]) => {
    await commit((current) => {
      if (current.factsReadAt !== 0 || current.subjects.length > 0) return { next: current, result: undefined }
      const subjects = source.build(facts, current.memories).map((subject): S => ({ ...subject, readAt: 0 }))
      isSeededOnly = true
      return { next: { ...current, subjects }, result: undefined, durable: false }
    })
  }

  const isRefreshDue = () => io.now() >= state.restingUntil && io.now() - state.refreshedAt >= Math.max(CADENCE_MS[state.step], pace.floorMs(io.now()))
  const quicken = () => { state = { ...state, step: 0, refreshedAt: 0 } }

  const refreshUnlessResting = async () => {
    try { await refresh() }
    catch (error) {
      if (!(error instanceof Resting)) throw error
      state = { ...state, restingUntil: pace.restAfter(error, io.now()) }
      await syncRoster()
    }
  }

  const restingUntil = (): number | null => {
    if (state.restingUntil > io.now()) return state.restingUntil
    return pace.restingUntil(io.now())
  }

  const nextReadAt = (): number | null => {
    const cadenceDue = state.refreshedAt + Math.max(CADENCE_MS[state.step], pace.floorMs(io.now()))
    const due = Math.max(state.restingUntil, Number.isFinite(cadenceDue) ? cadenceDue : 0, restingUntil() ?? 0)
    return due > io.now() ? due : null
  }

  const revivedIfGivenUp = async (assignment: Assignment): Promise<Assignment> => {
    if (assignment.status !== "abandoned") return assignment
    await commit((current) => ({ next: { ...current, engine: reviveAssignment(current.engine, assignment) }, result: undefined }))
    return standingAssignment(state.engine, assignment.id) ?? assignment
  }

  const settleReport = async (key: K, lane: L, session: Session, report: R, envelopeId: string | null): Promise<boolean> => {
    const ackOnly = Symbol("report-ack-only")
    const outcome = await exclusive(key, async () => {
      if (envelopeId !== null) {
        const claimed = [...state.memories].flatMap(([owner, memory]) => {
          const effect = memory.uncertainEffects[envelopeId]
          return effect?.kind === "report" ? [{ owner, effect }] : []
        })[0]
        if (claimed?.owner === key && claimed.effect.status === "acknowledging" && claimed.effect.lane === lane && claimed.effect.sessionId === session.id) return ackOnly
        if (claimed !== undefined) throw uncertainIn(claimed.owner, claimed.effect.lane, memoryOf(claimed.owner), envelopeId)
      }
      const standing = subjectOf(key)
      if (standing === undefined) return null
      let execution: Execution = { kind: "identity" }
      let assignment: Assignment | null = null
      if (spec.accounting.kind === "obligations") {
        const selection = spec.accounting.assignment(standing, lane, state.engine, "work")
        if (selection === null || !("kind" in selection) || selection.kind !== "identity") {
          const admission = admitReport(memoryOf(key), state.engine, lane, session, spec.accounting.reportIdentity(report), source.stampOf(standing))
          if (admission.kind !== "accepted") {
            const dropped = droppedWordOf(source.label(key), lane, admission)
            if (dropped !== null) await update(key, (memory) => {
              const kept = memory.sessions[lane]
              return { ...memory, actionError: dropped, sessions: kept?.id === session.id ? { ...memory.sessions, [lane]: { ...kept, reportedFailure: dropped } } : memory.sessions }
            })
            return null
          }
          assignment = admission.assignment === null ? null : await revivedIfGivenUp(admission.assignment)
          if (assignment !== null) execution = { kind: "assignment", assignment }
        }
      }
      if (envelopeId !== null) await update(key, (memory) => ({ ...memory, uncertainEffects: { ...memory.uncertainEffects, [envelopeId]: { kind: "report", lane, sessionId: session.id, assignmentId: assignment?.id ?? null, status: "processing", claimedAt: io.now() } } }))
      let settled: Outcome<D, L, C>
      try { settled = await spec.settle(standing, report, { lane, session, execution }, io) }
      catch (error) {
        if (error instanceof SettlementNotApplied && envelopeId !== null) await update(key, (memory) => {
          const { [envelopeId]: _, ...uncertainEffects } = memory.uncertainEffects
          return { ...memory, uncertainEffects }
        })
        throw error
      }
      if (settled.kind !== "noted") stoppedNow.get(key)?.delete(lane)
      await remembered(key, asReported(settled), lane, (memory) => {
        const next = heard(memory)
        if (envelopeId === null) return next
        const claim = next.uncertainEffects[envelopeId]
        if (claim?.kind !== "report") throw new Error("The report lost its durable effect claim")
        return { ...next, uncertainEffects: { ...next.uncertainEffects, [envelopeId]: { ...claim, status: "committed" } } }
      }, assignment)
      return settled
    })
    if (outcome === ackOnly) return true
    if (outcome !== null) {
      if (envelopeId !== null) activeReportSettlements.add(envelopeId)
      try {
        try { await spec.afterSettle?.(key, lane, outcome) }
        catch (error) {
          if (envelopeId !== null) await update(key, (memory) => {
            const claim = memory.uncertainEffects[envelopeId]
            if (claim?.kind !== "report") return memory
            return { ...memory, uncertainEffects: { ...memory.uncertainEffects, [envelopeId]: { ...claim, status: "uncertain" } }, actionError: UNCERTAIN_WORD }
          })
          throw error
        }
        if (envelopeId !== null) await update(key, (memory) => {
          const claim = memory.uncertainEffects[envelopeId]
          if (claim?.kind !== "report" || claim.status !== "committed" || claim.lane !== lane || claim.sessionId !== session.id) {
            throw new Error("The completed report lost its durable acknowledgement claim")
          }
          return { ...memory, uncertainEffects: { ...memory.uncertainEffects, [envelopeId]: { ...claim, status: "acknowledging" } } }
        })
      } finally {
        if (envelopeId !== null) activeReportSettlements.delete(envelopeId)
      }
    }
    return outcome !== null && envelopeId !== null
  }
  type Claim = Memory<D, L, C>["uncertainEffects"][string]
  const isAcknowledgingFor = (lane: L, sessionId: string) => (claim: Claim) => claim.kind === "report" && claim.status === "acknowledging" && claim.lane === lane && claim.sessionId === sessionId
  const acknowledgeReport = async (key: K, lane: L, sessionId: string, envelopeId: string, requiresClaim = false): Promise<void> => {
    if (io.reports.ack === undefined) throw new Error("Obligation reports need acknowledgement")
    const isOwn = isAcknowledgingFor(lane, sessionId)
    const currentClaim = memoryOf(key).uncertainEffects[envelopeId]
    if (requiresClaim && currentClaim === undefined) throw new Error("The report lost its durable completion acknowledgement")
    if (currentClaim !== undefined && !isOwn(currentClaim)) throw new Error("The report no longer owns its completion acknowledgement")
    await io.reports.ack(envelopeId)
    await update(key, (memory) => {
      const claim = memory.uncertainEffects[envelopeId]
      if (claim === undefined) return memory
      if (!isOwn(claim)) throw new Error("The acknowledged report no longer owns its completion claim")
      const { [envelopeId]: _, ...uncertainEffects } = memory.uncertainEffects
      return { ...memory, uncertainEffects }
    })
  }
  const forgetAcknowledged = async (key: K, lane: L, sessionId: string, pendingId: string | null): Promise<void> => {
    const isOwn = isAcknowledgingFor(lane, sessionId)
    const isGone = ([id, claim]: [string, Claim]) => id !== pendingId && isOwn(claim)
    if (!Object.entries(memoryOf(key).uncertainEffects).some(isGone)) return
    await update(key, (memory) => untroubled({ ...memory, uncertainEffects: Object.fromEntries(Object.entries(memory.uncertainEffects).filter((entry) => !isGone(entry))) }, "ack", lane))
  }
  const settleOne = async (key: K, lane: L, session: Session): Promise<void> => {
    const { peek, ack } = io.reports
    if (spec.accounting.kind !== "obligations") {
      await guarded(key, "settle", lane, async () => {
        const report = await io.reports.take(session)
        if (report !== null) await settleReport(key, lane, session, report, null)
      }, "clears")
      return
    }
    if (peek === undefined || ack === undefined) throw new Error("Obligation reports need durable peek and acknowledgement")
    let settled: { id: string; requiresClaim: boolean } | null = null
    await guarded(key, "settle", lane, async () => {
      const pending = await peek(session)
      await forgetAcknowledged(key, lane, session.id, pending?.id ?? null)
      if (pending !== null) settled = { id: pending.id, requiresClaim: await settleReport(key, lane, session, pending.report, pending.id) }
    }, "clears")
    const toAck = settled as { id: string; requiresClaim: boolean } | null
    if (toAck !== null) await guarded(key, "ack", lane, () => acknowledgeReport(key, lane, session.id, toAck.id, toAck.requiresClaim), "clears")
  }
  const settleReports = async () => {
    for (const subject of state.subjects) {
      for (const [lane, session] of sessionsOf(subject.memory)) {
        try { await settleOne(source.keyOf(subject), lane, session) }
        catch (error) {
          if (!(error instanceof UncertainEffect)) throw error
          const owner = [...state.memories].find(([key]) => key === error.key)
          const claim = owner?.[1].uncertainEffects[error.envelopeId]
          if (owner === undefined || claim?.kind !== "report" || claim.lane !== error.lane) throw error
          await update(owner[0], (memory) => {
            const effect = memory.uncertainEffects[error.envelopeId]
            if (effect?.kind !== "report" || effect.status === "acknowledging" || (memory.actionError === UNCERTAIN_WORD && effect.status === "uncertain")) return memory
            return { ...memory, uncertainEffects: { ...memory.uncertainEffects, [error.envelopeId]: { ...effect, status: "uncertain" } }, actionError: UNCERTAIN_WORD }
          })
        }
      }
    }
  }

  const reconcileReport = (key: K, lane: L, envelopeId: string, resolution: { kind: "retry" } | { kind: "retry-if-uncertain" } | { kind: "settled"; outcome: Outcome<D, L, C> }): Promise<void> => exclusive(key, async () => {
    const claim = memoryOf(key).uncertainEffects[envelopeId]
    if (claim === undefined || claim.kind !== "report" || claim.lane !== lane) throw new Error("There is no uncertain report to reconcile")
    if (claim.status === "acknowledging") {
      await acknowledgeReport(key, lane, claim.sessionId, envelopeId, true)
      return
    }
    const withoutClaim = (memory: Memory<D, L, C>): Memory<D, L, C> => {
      const { [envelopeId]: _, ...uncertainEffects } = memory.uncertainEffects
      const next = { ...memory, uncertainEffects }
      return next.actionError === UNCERTAIN_WORD && unresolvedEffect(next) === null ? { ...next, actionError: null } : next
    }
    if (resolution.kind === "retry-if-uncertain" && claim.status !== "uncertain") throw new Error("The report is still settling; it cannot be posted again yet")
    if (resolution.kind === "retry" || resolution.kind === "retry-if-uncertain") { await update(key, withoutClaim); return }
    const assignment = claim.assignmentId === null ? null : currentAssignment(state.engine, claim.assignmentId) ?? null
    if (claim.assignmentId !== null && assignment === null) throw new Error("The uncertain assignment is no longer current")
    if (resolution.outcome.kind !== "acted" && resolution.outcome.kind !== "retired" && resolution.outcome.session?.id !== claim.sessionId) throw new Error("The reconciled outcome belongs to a different session")
    await remembered(key, asReported(resolution.outcome), lane, (memory) => {
      const current = memory.uncertainEffects[envelopeId]
      if (current?.kind !== "report") throw new Error("The reconciled report lost its durable effect claim")
      return { ...memory, uncertainEffects: { ...memory.uncertainEffects, [envelopeId]: { ...current, status: "acknowledging" } } }
    }, assignment ?? null)
    await acknowledgeReport(key, lane, claim.sessionId, envelopeId, true)
  })

  const settleQuit = async (key: K, lane: L, stopped: Stopped) => exclusive(key, async () => {
    const memory = memoryOf(key)
    if (unresolvedEffect(memory) !== null) { noteStopped(key, lane, stopped); return }
    const subject = subjectOf(key)
    if (subject === undefined) return
    const assignmentId = memory.bindings[lane]?.assignmentId ?? null
    const kept = memory.sessions[lane]
    if ((kept !== undefined && kept.id !== stopped.session.id) || assignmentId !== stopped.assignmentId) return
    const ended = { ...stopped.session, running: false }
    if (ended.limited === true || (hasLaneGivenUp(memory, source.stampOf(subject), lane) && !memory.pressed)) { await update(key, (current) => endedTurn(current, lane, ended)); return }
    const isStrike = hasEndedByItself(ended) && !isStoppedByPerson(ended) && hasMovedNothing(ended, source.progressOf(subject))
    if (isStrike && state.factsReadAt < stopped.observedAt) { noteStopped(key, lane, stopped); return }
    const reminderKey = reminderKeyOf(assignmentId, source.stampOf(subject))
    if (isStrike && isRemindable(memory, lane) && await isReminded(key, lane, ended, subject, reminderKey)) return
    if (isStrike) { await remembered(key, { kind: "failed", session: ended, stamp: source.stampOf(subject), why: kept?.reportedFailure ?? strikeWhyOf(ended, reminderKey) }, lane); return }
    if (hasEndedByItself(ended)) { await settleEnded(key, lane, ended); return }
    if (keeps && isUnobserved(ended)) { await update(key, (current) => endedTurn(current, lane, ended)); return }
    if (state.factsReadAt < stopped.observedAt) { noteStopped(key, lane, stopped); return }
    await remembered(key, { kind: "failed", session: ended, stamp: source.stampOf(subject), error: ended.error ?? null }, lane)
  })
  const isReminded = async (key: K, lane: L, ended: Session, subject: S, reminderKey: string): Promise<boolean> => {
    if (ended.remindedFor === reminderKey) return false
    const now = io.now()
    const reminded: Session = { ...ended, running: true, reported: false, lastActiveAt: now, remindedFor: reminderKey }
    try { await io.workers.send(reminded, spec.reminder(subject, lane), ["brief"], `remind-${ended.id}-${reminderKey}`) }
    catch (error) {
      if (error instanceof SessionGone) return false
      throw error
    }
    const { offBoard: _, turnEnd: __, ...onBoard } = reminded
    await update(key, (memory) => memory.sessions[lane]?.id === ended.id ? { ...memory, sessions: { ...memory.sessions, [lane]: onBoard } } : memory)
    return true
  }
  const settleEnded = (key: K, lane: L, session: Session) => commit((current) => {
    const memory = memoryIn(current, key)
    const binding = memory.bindings[lane]
    const assignmentId = binding?.assignmentId ?? memory.reserved[lane]
    const isHeld = memory.heldBindings[lane]?.assignmentId === assignmentId || binding?.phase === "ready" || binding?.phase === "drafted"
    const standing = current.engine.assignments.find((entry) => entry.id === assignmentId && entry.status === "assigned")
    const rested = endedTurn(memory, lane, session)
    if (standing === undefined || isHeld) return { next: withSubjectMemory(current, key, rested), result: undefined }
    return { next: withSubjectMemory({ ...current, engine: abandonAssignment(current.engine, standing, "closed") }, key, { ...rested, reserved: without(rested.reserved, lane) }), result: undefined }
  })
  const settleQuits = async () => {
    const quit = stoppedNow
    stoppedNow = new Map()
    for (const [key, lanes] of quit) for (const [lane, stopped] of lanes) await guarded(key, "settle", lane, async () => {
      try { await settleQuit(key, lane, stopped) }
      catch (error) { noteStopped(key, lane, stopped); throw error }
    }, "keeps")
  }

  const halt = async (session: Session) => {
    if (!keeps || io.workers.abort === undefined) return io.workers.stop(session)
    try { await io.workers.abort(session) }
    catch { await io.workers.stop(session) }
  }

  const withoutUnstopped = (memory: Memory<D, L, C>, id: string): Memory<D, L, C> =>
    (memory.unstopped.some((each) => each.id === id) ? { ...memory, unstopped: memory.unstopped.filter((each) => each.id !== id) } : memory)
  const withUnstopped = (memory: Memory<D, L, C>, session: Session): Memory<D, L, C> => ({ ...memory, unstopped: [...withoutUnstopped(memory, session.id).unstopped, session] })
  const stopWorker = async (key: K, session: Session) => {
    try { await halt(session) }
    catch (error) { throw new Error(`Could not stop ${source.label(key)}'s worker: ${messageOf(error)}.`) }
    await update(key, (memory) => withoutUnstopped(memory, session.id))
  }
  const issueHalt = (key: K, session: Session) => {
    void stopWorker(key, session).catch(async (error: unknown) => {
      await update(key, (memory) => withUnstopped(memory, session))
      await noteTrouble(key, { kind: "stop", lane: null, why: messageOf(error), retryable: true })
    })
  }
  const retryStops = async () => {
    for (const [key, memory] of [...state.memories]) for (const session of memory.unstopped) {
      if (onRoster.has(session.id)) await guarded(key, "stop", null, () => stopWorker(key, session), "clears")
      else await update(key, (current) => withoutUnstopped(current, session.id))
    }
  }

  const reap = (subject: S, lane: L, session: Session) => exclusive(source.keyOf(subject), async () => {
    const key = source.keyOf(subject)
    const currentSession = memoryOf(key).sessions[lane]
    const beforeBinding = subject.memory.bindings[lane]
    const currentBinding = memoryOf(key).bindings[lane]
    if (currentSession?.id !== session.id || !currentSession.running || (beforeBinding !== undefined && (currentBinding === undefined || currentBinding.assignmentId !== beforeBinding.assignmentId))) return
    const stamp = source.stampOf(subject)
    if (keeps && hasLaneGivenUp(memoryOf(key), stamp, lane)) {
      await io.workers.stop(session)
      await update(key, (memory) => ({ ...memory, sessions: { ...memory.sessions, [lane]: { ...session, running: false } } }))
      return
    }
    await halt(session)
    await remembered(key, { kind: "failed", session: keeps ? { ...session, running: false } : null, stamp, error: session.error ?? null, ...(session.error === undefined ? { why: STALLED_WITHOUT_A_WORD } : {}) }, lane)
    if (isPastCeiling(session, io.now())) await commit((current) => {
      const memory = memoryIn(current, key)
      const reserved = current.engine.assignments.find((entry) => entry.id === memory.reserved[lane] && entry.status === "assigned")
      if (reserved === undefined) return { next: current, result: undefined }
      return { next: withSubjectMemory({ ...current, engine: abandonAssignment(current.engine, reserved, "closed") }, key, { ...memory, reserved: without(memory.reserved, lane) }), result: undefined }
    })
  })
  const reapStalled = async () => {
    for (const subject of state.subjects.filter((item) => unresolvedEffect(item.memory) === null)) {
      const stalled = sessionsOf(subject.memory).filter(([lane, session]) => isOwned(lane) && isStalled(session, io.now()))
      for (const [lane, session] of stalled) await guarded(source.keyOf(subject), "halt", lane, () => reap(subject, lane, session), "clears")
    }
  }

  const refuseStart = async (lane: Lane<S, D, Io, W, L, C>, key: K, why: string, advice: string) => {
    const previous = beforePress.get(key)
    await commit((current) => {
      const standing = memoryIn(current, key)
      const restored = previous === undefined ? { ...standing, pressed: false } : {
        ...standing,
        pressed: previous.pressed,
        pressedFor: previous.pressedFor,
        asked: previous.asked,
        instruction: previous.instruction,
        writes: previous.writes,
        question: previous.question,
        handled: { ...previous.handled, ...standing.handled },
        handledSources: { ...previous.handledSources, ...standing.handledSources },
      }
      const outage = githubOutageOf(why)
      let memory = unstarted(restored, outage === null ? `Could not start ${lane.name} for ${source.label(key)}: ${why}. ${advice}` : `Could not start ${lane.name} for ${source.label(key)}: ${outage}.`)
      let engine = current.engine
      const assignmentId = standing.reserved[lane.name]
      const pending = engine.assignments.find((entry) => entry.id === assignmentId && entry.status === "assigned")
      if (pending !== undefined) {
        engine = abandonAssignment(engine, pending, "closed")
        memory = { ...memory, reserved: without(memory.reserved, lane.name) }
      }
      return { next: withSubjectMemory({ ...current, engine }, key, memory), result: undefined }
    })
    beforePress.delete(key)
  }

  const recordOutcome = async (key: K, lane: L, outcome: Outcome<D, L, C>, execution: Execution) => {
    if (spec.accounting.kind === "obligations" && execution.kind === "identity") {
      const subject = subjectOf(key)
      if (subject === undefined) throw new Error(`Cannot record ${source.label(key)} without its subject`)
      const selected = spec.accounting.assignment(subject, lane, state.engine, "work")
      if (selected === null || !("kind" in selected) || selected.kind !== "identity") throw new Error("An accounted outcome needs its assignment")
    }
    if (execution.kind === "assignment" && currentAssignment(state.engine, execution.assignment.id) === undefined) throw new Error("The assignment is no longer current")
    if (execution.kind === "assignment" && !ownsAssignment(memoryOf(key), lane, execution.assignment.id)) throw new Error("The assignment does not belong to this execution")
    await remembered(key, outcome, lane, (memory) => memory, execution.kind === "assignment" ? execution.assignment : null)
  }

  const inFlight = new Map<K, Promise<void>>()
  const exclusive = async <T>(key: K, work: () => Promise<T>): Promise<T> => {
    const previous = inFlight.get(key)
    let release!: () => void
    const done = new Promise<void>((resolve) => { release = resolve })
    inFlight.set(key, done)
    if (previous !== undefined) await previous
    try { return await work() }
    finally {
      if (inFlight.get(key) === done) inFlight.delete(key)
      release()
    }
  }
  const forgetWorker = async (key: K, sessionId: string, gone: string) => {
    const forgot = await commit((current) => {
      const memory = memoryIn(current, key)
      const holding = sessionsOf(memory).filter(([, session]) => session.id === sessionId).map(([lane]) => lane)
      if (holding.length === 0) return { next: current, result: [] }
      const forgotten = holding.reduce((standing, lane) => {
        const held = new Set([standing.memory.reserved[lane], standing.memory.bindings[lane]?.assignmentId, standing.memory.heldBindings[lane]?.assignmentId])
        const engine = standing.engine.assignments
          .filter((entry) => held.has(entry.id) && entry.status === "assigned")
          .reduce((ledger, entry) => abandonAssignment(ledger, entry, "closed"), standing.engine)
        const memory = { ...standing.memory, sessions: without(standing.memory.sessions, lane), bindings: without(standing.memory.bindings, lane), heldBindings: without(standing.memory.heldBindings, lane), reserved: without(standing.memory.reserved, lane) }
        return { engine, memory }
      }, { engine: current.engine, memory })
      return { next: withSubjectMemory({ ...current, engine: forgotten.engine }, key, forgotten.memory), result: holding }
    })
    for (const lane of forgot) io.warn(`${lane} for ${source.label(key)}: ${gone}, so a new worker starts`)
  }
  const checkoutGoneOf = (session: Session) => `its old worker ${session.id}'s checkout was gone`
  const sessionGoneOf = (id: string) => `the previous worker ${id} is gone`
  const goneOf = (error: unknown, kept: Session | undefined): { id: string; gone: string } | null => {
    if (error instanceof SessionGone) return { id: error.sessionId, gone: sessionGoneOf(error.sessionId) }
    if (kept !== undefined && isCheckoutGone(messageOf(error))) return { id: kept.id, gone: checkoutGoneOf(kept) }
    return null
  }
  const forgetGoneCheckout = async (key: K, lane: L) => {
    const kept = memoryOf(key).sessions[lane]
    if (kept === undefined || kept.running || kept.checkout === "" || await io.file.exists(kept.checkout)) return
    await forgetWorker(key, kept.id, checkoutGoneOf(kept))
  }
  const onceMore = async <T>(key: K, lane: L, attempt: (gone: string | null) => Promise<T>): Promise<T> => {
    await forgetGoneCheckout(key, lane)
    try { return await attempt(null) }
    catch (error) {
      if (!(error instanceof WorkerGone)) throw error
      return attempt(error.gone)
    }
  }

  const perform = (key: K, laneName: L, work: Lane<S, D, Io, W, L, C>["work"]): Promise<Outcome<D, L, C> | null> => exclusive(key, async () => {
    requireRead()
    return onceMore(key, laneName, async () => {
      const lane = laneNamed(laneName)
      const captured = await commit((current) => {
        const subject = subjectIn(current, key)
        if (subject === undefined) throw new Error(`${source.label(key)} is no longer on the board.`)
        const memory = memoryIn(current, key)
        const uncertain = unresolvedEffect(memory)
        if (uncertain !== null) throw uncertainIn(key, laneName, memory, uncertain)
        if (spec.accounting.kind === "identity") return { next: current, result: { subject, execution: { kind: "identity" } as Execution } }
        const pending = standingAssignment(current.engine, memory.reserved[laneName]) ?? resumable(memory, laneName, current.engine)
        if (pending !== null) return { next: current, result: { subject, execution: { kind: "assignment", assignment: pending } as Execution } }
        const location = spec.accounting.assignment(viewOf(lane, subject), laneName, current.engine, "work")
        if (location === null) throw new NotOwed(source.label(key), laneName)
        if ("kind" in location) return { next: current, result: { subject, execution: { kind: "identity" } as Execution } }
        const orphan = standingAt(current.engine, location)
        if (orphan !== undefined && isHeldLive(memory, orphan.id)) throw new LaneBusy(source.label(key), laneName, orphan.id)
        const engine = orphan === undefined ? current.engine : abandonAssignment(current.engine, orphan, "given-up")
        const owed = orphan === undefined ? location : spec.accounting.assignment(viewOf(lane, subject), laneName, engine, "work")
        if (owed === null || "kind" in owed) throw new Error(`${source.label(key)}'s ${laneName} lane owes nothing once assignment ${orphan?.id} is given up`)
        const begun = captureAssignment(engine, owed)
        const nextMemory = { ...memory, reserved: { ...memory.reserved, [laneName]: begun.assignment.id } }
        const next = withSubjectMemory({ ...current, engine: begun.engine }, key, nextMemory)
        return { next, result: { subject: withMemory(subject, nextMemory), execution: { kind: "assignment", assignment: begun.assignment } as Execution } }
      })
      let outcome: Outcome<D, L, C>
      try { outcome = await work(captured.subject, io, handoff, captured.execution) }
      catch (error) {
        const why = messageOf(error)
        const gone = goneOf(error, captured.subject.memory.sessions[laneName])
        if (gone !== null) { await forgetWorker(key, gone.id, gone.gone); throw new WorkerGone(why, gone.gone) }
        const configuration = io.configuration()
        if (configuration !== null && isConfigurationRefusal(why)) {
          await refuseStart(lane, key, why, CONFIGURATION_ADVICE)
          throw new ConfigurationRefused(memoryOf(key).actionError ?? why, configuration)
        }
        if (!isOversizedMessage(why)) { await refuseStart(lane, key, why, "Try again."); return null }
        await refuseStart(lane, key, why, CANNOT_RETRY_ADVICE)
        throw new CannotRetry(memoryOf(key).actionError ?? why)
      }
      await recordOutcome(key, laneName, outcome, captured.execution)
      beforePress.delete(key)
      return outcome
    })
  })

  const boundAssignment = (memory: Memory<D, L, C>, engine: Ledger, lane: L): Assignment | undefined =>
    [memory.heldBindings[lane]?.assignmentId, memory.reserved[lane], memory.bindings[lane]?.assignmentId]
      .map((id) => id === undefined ? undefined : currentAssignment(engine, id))
      .find((assignment) => assignment !== undefined)

  const draftedOf = (key: K, lane: L, route: string): Drafted => {
    const memory = memoryOf(key)
    const binding = memory.bindings[lane]
    if (binding === undefined) return { kind: "missing" }
    const assignment = currentAssignment(state.engine, binding.assignmentId)
    if (memory.sessions[lane]?.id !== binding.sessionId || binding.phase !== "drafted" || assignment?.status !== "assigned" || assignment.route !== route) return { kind: "stale" }
    return { kind: "drafted", assignment }
  }

  const effectAssignment = <T>(subject: S, memory: Memory<D, L, C>, engine: Ledger, lane: L, work: Effect<Io, Memory<D, L, C>, T>): { memory: Memory<D, L, C>; engine: Ledger; assignment: Assignment; created: boolean } => {
    if (spec.accounting.kind !== "obligations") throw new Error("An effect needs obligation accounting")
    const bound = boundAssignment(memory, engine, lane)
    if (work.credit === "complete" && bound !== undefined && !Object.values(memory.uncertainEffects).some((claim) => claim.kind === "manual" && claim.assignmentId === bound.id && isUnresolvedEffect(claim))) return { memory, engine, assignment: bound, created: false }
    const retired = work.reopenRoute === null ? { memory, engine } : retireHeldAt(memory, engine, work.reopenRoute)
    const opened = work.reopenRoute === null ? retired.engine : reopen(retired.engine, work.reopenRoute)
    const selection = spec.accounting.assignment(withMemory(subject, retired.memory), lane, opened, "effect") ?? boundAssignment(retired.memory, opened, lane) ?? null
    if (selection === null || "kind" in selection) throw new Error(`Nothing is owed for ${source.label(source.keyOf(subject))}'s ${lane} lane.`)
    const begun = captureAssignment(opened, selection)
    return { memory: { ...retired.memory, reserved: { ...retired.memory.reserved, [lane]: begun.assignment.id } }, engine: begun.engine, assignment: begun.assignment, created: true }
  }

  const claimEffect = <T>(current: StoreState<S, D, L, W, K, C>, key: K, lane: L, work: Effect<Io, Memory<D, L, C>, T>) => {
    const subject = subjectIn(current, key)
    if (subject === undefined) throw new Error(`${source.label(key)} is no longer on the board.`)
    const { memory, engine, assignment, created } = effectAssignment(subject, memoryIn(current, key), current.engine, lane, work)
    const uncertain = unresolvedEffect(memory)
    if (uncertain !== null) throw uncertainIn(key, lane, memory, uncertain)
    const effectId = `${String(key)}:${lane}:${assignment.id}:${Object.values(memory.uncertainEffects).filter((claim) => claim.kind === "manual").length + 1}`
    const claim = { kind: "manual" as const, lane, assignmentId: assignment.id, created, status: "uncertain" as const, intent: work.intent(effectId), claimedAt: io.now() }
    const claimed = { ...memory, uncertainEffects: { ...memory.uncertainEffects, [manualEffectKey(effectId)]: claim } }
    return { next: withSubjectMemory({ ...current, engine }, key, claimed), result: effectId }
  }

  const resolveEffect = <T>(current: StoreState<S, D, L, W, K, C>, key: K, lane: L, effectId: string, work: Effect<Io, Memory<D, L, C>, T>, verified: Settled<T>): StoreState<S, D, L, W, K, C> => {
    const memory = memoryIn(current, key)
    const effectKey = manualEffectKey(effectId)
    const claim = memory.uncertainEffects[effectKey]
    if (claim?.kind !== "manual" || claim.lane !== lane || claim.status !== "uncertain") throw new Error(`${source.label(key)} has no uncertain ${lane} effect ${effectId}.`)
    if (!sameIntent(claim.intent, work.intent(effectId))) throw new Error(`${source.label(key)}'s ${lane} effect ${effectId}: the effect handed to settle is not the one that ran.`)
    if (verified.kind === "absent") throw new Error(verified.why)
    const assignment = currentAssignment(current.engine, claim.assignmentId)
    if (assignment === undefined) throw new Error(`${source.label(key)}'s ${lane} effect ${effectId} has no current assignment.`)
    const settled = work.then({ ...memory, uncertainEffects: { ...memory.uncertainEffects, [effectKey]: { ...claim, status: "resolved" } } }, verified.result)
    if (work.credit === "confirm") return withSubjectMemory(current, key, withAct(settled))
    const engine = creditOrContinue(current.engine, assignment, work.scope)
    let nextMemory = settled
    if (nextMemory.reserved[lane] === assignment.id) nextMemory = { ...nextMemory, reserved: without(nextMemory.reserved, lane) }
    const binding = nextMemory.bindings[lane]
    if (binding?.assignmentId === assignment.id) nextMemory = { ...nextMemory, bindings: { ...nextMemory.bindings, [lane]: { ...binding, phase: "completed" } } }
    if (nextMemory.heldBindings[lane]?.assignmentId === assignment.id) nextMemory = { ...nextMemory, heldBindings: without(nextMemory.heldBindings, lane), landing: null }
    return withSubjectMemory({ ...current, engine }, key, nextMemory)
  }
  const resolve = async <T>(key: K, lane: L, effectId: string, work: Effect<Io, Memory<D, L, C>, T>, verified: Settled<T>) => {
    await commit((current) => ({ next: resolveEffect(current, key, lane, effectId, work, verified), result: undefined }))
    if (work.credit === "confirm" && pace.afterAct === "read") quicken()
  }

  const effect = <T>(key: K, lane: L, work: Effect<Io, Memory<D, L, C>, T>): Promise<T> => exclusive(key, async () => {
    requireRead()
    const effectId = await commit((current) => claimEffect(current, key, lane, work))
    const result = await work.run(io, effectId)
    await resolve(key, lane, effectId, work, { kind: "verified", result })
    return result
  })

  const settle = <T>(key: K, lane: L, effectId: string, work: Effect<Io, Memory<D, L, C>, T>, verified: Settled<T>): Promise<void> => exclusive(key, () => resolve(key, lane, effectId, work, verified))

  const retractEffect = (current: StoreState<S, D, L, W, K, C>, key: K, lane: L, effectId: string): StoreState<S, D, L, W, K, C> => {
    const memory = memoryIn(current, key)
    const effectKey = manualEffectKey(effectId)
    const claim = memory.uncertainEffects[effectKey]
    if (claim === undefined) return current
    if (claim.kind !== "manual" || claim.lane !== lane || !isUnresolvedEffect(claim)) throw new Error(`${source.label(key)}'s ${lane} effect ${effectId} is not an interrupted write to drop.`)
    let engine = current.engine
    let next = memory
    if (claim.created) {
      const assignment = currentAssignment(engine, claim.assignmentId)
      if (assignment !== undefined) engine = abandonAssignment(engine, assignment, "closed")
      if (next.reserved[lane] === claim.assignmentId) next = { ...next, reserved: without(next.reserved, lane) }
    }
    const { [effectKey]: _dropped, ...uncertainEffects } = next.uncertainEffects
    next = { ...next, uncertainEffects }
    if (next.actionError === UNCERTAIN_WORD && unresolvedEffect(next) === null) next = { ...next, actionError: null }
    return withSubjectMemory({ ...current, engine }, key, next)
  }

  const retract = (key: K, lane: L, effectId: string): Promise<void> => exclusive(key, async () => {
    await commit((current) => ({ next: retractEffect(current, key, lane, effectId), result: undefined }))
  })

  const heldKeys = new Set<K>()
  const holdLanes = (key: K): void => { heldKeys.add(key) }
  const applyHolds = async () => {
    const held = [...heldKeys]
    heldKeys.clear()
    for (const key of held) await update(key, withAct)
  }

  const modeFor = (lane: Lane<S, D, Io, W, L, C>): Mode => (lane.switch === null ? "off" : state.switches[lane.switch])
  const viewOf = (lane: Lane<S, D, Io, W, L, C>, subject: S): S => asSeenBy(subject, lane.name, modeFor(lane))

  const failStoppedPresses = async (lane: Lane<S, D, Io, W, L, C>, subjects: S[]) => {
    for (const subject of subjects.filter((subject) => subject.memory.pending === lane.name && unresolvedEffect(subject.memory) === null)) {
      const reasons = stops(lane.rules, subject, io.settings.me)
      if (reasons.length) await refuseStart(lane, source.keyOf(subject), reasonsOf(reasons), "Refresh and try again.")
    }
  }

  const startOwed = (subject: S, lane: Lane<S, D, Io, W, L, C>) => guarded(source.keyOf(subject), "start", lane.name, async () => {
    try {
      if (await perform(source.keyOf(subject), lane.name, lane.work) !== null) return true
      throw new Error(memoryOf(source.keyOf(subject)).actionError ?? `${lane.name} did not start`)
    }
    catch (error) {
      if (error instanceof LaneBusy) return false
      if (!(error instanceof NotOwed) && !(error instanceof UncertainEffect)) throw error
      io.warn(error.message)
      return false
    }
  }, "clears")

  const checkParked = async () => {
    for (const [key, memory] of [...state.memories]) {
      const parked = memory.parked
      if (parked === null || parked.met) continue
      await guarded(key, "station", parked.lane, async () => {
        if (!(await spec.conditions.isMet(parked.waitsOn))) return
        await update(key, (current) => (current.parked === null ? current : { ...current, parked: { ...current.parked, met: true }, ...(current.parked.pressed ? { pressed: true, pressedFor: current.parked.lane } : {}) }))
      }, "clears")
    }
  }

  const isResumeRead = (subject: S, lane: L): boolean => {
    if (!isRosterAhead || resumable(subject.memory, lane, state.engine) === null) return true
    quicken()
    return false
  }
  const tickLane = async (lane: Lane<S, D, Io, W, L, C>) => {
    const subjects = state.subjects.map((subject) => viewOf(lane, subject))
    await failStoppedPresses(lane, subjects)
    const picked = candidates(lane, subjects, io.settings.me, source.order).filter((subject) => {
      if (unresolvedEffect(subject.memory) !== null || stoppedNow.has(source.keyOf(subject)) || isWaitingOut(subject.memory, "start", lane.name) || isHeldForConfiguration(subject.memory, lane.name, io.configuration())) return false
      if (!isResumeRead(subject, lane.name)) return false
      if (spec.accounting.kind === "identity") return true
      if (subject.memory.reserved[lane.name] !== undefined || resumable(subject.memory, lane.name, state.engine) !== null) return true
      return spec.accounting.assignment(subject, lane.name, state.engine, "work") !== null
    })
    const sized = lane.needsWorker ? withinCapacity(picked, io.settings.capacity, activeWorkers(subjects, ownedLanes)) : picked
    const isInFlight = (subject: S) => subject.memory.reserved[lane.name] !== undefined || resumable(subject.memory, lane.name, state.engine) !== null
    const hasFailedToStart = (subject: S) => subject.memory.actionError !== null
    const throttle = lane.startsPerTick
    const fresh = throttle === undefined ? [] : sized.filter((subject) => !isInFlight(subject)).sort((a, b) => Number(hasFailedToStart(a)) - Number(hasFailedToStart(b)) || throttle.startOrder(a, b)).slice(0, throttle.count)
    const batch = throttle === undefined ? sized : [...sized.filter(isInFlight), ...fresh]
    await Promise.all(batch.map((subject) => startOwed(subject, lane)))
  }

  const orphanStanding = (memory: Memory<D, L, C>, engine: Ledger, lane: L, session: Session) => {
    const binding = memory.bindings[lane]
    if (binding === undefined || memory.parked?.lane === lane || !isOwned(lane) || !isAbandoned(session, io.now()) || binding.phase !== "running" || binding.sessionId !== session.id || unresolvedEffect(memory) !== null) return null
    const standing = currentAssignment(engine, binding.assignmentId)
    return standing?.status === "assigned" ? { binding, standing } : null
  }
  const releaseOrphans = async () => {
    for (const subject of state.subjects) {
      const key = source.keyOf(subject)
      for (const [lane, session] of sessionsOf(subject.memory)) {
        const isStopPending = stoppedNow.get(key)?.has(lane) ?? false
        if (!isStopPending && orphanStanding(subject.memory, state.engine, lane, session) !== null) await guarded(key, "settle", lane, () => exclusive(key, async () => {
          const isReportWaiting = io.reports.peek === undefined || await io.reports.peek(session) !== null
          if (isReportWaiting) return
          await commit((current) => {
            const memory = memoryIn(current, key)
            const kept = memory.sessions[lane]
            const orphan = kept === undefined ? null : orphanStanding(memory, current.engine, lane, kept)
            if (orphan === null || (stoppedNow.get(key)?.has(lane) ?? false)) return { next: current, result: undefined }
            const released = { ...memory, bindings: { ...memory.bindings, [lane]: { ...orphan.binding, phase: "completed" as const } }, reserved: without(memory.reserved, lane), actionError: workerDiedWords(source.label(key), lane) }
            return { next: withSubjectMemory({ ...current, engine: abandonAssignment(current.engine, orphan.standing, "closed") }, key, released), result: undefined }
          })
        }), "keeps")
      }
    }
  }

  const touched = (memory: Memory<D, L, C>, sessionId: string): Memory<D, L, C> => {
    const now = io.now()
    return { ...memory, sessions: Object.fromEntries(sessionsOf(memory).map(([lane, session]) => [lane, session.id === sessionId ? { ...session, lastActiveAt: now } : session])) as Memory<D, L, C>["sessions"] }
  }

  const ageTroubles = async () => {
    const waiting = [...state.memories].filter(([, memory]) => memory.troubles.some((trouble) => trouble.wait > 0)).map(([key]) => key)
    if (waiting.length > 0) await commit((current) => ({ next: waiting.reduce((next, key) => withSubjectMemory(next, key, aged(memoryIn(next, key))), current), result: undefined, durable: false }))
  }

  const isUnsettled = (key: K, id: string): boolean => {
    const claim = memoryOf(key).uncertainEffects[id]
    return claim !== undefined && isUnresolvedEffect(claim)
  }
  const uncertainOf = (memory: Memory<D, L, C>): Uncertain<L>[] =>
    Object.entries(memory.uncertainEffects).filter(([, effect]) => effect.status === "uncertain").map(([id, effect]) => ({ id, effect }))
  const holdersOf = (memory: Memory<D, L, C>, claim: UncertainClaim<L>): string[] => [
    ...(claim.kind === "report" ? [claim.sessionId] : []),
    ...Object.entries(memory.lastAssignments).filter(([, last]) => last.assignmentId === claim.assignmentId).map(([sessionId]) => sessionId),
    ...[...Object.values<ExecutionBinding | undefined>(memory.bindings), ...Object.values<HeldBinding | undefined>(memory.heldBindings)].flatMap((bound) => (bound !== undefined && bound.assignmentId === claim.assignmentId ? [bound.sessionId] : [])),
  ]
  const isHeld = (memory: Memory<D, L, C>, claim: UncertainClaim<L>, roster: readonly Session[]): boolean => {
    const holders = holdersOf(memory, claim)
    return roster.some((session) => holders.includes(session.id))
  }
  const headOf = (memory: Memory<D, L, C>, claim: UncertainClaim<L>): Stamp | null => {
    const assignment = claim.assignmentId === null ? undefined : state.engine.assignments.find((entry) => entry.id === claim.assignmentId)
    if (assignment !== undefined) return assignment.scope
    return claim.kind === "report" ? memory.lastAssignments[claim.sessionId]?.head ?? null : null
  }
  const hasNeverRun = async (subject: S, claim: UncertainClaim<L>): Promise<boolean> => {
    const memory = memoryOf(source.keyOf(subject))
    if (restingUntil() !== null || headOf(memory, claim) !== source.stampOf(subject)) return false
    return !isHeld(memory, claim, await io.roster())
  }
  const verifyEffect = async (subject: S, uncertain: Uncertain<L>): Promise<void> => {
    const key = source.keyOf(subject)
    const { id, effect: claim } = uncertain
    const verdict = spec.verify === undefined ? "unknown" : await spec.verify(subject, uncertain, io, () => hasNeverRun(subject, claim))
    if (!isUnsettled(key, id)) return
    if (verdict === "unknown") {
      const cause = memoryOf(key).troubles.find((trouble) => trouble.kind !== "effect" && trouble.lane === claim.lane)
      const began = cause === undefined ? "" : ` after ${cause.why}`
      throw new Error(`Tend cannot tell whether ${source.label(key)}'s ${claim.lane} ${claimNoun(claim)} reached its source${began}; it checks again. ${settleWords(key, claim.lane)}`)
    }
    if (claim.kind === "manual") await retract(key, claim.lane, manualEffectId(id))
    else await reconcileReport(key, claim.lane, id, { kind: "retry-if-uncertain" })
    await update(key, (memory) => (memory.actionError === UNCERTAIN_WORD && unresolvedEffect(memory) === null ? { ...memory, actionError: null } : memory))
  }
  const unresolvedOf = (memory: Memory<D, L, C>): Uncertain<L>[] =>
    Object.entries(memory.uncertainEffects).filter(([, effect]) => isUnresolvedEffect(effect)).map(([id, effect]) => ({ id, effect }))
  const lineUnheld = async (subject: S): Promise<void> => {
    const key = source.keyOf(subject)
    const memory = memoryOf(key)
    const stale = unresolvedOf(memory).filter(({ effect }) => effect.status !== "uncertain" && (effect.claimedAt === null || io.now() - effect.claimedAt > UNHELD_LINE_MS) && troubleOf(memory, "effect", effect.lane) === undefined)
    if (stale.length === 0) return
    const roster = await io.roster()
    for (const { id, effect } of stale.filter((each) => !isHeld(memory, each.effect, roster))) await noteTrouble(key, { kind: "effect", lane: effect.lane, why: refusalOf(key, memory, id), retryable: false })
  }
  const verifyEffects = async () => {
    for (const subject of state.subjects) {
      const key = source.keyOf(subject)
      const unresolved = unresolvedOf(memoryOf(key))
      const settled = memoryOf(key).troubles.filter((trouble) => trouble.kind === "effect" && !unresolved.some((each) => each.effect.lane === trouble.lane))
      for (const trouble of settled) await clearTrouble(key, "effect", trouble.lane)
      const checked = inFlight.has(key) ? [] : uncertainOf(memoryOf(key))
      for (const each of checked) await guarded(key, "effect", each.effect.lane, () => verifyEffect(subject, each), "clears")
      if (!inFlight.has(key)) await lineUnheld(subject)
    }
  }

  const settleEffect = async (key: K, lane: string, settling: Settling): Promise<string> => {
    const claims = unresolvedOf(memoryOf(key)).filter(({ effect }) => effect.lane === lane)
    const label = source.label(key)
    if (claims.length === 0) throw new Refusal(`${label} has no cut-off ${lane} write to settle.`)
    const noun = claimNoun(claims[0]!.effect)
    for (const { id, effect } of claims) {
      if (settling.outcome === "never-ran" && effect.kind === "manual") await retract(key, effect.lane, manualEffectId(id))
      else if (settling.outcome === "never-ran") await reconcileReport(key, effect.lane, id, { kind: "retry" })
      else if (effect.kind === "manual") await update(key, (memory) => ({ ...memory, uncertainEffects: { ...memory.uncertainEffects, [id]: { ...effect, status: "resolved" } } }))
      else {
        await update(key, (memory) => ({ ...memory, uncertainEffects: { ...memory.uncertainEffects, [id]: { ...effect, status: "acknowledging" } } }))
        await acknowledgeReport(key, effect.lane, effect.sessionId, id, true)
      }
    }
    await update(key, (memory) => (memory.actionError === UNCERTAIN_WORD && unresolvedEffect(memory) === null ? { ...memory, actionError: null } : memory))
    await clearTrouble(key, "effect", claims[0]!.effect.lane)
    const ran = settling.outcome === "ran" ? "it ran" : "it never ran"
    io.warn(`${settling.by} settled ${label}'s ${lane} ${noun}: ${ran}. Reason: ${settling.reason}`)
    quicken()
    return settling.outcome === "ran" ? `${label}'s ${lane} ${noun} is settled: it ran.` : `${label}'s ${lane} ${noun} is settled: it never ran, so the lane may start again.`
  }

  const isTroubleStanding = (memory: Memory<D, L, C>, stamp: Stamp, trouble: Trouble<L>): boolean => {
    if (GIVEN_UP_TROUBLES.includes(trouble.kind)) return trouble.at === stamp && trouble.lane !== null && hasLaneGivenUp(memory, stamp, trouble.lane)
    if (trouble.kind === "stop") return memory.unstopped.length > 0
    if (trouble.kind === "ledger") return memory.unledgered.some((record) => record.lane === trouble.lane)
    if (SESSION_TROUBLES.includes(trouble.kind) && (trouble.lane === null || memory.sessions[trouble.lane] === undefined)) return false
    return trouble.at === stamp || (trouble.retryable && trouble.wait > 0) || (trouble.lane !== null && isHeldForConfiguration(memory, trouble.lane, io.configuration()))
  }
  const noteGivenUp = async (subject: S) => {
    const key = source.keyOf(subject)
    const memory = memoryOf(key)
    const unnoted = givenUpAt(memory, source.stampOf(subject)).filter(([lane]) => GIVEN_UP_TROUBLES.every((kind) => troubleOf(memory, kind, lane) === undefined))
    for (const [lane, failure] of unnoted) await noteTrouble(key, givenUpTroubleOf(memory, lane, failure, memory.sessions[lane] ?? null))
  }
  const handOn = async (subject: S | null, trouble: Trouble<L>): Promise<boolean> => {
    if (spec.onStuck === undefined) return false
    try { await spec.onStuck(subject, trouble, io) }
    catch (error) {
      io.warn(`${subject === null ? "The pass" : source.label(source.keyOf(subject))}: its stuck ${trouble.kind} could not be handed on: ${messageOf(error)}`)
      return false
    }
    return true
  }
  const routeStuck = async () => {
    for (const subject of state.subjects) {
      const key = source.keyOf(subject)
      await spec.watch.subject(source.label(key), async () => {
        await noteGivenUp(subject)
        const ended = memoryOf(key).troubles.filter((trouble) => !isTroubleStanding(memoryOf(key), source.stampOf(subject), trouble))
        for (const trouble of ended) await clearTrouble(key, trouble.kind, trouble.lane)
        const unrouted = memoryOf(key).troubles.filter((trouble) => !trouble.routed && isStuck(trouble))
        for (const trouble of unrouted) if (await handOn(withMemory(subject, memoryOf(key)), trouble)) await update(key, (current) => routedTrouble(current, trouble.kind, trouble.lane))
      })
    }
  }

  const pass = async (isCurrent: () => boolean) => {
    const reading: (readonly [string, () => Promise<unknown>])[] = [["ageing troubles", ageTroubles], ["reading the source", () => (isRefreshDue() ? refreshUnlessResting() : syncRoster())]]
    const acting: (readonly [string, () => Promise<unknown>])[] = [
      ["settling reports", settleReports],
      ["settling quits", settleQuits],
      ["reaping stalled workers", reapStalled],
      ["retrying stops", retryStops],
      ["reading the source again", () => (isRefreshDue() ? refreshUnlessResting() : Promise.resolve())],
      ["applying holds", applyHolds],
      ["checking parked work", checkParked],
      ...lanes.map((lane) => [`the ${lane.name} lane`, () => tickLane(lane)] as const),
      ["releasing orphans", releaseOrphans],
      ["retrying the ledger", retryLedger],
      ["verifying effects", verifyEffects],
      ["routing stuck work", routeStuck],
    ]
    for (const [name, step] of reading) {
      if (!isCurrent()) return
      await spec.watch.phase(name, step)
    }
    for (const [name, step] of isSeededOnly ? [] : acting) {
      if (!isCurrent()) return
      await spec.watch.phase(name, step)
    }
    if (isCurrent()) hasToldOfHang = false
  }

  let passes = 0
  let hasToldOfHang = false
  let ticking: { readonly pass: Promise<void>; readonly since: number } | null = null
  const begin = () => {
    passes += 1
    const mine = passes
    const since = io.now()
    const run: Promise<void> = pass(() => passes === mine).catch(async (error: unknown) => {
      if (!(error instanceof PhaseOverran)) throw error
      await tellOfHang(since, error.message)
    }).finally(() => { if (ticking?.pass === run) ticking = null })
    ticking = { pass: run, since }
    return run
  }
  const letGo = async (hung: { since: number }) => {
    ticking = null
    passes += 1
    await tellOfHang(hung.since, `a pass begun ${Math.round((io.now() - hung.since) / 60_000)} minutes ago never finished, so the station let it go and began another`)
  }
  const tellOfHang = async (since: number, why: string) => {
    io.warn(`${spec.ledger.station}: ${why}`)
    if (hasToldOfHang) return
    hasToldOfHang = await handOn(null, { kind: "pass", lane: null, at: "", since, attempts: 1, retryable: false, why, wait: 0, routed: false })
  }
  const tick = async () => {
    if (ticking !== null && io.now() - ticking.since > HUNG_PASS_MS) await letGo(ticking)
    return ticking === null ? begin() : ticking.pass
  }

  const laneNamed = (name: L) => {
    const lane = lanes.find((candidate) => candidate.name === name)
    if (lane === undefined) throw new Error(`There is no ${name} lane.`)
    return lane
  }

  type PressHow = { undoes?: boolean; asks?: boolean; writes?: boolean; reopen?: { route: string; relay: (session: Session, said: Said, assignment: Assignment, io: Io) => Promise<void> } }
  const press = (key: K, laneName: L, said: Said | null = null, how: PressHow = {}): Promise<Pressed> => exclusive(key, async () => {
    requireRead()
    return onceMore(key, laneName, (gone) => pressOnce(key, laneName, said, how, gone))
  })
  const refuseUnheard = (lane: Lane<S, D, Io, W, L, C>, key: K, subject: S, said: Said) => {
    const reasons = said.by === "user" ? [] : stops(lane.hears, subject, io.settings.me)
    if (reasons.length > 0) throw new Error(`${source.label(key)}'s ${lane.name} worker hears no words now: ${reasonsOf(reasons)}.`)
  }
  const reached = (session: Session) => session.offBoard === true ? `brought back ${session.id}` : `relayed to ${session.id}`
  const pressOnce = async (key: K, laneName: L, said: Said | null, how: PressHow, gone: string | null): Promise<Pressed> => {
    const lane = laneNamed(laneName)
    const result = await commit<{ kind: "relay"; session: Session } | { kind: "startedWithWords"; previous: Memory<D, L, C>; subject: S; session: Session; isOwn: boolean; assignment: Assignment; said: Said } | { kind: "reopenedRelay"; session: Session; assignment: Assignment; said: Said } | { kind: "pressed"; previous: Memory<D, L, C>; admitted: true } | { kind: "waiting"; why: string }>((current) => {
      const memory = memoryIn(current, key)
      const uncertain = unresolvedEffect(memory)
      if (uncertain !== null) throw uncertainIn(key, laneName, memory, uncertain)
      const subject = subjectIn(current, key)
      const undoes = how.undoes === true ? laneName : null
      const wake = subject === undefined || !doesOwnSessions(lane) ? null : sessionToWake(subject, laneName, handoff)
      const toWake = wake?.session ?? null
      const pressOf = (standing: Memory<D, L, C>, words: Said | null) => how.asks === true && words !== null ? presses.ask(standing, laneName, words, undoes, how.writes) : presses.press(standing, laneName, words, undoes, how.writes)
      const beginReopened = (nextMemory: Memory<D, L, C>, session: Session | null) => {
        if (subject === undefined || spec.accounting.kind !== "obligations" || how.reopen === undefined) throw new Error("Reopen needs an accounted subject")
        const retired = retireHeldAt(nextMemory, current.engine, how.reopen.route)
        const reopened = reopen(retired.engine, how.reopen.route)
        const selection = spec.accounting.assignment(withMemory(subject, retired.memory), laneName, reopened, "work")
        if (selection === null || "kind" in selection) throw new Error("Reopen needs a new assignment")
        const begun = captureAssignment(reopened, selection)
        const saved = session === null
          ? { ...retired.memory, reserved: { ...retired.memory.reserved, [laneName]: begun.assignment.id }, pending: laneName, actionError: null, refusal: null }
          : bindExecution({ ...retired.memory, pressed: false, pending: null, question: null, refusal: null }, laneName, begun.assignment, session)
        const next = withSubjectMemory({ ...current, engine: begun.engine }, key, saved)
        return { next, assignment: begun.assignment }
      }
      if (said !== null && toWake !== null) {
        if (subject !== undefined) refuseUnheard(lane, key, subject, said)
        if (how.reopen !== undefined) {
          const memoryForRelay = { ...(undoes === null ? memory : presses.undo(memory, undoes)), refusal: null }
          const reopened = beginReopened(memoryForRelay, toWake)
          return { next: reopened.next, result: { kind: "reopenedRelay" as const, session: toWake, assignment: reopened.assignment, said } }
        }
        if (subject !== undefined && spec.accounting.kind === "obligations") {
          const binding = memory.bindings[laneName]
          const isBoundHere = binding !== undefined && binding.sessionId === toWake.id && binding.phase !== "completed" && currentAssignment(current.engine, binding.assignmentId) !== undefined
          if (!isBoundHere) {
            const pressedMemory = pressOf(memory, said)
            const pressedSubject = withMemory(subject, pressedMemory)
            if (stops(lane.rules, pressedSubject, io.settings.me).length === 0) {
              const selection = spec.accounting.assignment(pressedSubject, laneName, current.engine, "work")
              if (selection !== null && !("kind" in selection)) {
                const begun = captureAssignment(current.engine, selection)
                const session = { ...toWake, reported: false }
                const sessions = { ...memory.sessions, [laneName]: session }
                if (wake?.from !== undefined) delete sessions[wake.from]
                const nextMemory = bindExecution({ ...pressedMemory, sessions, reserved: { ...memory.reserved, [laneName]: begun.assignment.id }, refusal: null }, laneName, begun.assignment, session)
                const next = withSubjectMemory({ ...current, engine: begun.engine }, key, nextMemory)
                const briefMemory = { ...nextMemory, instruction: memory.instruction }
                return { next, result: { kind: "startedWithWords" as const, previous: memory, subject: withMemory(subject, briefMemory), session: toWake, isOwn: wake?.from === undefined, assignment: begun.assignment, said } }
              }
            }
          }
        }
        const nextMemory = touched({ ...(undoes === null ? memory : presses.undo(memory, undoes)), refusal: null }, toWake.id)
        return { next: withSubjectMemory(current, key, nextMemory), result: { kind: "relay" as const, session: toWake } }
      }
      if (isBusy(memory) && !isStopping(memory)) throw new Error(`${source.label(key)} already has a worker running.`)
      if (memory.pending) throw new Error(`A ${memory.pending} press is already pending on ${source.label(key)}.`)
      const nextMemory = pressOf(memory, said)
      if (subject === undefined) throw new Error(`${source.label(key)} is no longer on the board.`)
      const reasons = stops(lane.rules, withMemory(subject, nextMemory), io.settings.me)
      if (reasons.length && said === null) throw new Error(`Cannot ${lane.name} ${source.label(key)}: ${reasonsOf(reasons)}. Refresh and try again.`)
      if (reasons.length) {
        const why = reasonsOf(reasons)
        const waiting = { ...nextMemory, actionError: `Could not start ${lane.name} for ${source.label(key)} yet: ${why}. The words wait for it.` }
        return { next: withSubjectMemory(current, key, waiting), result: { kind: "waiting" as const, why } }
      }
      if (how.reopen !== undefined) {
        const reopened = beginReopened(nextMemory, null)
        return { next: reopened.next, result: { kind: "pressed" as const, previous: memory, admitted: true as const } }
      }
      const saved = { ...nextMemory, pending: lane.name, actionError: null, refusal: null }
      return { next: withSubjectMemory(current, key, saved), result: { kind: "pressed" as const, previous: memory, admitted: true as const } }
    })
    if (result.kind === "relay") {
      try { await io.workers.relay(result.session, said!) }
      catch (error) {
        const lost = goneOf(error, result.session)
        if (lost === null) throw error
        await forgetWorker(key, lost.id, lost.gone)
        throw new WorkerGone(messageOf(error), lost.gone)
      }
      return { status: "relayed", says: reached(result.session) }
    }
    if (result.kind === "startedWithWords") {
      beforePress.set(key, result.previous)
      const stamp = source.stampOf(result.subject)
      const rebrief = result.isOwn && result.session.briefedAt === stamp ? lane.rebrief : null
      const persons = personsWords(result.said)
      let started: Outcome<D, L, C>
      try {
        if (rebrief === null) {
          started = await lane.work(result.subject, io, handoff, { kind: "assignment", assignment: result.assignment })
        } else {
          const now = io.now()
          const session = { ...result.session, running: true, reported: false, startedAt: now, lastActiveAt: now }
          await io.workers.send(session, rebrief(result.subject, persons === null ? result.said : null, result.assignment, io), ["brief"], `rebrief-${session.id}-${result.session.startedAt}-${result.assignment.id}`)
          const { offBoard: _, ...onBoard } = session
          started = { kind: "started", session: onBoard, stamp, relayed: persons }
        }
        if (started.kind !== "started") throw new Error("Word-bearing work did not start a worker")
      } catch (error) {
        const lost = goneOf(error, result.isOwn ? result.session : undefined)
        if (lost !== null) {
          await commit((current) => ({ next: withSubjectMemory({ ...current, engine: abandonAssignment(current.engine, result.assignment, "closed") }, key, result.previous), result: undefined }))
          beforePress.delete(key)
          await forgetWorker(key, lost.id, lost.gone)
          throw new WorkerGone(messageOf(error), lost.gone)
        }
        await refuseStart(lane, key, messageOf(error), "Try again.")
        throw error
      }
      await recordOutcome(key, laneName, started, { kind: "assignment", assignment: result.assignment })
      beforePress.delete(key)
      const relayed = rebrief === null ? result.said : persons
      if (relayed !== null) await io.workers.relay(started.session, relayed)
      await update(key, (memory) => heardBy(memory, started.session.id, persons))
      return { status: "started", says: startedSays(laneName, result.session, started.session, gone) }
    }
    if (result.kind === "reopenedRelay") {
      if (how.reopen === undefined) throw new Error("Reopened work needs its relay")
      await how.reopen.relay(result.session, result.said, result.assignment, io)
      return { status: "relayed", says: reached(result.session) }
    }
    if (result.kind === "waiting") return { status: "waiting", why: result.why }
    beforePress.set(key, result.previous)
    quicken()
    return { status: "pending", says: gone === null ? `the ${laneName} lane starts on its next pass` : `a new ${laneName} worker starts (${gone})` }
  }

  const say = (key: K, laneName: L, said: Said): Promise<void> => exclusive(key, async () => {
    const lane = laneNamed(laneName)
    const result = await commit<{ kind: "relay"; session: Session } | { kind: "held" }>((current) => {
      const memory = memoryIn(current, key)
      const subject = subjectIn(current, key)
      if (subject === undefined) throw new Error(`${source.label(key)} is no longer on the board.`)
      const toWake = doesOwnSessions(lane) ? sessionToWake(subject, laneName, handoff).session : null
      if (toWake !== null) refuseUnheard(lane, key, subject, said)
      if (toWake !== null) return { next: withSubjectMemory(current, key, touched({ ...memory, refusal: null }, toWake.id)), result: { kind: "relay" as const, session: toWake } }
      return { next: withSubjectMemory(current, key, { ...memory, instruction: said, refusal: null }), result: { kind: "held" as const } }
    })
    if (result.kind !== "relay") return
    try { await io.workers.relay(result.session, said) }
    catch (error) {
      if (!(error instanceof SessionGone)) throw error
      await forgetWorker(key, error.sessionId, sessionGoneOf(error.sessionId))
      await update(key, (memory) => ({ ...memory, instruction: said, refusal: null }))
    }
  })

  const tell = async (key: K, laneName: L, words: string) => {
    const session = memoryOf(key).sessions[laneName]
    if (session === undefined) throw new Error(`${source.label(key)} has no ${laneName} worker to tell.`)
    await io.workers.send(session, words, ["brief"], `tell-${session.id}-${io.now()}`)
    const { reported: _, ...told } = session
    await update(key, (memory) => memory.sessions[laneName]?.id === session.id ? { ...memory, sessions: { ...memory.sessions, [laneName]: { ...told, lastActiveAt: io.now() } } } : memory)
  }

  const tellContinuation = (key: K, lane: L, assignmentId: string, words: string, release: (memory: Memory<D, L, C>) => Memory<D, L, C>, deliver: (session: Session, words: string, assignment: Assignment, io: Io) => Promise<void>): Promise<void> => exclusive(key, async () => {
    const standing = await commit((current) => {
      const memory = memoryIn(current, key)
      const held = memory.heldBindings[lane]
      const session = memory.sessions[lane]
      const assignment = currentAssignment(current.engine, assignmentId)
      if (held?.assignmentId !== assignmentId || session?.id !== held.sessionId || assignment === undefined) throw new Error("The held continuation is no longer current")
      const { reported: _, ...told } = session
      const nextMemory = release({ ...memory, sessions: { ...memory.sessions, [lane]: told } })
      return { next: withSubjectMemory(current, key, nextMemory), result: { session, assignment } }
    })
    await deliver(standing.session, words, standing.assignment, io)
  })

  const askingOf = (memory: Memory<D, L, C>): { lane: L; session: Session } | null => {
    const asking = currentSession(memory)
    const owned = sessionsOf(memory).find(([lane, session]) => isOwned(lane) && session.id === asking?.id)
    return owned === undefined ? null : { lane: owned[0], session: owned[1] }
  }

  const keepForNext = (memory: Memory<D, L, C>, said: Said): Memory<D, L, C> =>
    ({ ...memory, question: null, instruction: answerForNext(memory, said), refusal: null, actionError: ANSWER_KEPT })

  const answer = async (key: K, said: Said) => {
    const asking = askingOf(memoryOf(key))
    if (asking === null) { await update(key, (memory) => memory.question === null ? presses.answer(memory, said) : keepForNext(memory, said)); return }
    try { await io.workers.relay(asking.session, said) }
    catch (error) {
      if (!(error instanceof SessionGone)) throw error
      await forgetWorker(key, error.sessionId, sessionGoneOf(error.sessionId))
      await update(key, (memory) => keepForNext(memory, said))
      return
    }
    const { reported: _, ...told } = asking.session
    await update(key, (memory) => memory.sessions[asking.lane]?.id === asking.session.id ? { ...memory, question: null, sessions: { ...memory.sessions, [asking.lane]: { ...told, lastActiveAt: io.now() } } } : memory)
  }

  const actions = {
    press,
    say,
    tell,
    tellContinuation,
    answer,
    mute:    async (key: K, at: Stamp | "*") => { await update(key, (memory) => presses.mute(memory, at)) },
    unmute:  async (key: K) => { await update(key, presses.unmute) },
    discard: async (key: K) => { await update(key, presses.discard) },
    stop:    (key: K) => exclusive(key, async () => {
      const running = await commit((current) => {
        const memory = memoryIn(current, key)
        let engine = current.engine
        const abandoned = new Set<string>()
        for (const lane of ownedLanes) {
          const binding = memory.bindings[lane]
          if (isRunning(memory.sessions[lane]) && binding?.phase === "running") abandoned.add(binding.assignmentId)
          const reserved = memory.reserved[lane]
          if (reserved !== undefined) abandoned.add(reserved)
        }
        for (const id of abandoned) {
          const assignment = engine.assignments.find((entry) => entry.id === id && entry.status === "assigned")
          if (assignment !== undefined) engine = abandonAssignment(engine, assignment, "closed")
        }
        const stopped = presses.stopped(memory, ownedLanes, keeps)
        const reserved = Object.fromEntries(Object.entries(stopped.reserved).filter(([, id]) => typeof id === "string" && !abandoned.has(id))) as Memory<D, L, C>["reserved"]
        const nextMemory = { ...stopped, reserved }
        return { next: withSubjectMemory({ ...current, engine }, key, nextMemory), result: ownedSessions(memory).filter(isRunning) }
      })
      beforePress.delete(key)
      for (const session of running) issueHalt(key, session)
    }),
    adopt:   async (key: K, lane: L, session: Session) => { await update(key, (memory) => presses.adopt(memory, lane, session)) },
    forget:  (key: K, sessionId: string, why: string) => exclusive(key, async () => {
      await commit((current) => {
        const memory = memoryIn(current, key)
        const bound = sessionsOf(memory).filter(([, session]) => session.id === sessionId).flatMap(([lane]) => memory.bindings[lane] === undefined ? [] : [memory.bindings[lane]!.assignmentId])
        const engine = bound.reduce((standing, id) => {
          const assignment = standing.assignments.find((entry) => entry.id === id && entry.status === "assigned")
          return assignment === undefined ? standing : abandonAssignment(standing, assignment, "closed")
        }, current.engine)
        return { next: { ...current, engine }, result: undefined }
      })
      await forgetWorker(key, sessionId, why)
    }),
    reopen:  (key: K, route: string) => commit((current) => {
      const retired = retireHeldAt(memoryIn(current, key), current.engine, route)
      return { next: withSubjectMemory({ ...current, engine: reopen(retired.engine, route) }, key, retired.memory), result: undefined }
    }),
    refuse:  async (key: K, why: string) => { await update(key, (memory) => refused(memory, why)) },
    setSwitch,
  }

  return { io, read, load, seed, isSeeded: () => isSeededOnly, refresh, quicken, tick, restingUntil, nextReadAt, write, update, amend, amendAll, memoryOf, subjectOf, draftedOf, sessionOwnerOf, assignmentOfSession, lastAssignmentOf, reportOfSession, carry, perform, effect, settle, retract, settleEffect,
    step: (key: K, lane: L, work: () => Promise<void>, success: "clears" | "keeps") => guarded(key, "station", lane, work, success),
    fail: (key: K, lane: L, why: string) => noteTrouble(key, { kind: "station", lane, why, retryable: false }),
    strain: (key: K, lane: L, why: string) => noteTrouble(key, { kind: "station", lane, why, retryable: true }),
    clear: (key: K, lane: L) => clearTrouble(key, "station", lane),
    isOccupied: (key: K) => inFlight.has(key), holdLanes, reconcileReport, actions }
}
