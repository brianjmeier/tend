
import { activeWorkers, asSeenBy, candidates, doesOwnSessions, fresh, sessionToWake, withinCapacity, type Handoff, type Lane, type LaneIo, type Said } from "./lane"
import { STALLED_WITHOUT_A_WORD, asReported, currentSession, decodeState, emptyMemory, encodeState, hasGivenUp, heard, isBusy, isRunning, isStopping, isStalled, landingOf, presses, refused, remember, sessionsOf, unstarted, type Key, type LedgerSubject, type LegacyStamps, type Memory, type Mode, type Outcome, type Remembered, type Session, type Stamp, type Switches } from "./memory"
import { quitsSince, withRoster } from "./roster"
import { reasonsOf, stops } from "./rules"

const CADENCE_MS = [60_000, 120_000, 240_000] as const
type Step = 0 | 1 | 2

export class Resting extends Error { constructor(readonly until: number) { super("The source asked us to rest") } }

export type Source<F, S extends Remembered<D, L, C>, D, L extends string, K extends Key, C extends string = string> = {
  read: () => Promise<F[]>
  build: (facts: F[], memories: Map<K, Memory<D, L, C>>) => S[]
  keyOf: (subject: S) => K
  stampOf: (subject: S) => Stamp
  ghost: (key: K, before: S | undefined, memory: Memory<D, L, C>) => S
  fingerprint: (subjects: S[]) => string
  label: (key: K) => string
  order?: (subjects: S[]) => S[]
  isListed?: (subject: S) => boolean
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

export type StoreSpec<F, S extends Remembered<D, L, C>, D, L extends string, W extends string, K extends Key, R, Io extends LaneIo<R>, C extends string = string> = {
  io: Io | ((acting: Acting<K>) => Io)
  source: Source<F, S, D, L, K, C>
  pace?: Partial<Pace>
  lanes: Lane<S, D, Io, W, L, C>[]
  switches: readonly W[]
  state: { name: string; version: number; keyOf: (key: string) => K; legacyLanes?: readonly L[]; legacyStamps?: LegacyStamps<L>; draftOf?: (draft: unknown) => D }
  ledger: { station: string; subjectOf: (subject: S) => LedgerSubject }
  settle: (subject: S, report: R, filed: Filed<L>, io: Io) => Promise<Outcome<D, L, C>>
  handoff?: Handoff<S, L>
  onGiveUp?: (subject: S, lane: L, outcome: Outcome<D, L, C>, io: Io) => Promise<void>
  afterSettle?: (key: K, lane: L, outcome: Outcome<D, L, C>) => Promise<void>
  keepsConversations?: boolean
}

export type StoreState<S, D, L extends string, W extends string, K extends Key, C extends string = string> = {
  subjects: S[]
  memories: Map<K, Memory<D, L, C>>
  switches: Switches<W>
  refreshedAt: number; step: Step; restingUntil: number; fingerprint: string
}

export const makeLaneStore = <F, S extends Remembered<D, L, C>, D, L extends string, W extends string, K extends Key, R, Io extends LaneIo<R>, C extends string = string>(spec: StoreSpec<F, S, D, L, W, K, R, Io, C>, initial: Partial<StoreState<S, D, L, W, K, C>> = {}) => {
  const { source, lanes } = spec
  const pace: Pace = { ...ON_CADENCE, ...spec.pace }
  const handoff = spec.handoff ?? fresh<S, L>()
  const keeps = spec.keepsConversations === true
  const offSwitches = Object.fromEntries(spec.switches.map((name) => [name, "off"])) as Switches<W>
  let state: StoreState<S, D, L, W, K, C> = { subjects: [], memories: new Map(), switches: offSwitches, refreshedAt: 0, step: 0, restingUntil: 0, fingerprint: "", ...initial }

  const ownedLanes: L[] = lanes.filter(doesOwnSessions).map((lane) => lane.name)
  const isOwned = (lane: L) => ownedLanes.includes(lane)
  const ownedSessions = (memory: Memory<D, L, C>): Session[] => sessionsOf(memory).filter(([lane]) => isOwned(lane)).map(([, session]) => session)

  const beforePress = new Map<K, Memory<D, L, C>>()
  const read = () => state
  const listed = (): S[] => state.subjects.filter(source.isListed ?? (() => true))
  const memoryOf = (key: K): Memory<D, L, C> => state.memories.get(key) ?? emptyMemory<D, L, C>()
  const subjectOf = (key: K) => state.subjects.find((subject) => source.keyOf(subject) === key)
  const withMemory = (subject: S, memory: Memory<D, L, C>): S => ({ ...subject, memory })

  const persist = () => io.file.write(io.settings.statePath, encodeState(spec.state.version, state.memories, state.switches))

  const write = async (key: K, memory: Memory<D, L, C>) => {
    const memories = new Map(state.memories).set(key, memory)
    state = { ...state, memories, subjects: state.subjects.map((subject) => (source.keyOf(subject) === key ? withMemory(subject, memory) : subject)) }
    await persist()
  }

  let clock = 0
  const stamp = () => (clock = Math.max(io.now(), clock + 1))

  const withAct = (memory: Memory<D, L, C>): Memory<D, L, C> => {
    if (pace.afterAct === "read") quicken()
    return { ...memory, actedAt: stamp() }
  }
  const acting: Acting<K> = (change) => async (key, ...args) => {
    const result = await change(key, ...args)
    await write(key, withAct(memoryOf(key)))
    return result
  }
  const io: Io = typeof spec.io === "function" ? spec.io(acting) : spec.io
  const didAct = (outcome: Outcome<D, L, C>) => outcome.kind === "handled" && outcome.acted === true
  const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error))
  const recordLanding = async (key: K, outcome: Outcome<D, L, C>, lane: L) => {
    const landing = landingOf(outcome)
    const subject = subjectOf(key)
    if (landing === null || subject === undefined) return
    try { await io.ledger.append({ at: io.now(), station: spec.ledger.station, lane, subject: spec.ledger.subjectOf(subject), stamp: landing.stamp, land: landing.land, why: landing.why, session: landing.session.id }) }
    catch (error) { await write(key, { ...memoryOf(key), actionError: `Could not write ${source.label(key)}'s ${landing.land ? "landing" : "hold"} to the ledger: ${messageOf(error)}.` }) }
  }
  const remembered = async (key: K, outcome: Outcome<D, L, C>, lane: L, andThen: (memory: Memory<D, L, C>) => Memory<D, L, C> = (memory) => memory) => {
    const wasGivenUp = outcome.kind === "failed" && hasGivenUp(memoryOf(key), outcome.stamp)
    const memory = andThen(remember(memoryOf(key), outcome, lane))
    await write(key, didAct(outcome) ? withAct(memory) : memory)
    await recordLanding(key, outcome, lane)
    if (outcome.kind === "failed" && !wasGivenUp && hasGivenUp(memoryOf(key), outcome.stamp) && spec.onGiveUp !== undefined) {
      const subject = subjectOf(key)
      if (subject !== undefined) await spec.onGiveUp(subject, lane, outcome, io)
    }
  }

  const amend = (key: K, change: (subject: S) => S) => {
    state = { ...state, subjects: state.subjects.map((subject) => (source.keyOf(subject) === key ? change(subject) : subject)) }
  }

  const setSwitch = async (lane: W, mode: Mode) => {
    state = { ...state, switches: { ...state.switches, [lane]: mode } }
    await persist()
  }

  const load = async () => {
    const text = await io.file.read(io.settings.statePath)
    if (text === null) return
    const loaded = decodeState<D, W, K, L, C>(text, { ...spec.state, switches: spec.switches })
    state = { ...state, memories: loaded.memories, switches: loaded.switches }
  }

  let stoppedNow = new Map<K, Map<L, Session>>()
  const noteStopped = (key: K, lane: L, session: Session) => { stoppedNow.set(key, new Map(stoppedNow.get(key) ?? []).set(lane, session)) }

  const ghostsWithASession = (open: S[], memories: Map<K, Memory<D, L, C>>): S[] => {
    const listed = new Set(open.map((subject) => source.keyOf(subject)))
    return [...memories]
      .filter(([key, memory]) => sessionsOf(memory).length > 0 && !listed.has(key))
      .map(([key, memory]) => source.ghost(key, subjectOf(key), memory))
  }

  const rosterMemories = async (): Promise<Map<K, Memory<D, L, C>>> => {
    const roster = await io.roster()
    const observedAt = io.now()
    const memories = new Map([...state.memories].map(([key, memory]) => [key, withRoster(memory, roster, keeps, observedAt)]))
    for (const [key, memory] of memories) quitsSince(state.memories.get(key), memory, isOwned).forEach(([lane, session]) => noteStopped(key, lane, session))
    return memories
  }

  const timingChanged = (memories: Map<K, Memory<D, L, C>>) => [...memories].some(([key, memory]) =>
    sessionsOf(memory).some(([lane, session]) => {
      const before = state.memories.get(key)?.sessions[lane]
      return before?.running !== session.running || before.startedAt !== session.startedAt || before.inputRevision !== session.inputRevision
    }))

  const syncRoster = async () => {
    const memories = await rosterMemories()
    const changed = timingChanged(memories)
    state = { ...state, memories, subjects: state.subjects.map((subject) => withMemory(subject, memories.get(source.keyOf(subject)) ?? subject.memory)) }
    if (changed) await persist()
  }

  const stampsOf = (subjects: readonly S[]): Map<K, Stamp> => new Map(subjects.map((subject) => [source.keyOf(subject), source.stampOf(subject)]))

  const forgottenAtNewStamps = (memories: Map<K, Memory<D, L, C>>, open: S[]): Map<K, Memory<D, L, C>> => {
    const now = stampsOf(open)
    const before = stampsOf(state.subjects)
    const hasMovedOn = (key: K, memory: Memory<D, L, C>) => memory.actionError !== null && now.has(key) && before.has(key) && now.get(key) !== before.get(key)
    return new Map([...memories].map(([key, memory]) => [key, hasMovedOn(key, memory) ? { ...memory, actionError: null } : memory]))
  }

  const refresh = async () => {
    const readAt = stamp()
    const facts = await source.read()
    const synced = await rosterMemories()
    const newTiming = timingChanged(synced)
    const built = source.build(facts, synced)
    const memories = forgottenAtNewStamps(synced, built)
    const hasForgotten = [...memories].some(([key, memory]) => memory !== synced.get(key))
    const open = hasForgotten ? source.build(facts, memories) : built
    const subjects = [...open, ...ghostsWithASession(open, memories)].map((subject): S => ({ ...subject, readAt }))
    const fingerprint = source.fingerprint(subjects)
    const unchanged = fingerprint === state.fingerprint
    const step = unchanged ? (Math.min(state.step + 1, 2) as Step) : 0
    state = { ...state, subjects, memories, refreshedAt: io.now(), step, fingerprint }
    if (hasForgotten || newTiming) await persist()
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

  const settleReport = async (key: K, lane: L, session: Session, report: R) => {
    stoppedNow.get(key)?.delete(lane)
    const standing = subjectOf(key)
    if (standing === undefined) return
    const outcome = await spec.settle(standing, report, { lane, session }, io)
    await remembered(key, asReported(outcome), lane, heard)
    await spec.afterSettle?.(key, lane, outcome)
  }
  const settleReports = async () => {
    for (const subject of state.subjects) {
      for (const [lane, session] of sessionsOf(subject.memory)) {
        if (io.reports.acknowledge?.(lane) === true && io.reports.peek !== undefined && io.reports.ack !== undefined) {
          const pending = await io.reports.peek(session)
          if (pending !== null) {
            await settleReport(source.keyOf(subject), lane, session, pending.report)
            await io.reports.ack(pending.id)
          }
        } else {
          const report = await io.reports.take(session)
          if (report !== null) await settleReport(source.keyOf(subject), lane, session, report)
        }
      }
    }
  }

  const settleQuit = async (key: K, lane: L, quit: Session) => {
    const subject = subjectOf(key)
    if (subject === undefined) return
    await remembered(key, { kind: "failed", session: { ...quit, running: false }, stamp: source.stampOf(subject), error: quit.error ?? null }, lane)
  }
  const settleQuits = async () => {
    const quit = stoppedNow
    stoppedNow = new Map()
    for (const [key, lanes] of quit) for (const [lane, session] of lanes) await settleQuit(key, lane, session)
  }

  const halt = async (session: Session) => {
    if (!keeps || io.workers.abort === undefined) return io.workers.stop(session)
    try { await io.workers.abort(session) }
    catch { await io.workers.stop(session) }
  }

  const issueHalt = (key: K, session: Session) => {
    void halt(session).catch((error: unknown) => write(key, { ...memoryOf(key), actionError: `Could not stop ${source.label(key)}'s worker: ${messageOf(error)}.` }))
  }

  const reap = async (subject: S, lane: L, session: Session) => {
    const key = source.keyOf(subject)
    const stamp = source.stampOf(subject)
    if (keeps && hasGivenUp(subject.memory, stamp)) {
      await io.workers.stop(session)
      const memory = memoryOf(key)
      await write(key, { ...memory, sessions: { ...memory.sessions, [lane]: { ...session, running: false } } })
      return
    }
    await halt(session)
    await remembered(key, { kind: "failed", session: keeps ? { ...session, running: false } : null, stamp, error: session.error ?? null, ...(session.error === undefined ? { why: STALLED_WITHOUT_A_WORD } : {}) }, lane)
  }
  const reapStalled = async () => {
    for (const subject of state.subjects) {
      const stalled = sessionsOf(subject.memory).filter(([lane, session]) => isOwned(lane) && isStalled(session, io.now()))
      for (const [lane, session] of stalled) await reap(subject, lane, session)
    }
  }

  const refuseStart = async (lane: Lane<S, D, Io, W, L, C>, key: K, why: string, advice: string) => {
    const previous = beforePress.get(key) ?? { ...memoryOf(key), pressed: false }
    await write(key, unstarted(previous, `Could not start ${lane.name} for ${source.label(key)}: ${why}. ${advice}`))
    beforePress.delete(key)
  }

  const modeFor = (lane: Lane<S, D, Io, W, L, C>): Mode => (lane.switch === null ? "off" : state.switches[lane.switch])

  const failStoppedPresses = async (lane: Lane<S, D, Io, W, L, C>, subjects: S[]) => {
    for (const subject of subjects.filter((subject) => subject.memory.pending === lane.name)) {
      const reasons = stops(lane.rules, subject, io.settings.me)
      if (reasons.length) await refuseStart(lane, source.keyOf(subject), reasonsOf(reasons), "Refresh and try again.")
    }
  }

  const tickLane = async (lane: Lane<S, D, Io, W, L, C>) => {
    const subjects = state.subjects.map((subject) => asSeenBy(subject, lane.name, modeFor(lane)))
    await failStoppedPresses(lane, subjects)
    const picked = candidates(lane, subjects, io.settings.me, source.order)
    const batch = lane.needsWorker ? withinCapacity(picked, io.settings.capacity, activeWorkers(subjects, ownedLanes)) : picked
    await Promise.all(batch.map(async (subject) => {
      const key = source.keyOf(subject)
      try {
        const outcome = await lane.work(subject, io, handoff)
        await remembered(key, outcome, lane.name)
        beforePress.delete(key)
      } catch (error) {
        await refuseStart(lane, key, messageOf(error), "Try again.")
      }
    }))
  }

  const pass = async () => {
    if (isRefreshDue()) await refreshUnlessResting()
    else await syncRoster()
    await settleReports()
    await settleQuits()
    await reapStalled()
    if (isRefreshDue()) await refreshUnlessResting()
    for (const lane of lanes) await tickLane(lane)
  }

  let ticking: Promise<void> | null = null
  const tick = () => {
    if (ticking !== null) return ticking
    ticking = pass().finally(() => { ticking = null })
    return ticking
  }

  const laneNamed = (name: L) => {
    const lane = lanes.find((candidate) => candidate.name === name)
    if (lane === undefined) throw new Error(`There is no ${name} lane.`)
    return lane
  }

  const press = async (key: K, laneName: L, said: Said | null = null, how: { undoes?: boolean } = {}) => {
    const memory = memoryOf(key)
    const lane = laneNamed(laneName)
    const subject = subjectOf(key)
    const undoes = how.undoes === true ? laneName : null
    const toWake = subject === undefined || !doesOwnSessions(lane) ? null : sessionToWake(subject, laneName, handoff).session
    if (said !== null && toWake !== null) {
      await write(key, { ...(undoes === null ? memory : presses.undo(memory, undoes)), refusal: null })
      return io.workers.relay(toWake, said)
    }
    if ((isBusy(memory) && !isStopping(memory)) || memory.pending) return
    const words = said === null ? null : said.text
    const next = presses.press(memory, laneName, words, undoes)
    if (!subject) throw new Error(`${source.label(key)} is no longer on the board. Refresh and try again.`)
    const reasons = stops(lane.rules, withMemory(subject, next), io.settings.me)
    if (reasons.length && words !== null) { await write(key, next); quicken(); return }
    if (reasons.length) throw new Error(`Cannot ${lane.name} ${source.label(key)}: ${reasonsOf(reasons)}. Refresh and try again.`)
    beforePress.set(key, memory)
    await write(key, { ...next, pending: lane.name, actionError: null, refusal: null })
    quicken()
  }

  const tell = async (key: K, laneName: L, words: string) => {
    const session = memoryOf(key).sessions[laneName]
    if (session === undefined) throw new Error(`${source.label(key)} has no ${laneName} worker to tell. Refresh and try again.`)
    await io.workers.send(session, words, ["brief"])
    const { reported: _, ...told } = session
    const memory = memoryOf(key)
    await write(key, { ...memory, sessions: { ...memory.sessions, [laneName]: told } })
  }

  const askingOf = (memory: Memory<D, L, C>): { lane: L; session: Session } | null => {
    const asking = currentSession(memory)
    const owned = sessionsOf(memory).find(([lane, session]) => isOwned(lane) && session.id === asking?.id)
    return owned === undefined ? null : { lane: owned[0], session: owned[1] }
  }

  const answer = async (key: K, said: Said) => {
    const asking = askingOf(memoryOf(key))
    if (asking === null) return write(key, presses.answer(memoryOf(key), said.text))
    await io.workers.relay(asking.session, said)
    const { reported: _, ...told } = asking.session
    const memory = memoryOf(key)
    await write(key, { ...memory, question: null, sessions: { ...memory.sessions, [asking.lane]: told } })
  }

  const actions = {
    press,
    tell,
    answer,
    mute:    (key: K, at: Stamp | "*") => write(key, presses.mute(memoryOf(key), at)),
    unmute:  (key: K) => write(key, presses.unmute(memoryOf(key))),
    discard: (key: K) => write(key, presses.discard(memoryOf(key))),
    stop:    async (key: K) => {
      const running = ownedSessions(memoryOf(key)).filter(isRunning)
      beforePress.delete(key)
      await write(key, presses.stopped(memoryOf(key), ownedLanes, keeps))
      for (const session of running) issueHalt(key, session)
    },
    adopt:   (key: K, lane: L, session: Session) => write(key, presses.adopt(memoryOf(key), lane, session)),
    refuse:  (key: K, why: string) => write(key, refused(memoryOf(key), why)),
    setSwitch,
  }

  return { io, read, listed, load, refresh, quicken, tick, isRefreshDue, restingUntil, write, amend, memoryOf, subjectOf, ownedSessions, actions }
}
