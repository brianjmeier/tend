// store.ts — the one mutable cell: a read of the source, the memories, the switches — and the tick that works them. Imports rules, memory, lane.

import { activeWorkers, candidates, underMode, withinCapacity, type Lane, type LaneIo } from "./lane"
import { decodeState, emptyMemory, encodeState, isRunning, isStalled, presses, refused, remember, type Key, type Memory, type Mode, type Outcome, type Remembered, type Session, type Stamp, type Switches } from "./memory"
import { reasonsOf, refusals } from "./rules"

export const CADENCE_MS = [60_000, 120_000, 240_000] as const
type Step = 0 | 1 | 2

/** A read the source refused for a while: rest until then, and read the roster meanwhile. */
export class Resting extends Error { constructor(readonly until: number) { super("The source asked us to rest") } }

/** The source as the store reads it: facts in, subjects out, and what makes a subject the same one across reads. */
export type Source<F, S extends Remembered<D, L>, D, L extends string, K extends Key> = {
  read: () => Promise<F[]>
  build: (facts: F[], memories: Map<K, Memory<D, L>>) => S[]
  keyOf: (subject: S) => K
  stampOf: (subject: S) => Stamp
  /** A subject the read no longer lists while a session is still on it stays until the session is retired. */
  ghost: (key: K, before: S | undefined, memory: Memory<D, L>) => S
  fingerprint: (subjects: S[]) => string
  /** The subject as a sentence names it: `#3075`, `THE-4335`. */
  label: (key: K) => string
  /** Lanes pick in this order; the source's own order by default. */
  order?: (subjects: S[]) => S[]
  /** The subject as it stands on the board: the read's, or a session's ghost. Merged PRs, closed tickets. */
  isListed?: (subject: S) => boolean
}

/** Pacing beyond the cadence — a source that prices its reads sets these; the rest read on the cadence alone. */
export type Pace = {
  floorMs: (now: number) => number
  restingUntil: (now: number) => number | null
  restAfter: (resting: Resting, now: number) => number
}
const ON_CADENCE: Pace = { floorMs: () => 0, restingUntil: () => null, restAfter: (resting) => resting.until }

export type StoreSpec<F, S extends Remembered<D, L>, D, L extends string, W extends string, K extends Key, R, Io extends LaneIo<R>> = {
  io: Io
  source: Source<F, S, D, L, K>
  pace?: Pace
  lanes: Lane<S, D, Io, W, L>[]
  switches: readonly W[]
  state: { name: string; version: number; keyOf: (key: string) => K }
  /** What a worker's report leads to, read under the switches as they stand. */
  settle: (subject: S, report: R, switches: Switches<W>, io: Io) => Promise<Outcome<D, L>>
}

export type StoreState<S, D, L extends string, W extends string, K extends Key> = {
  subjects: S[]
  memories: Map<K, Memory<D, L>>
  switches: Switches<W>
  refreshedAt: number; step: Step; restingUntil: number; fingerprint: string
}

export const makeLaneStore = <F, S extends Remembered<D, L>, D, L extends string, W extends string, K extends Key, R, Io extends LaneIo<R>>(spec: StoreSpec<F, S, D, L, W, K, R, Io>, initial: Partial<StoreState<S, D, L, W, K>> = {}) => {
  const { io, source, lanes } = spec
  const pace = spec.pace ?? ON_CADENCE
  const offSwitches = Object.fromEntries(spec.switches.map((name) => [name, "off"])) as Switches<W>
  let state: StoreState<S, D, L, W, K> = { subjects: [], memories: new Map(), switches: offSwitches, refreshedAt: 0, step: 0, restingUntil: 0, fingerprint: "", ...initial }

  const beforePress = new Map<K, Memory<D, L>>()
  const read = () => state
  const listed = (): S[] => state.subjects.filter(source.isListed ?? (() => true))
  const memoryOf = (key: K): Memory<D, L> => state.memories.get(key) ?? emptyMemory<D, L>()
  const subjectOf = (key: K) => state.subjects.find((subject) => source.keyOf(subject) === key)
  const withMemory = (subject: S, memory: Memory<D, L>): S => ({ ...subject, memory })

  const persist = () => io.file.write(io.settings.statePath, encodeState(spec.state.version, state.memories, state.switches))

  const write = async (key: K, memory: Memory<D, L>) => {
    const memories = new Map(state.memories).set(key, memory)
    state = { ...state, memories, subjects: state.subjects.map((subject) => (source.keyOf(subject) === key ? withMemory(subject, memory) : subject)) }
    await persist()
  }

  /** The source's facts about one subject, changed by a press the source will confirm on the next read. */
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
    const loaded = decodeState<D, W, K>(text, { ...spec.state, switches: spec.switches })
    state = { ...state, memories: loaded.memories as Map<K, Memory<D, L>>, switches: loaded.switches }
  }

  // A session the roster no longer lists is gone for good: the next start delegates afresh.
  const withRoster = (memory: Memory<D, L>, roster: Map<string, Session>): Memory<D, L> => {
    if (memory.session === null) return memory
    const live = roster.get(memory.session.id)
    if (live === undefined) return { ...memory, session: null }
    return { ...memory, session: { ...memory.session, running: live.running, lastActiveAt: Math.max(live.lastActiveAt, memory.session.lastActiveAt) } }
  }

  // The sessions the roster showed stopped since the last read; the ones that filed no report quit on their own.
  let stoppedNow = new Set<K>()
  const hasStopped = (before: Memory<D, L> | undefined, synced: Memory<D, L>) =>
    before !== undefined && synced.session !== null && isRunning(before.session) && !synced.session.running

  const ghostsWithASession = (open: S[], memories: Map<K, Memory<D, L>>): S[] =>
    [...memories]
      .filter(([key, memory]) => memory.session !== null && !open.some((subject) => source.keyOf(subject) === key))
      .map(([key, memory]) => source.ghost(key, subjectOf(key), memory))

  // The roster is the daemon's, not the source's: it is read on every tick, so a worker that quit or was archived is seen even while the source is resting.
  const rosterMemories = async (): Promise<Map<K, Memory<D, L>>> => {
    const roster = new Map((await io.roster()).map((session) => [session.id, session]))
    const memories = new Map([...state.memories].map(([key, memory]) => [key, withRoster(memory, roster)]))
    for (const [key, memory] of memories) if (hasStopped(state.memories.get(key), memory)) stoppedNow.add(key)
    return memories
  }

  const syncRoster = async () => {
    const memories = await rosterMemories()
    state = { ...state, memories, subjects: state.subjects.map((subject) => withMemory(subject, memories.get(source.keyOf(subject)) ?? subject.memory)) }
  }

  // A refusal was about the stamp it was written at; a new stamp is asked afresh.
  const forgottenAtNewStamps = (memories: Map<K, Memory<D, L>>, open: S[]): Map<K, Memory<D, L>> =>
    new Map([...memories].map(([key, memory]) => {
      const stamp = open.find((subject) => source.keyOf(subject) === key)
      const before = subjectOf(key)
      const hasMovedOn = memory.actionError !== null && stamp !== undefined && before !== undefined && source.stampOf(before) !== source.stampOf(stamp)
      return [key, hasMovedOn ? { ...memory, actionError: null } : memory]
    }))

  const refresh = async () => {
    const facts = await source.read()
    const synced = await rosterMemories()
    const memories = forgottenAtNewStamps(synced, source.build(facts, synced))
    const open = source.build(facts, memories)
    const subjects = [...open, ...ghostsWithASession(open, memories)]
    const fingerprint = source.fingerprint(subjects)
    const unchanged = fingerprint === state.fingerprint
    const step = unchanged ? (Math.min(state.step + 1, 2) as Step) : 0
    state = { ...state, subjects, memories, refreshedAt: io.now(), step, fingerprint }
    if ([...memories].some(([key, memory]) => memory !== synced.get(key))) await persist()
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

  // When the next read can happen, if not on the cadence: the source's rest after a refusal, or the pace's own.
  const restingUntil = (): number | null => {
    if (state.restingUntil > io.now()) return state.restingUntil
    return pace.restingUntil(io.now())
  }

  const settleReports = async () => {
    const withSession = state.subjects.filter((subject) => subject.memory.session !== null)
    for (const subject of withSession) {
      const report = await io.reports.take(subject.memory.session!)
      if (report === null) continue
      stoppedNow.delete(source.keyOf(subject))
      await write(source.keyOf(subject), remember(subject.memory, await spec.settle(subject, report, state.switches, io)))
    }
  }

  // A session that stopped and filed nothing quit on its own: a failure at the stamp it was on.
  const settleQuits = async () => {
    const quit = state.subjects.filter((subject) => stoppedNow.has(source.keyOf(subject)) && subject.memory.session !== null && !subject.memory.session.running)
    stoppedNow = new Set()
    for (const subject of quit) await write(source.keyOf(subject), remember(subject.memory, { kind: "failed", session: subject.memory.session!, stamp: source.stampOf(subject) }))
  }

  // A stopped session has left the board: the failure is at this stamp, and the one retry there starts afresh.
  const reapStalled = async () => {
    const stalled = state.subjects.filter((subject) => subject.memory.session !== null && isStalled(subject.memory.session, io.now()))
    for (const subject of stalled) {
      await io.workers.stop(subject.memory.session!)
      await write(source.keyOf(subject), remember(subject.memory, { kind: "failed", session: null, stamp: source.stampOf(subject) }))
    }
  }

  const couldNotStart = (lane: Lane<S, D, Io, W, L>, key: K, why: string) => `Could not start ${lane.name} for ${source.label(key)}: ${why}`

  const tickLane = async (lane: Lane<S, D, Io, W, L>) => {
    const mode = lane.switch === null ? "off" : state.switches[lane.switch]
    const subjects = state.subjects.map((subject) => underMode(subject, mode))
    for (const subject of subjects.filter((subject) => subject.memory.pending === lane.name)) {
      const reasons = refusals(lane.rules, subject, io.settings.me)
      const key = source.keyOf(subject)
      if (reasons.length) {
        const previous = beforePress.get(key) ?? { ...subject.memory, pressed: false }
        await write(key, { ...previous, pending: null, actionError: `${couldNotStart(lane, key, reasonsOf(reasons))}. Refresh and try again.` })
        beforePress.delete(key)
      }
    }
    const picked = candidates(lane, subjects, io.settings.me, source.order)
    const batch = lane.needsWorker ? withinCapacity(picked, io.settings.capacity, activeWorkers(subjects)) : picked
    await Promise.all(batch.map(async (subject) => {
      const key = source.keyOf(subject)
      try {
        await write(key, remember(subject.memory, await lane.work(subject, io)))
        beforePress.delete(key)
      } catch (error) {
        // One subject's refusal is that subject's to show; the lane goes on to the others, and the board stays up.
        const previous = beforePress.get(key) ?? { ...subject.memory, pressed: false }
        await write(key, refused(previous, source.stampOf(subject), `${couldNotStart(lane, key, error instanceof Error ? error.message : String(error))}. Try again.`))
        beforePress.delete(key)
      }
    }))
  }

  // The roster is read before the reports are: a report filed while the source answered is a report, not a quit.
  const tick = async () => {
    if (isRefreshDue()) await refreshUnlessResting()
    else await syncRoster()
    await settleReports()
    await settleQuits()
    await reapStalled()
    for (const lane of lanes) await tickLane(lane)
  }

  const laneNamed = (name: L) => {
    const lane = lanes.find((candidate) => candidate.name === name)
    if (lane === undefined) throw new Error(`There is no ${name} lane.`)
    return lane
  }

  // Words for a subject with a worker on it reach that worker now, resting or not; otherwise they ride the next brief.
  const press = async (key: K, laneName: L, words: string | null = null) => {
    const memory = memoryOf(key)
    if (words !== null && memory.session !== null) return io.workers.send(memory.session, words)
    if (isRunning(memory.session) || memory.pending) return
    const next = presses.press(memory, words)
    const lane = laneNamed(laneName)
    const subject = subjectOf(key)
    if (!subject) throw new Error(`${source.label(key)} is no longer on the board. Refresh and try again.`)
    const reasons = refusals(lane.rules, withMemory(subject, next), io.settings.me)
    if (reasons.length && words !== null) { await write(key, next); quicken(); return }
    if (reasons.length) throw new Error(`Cannot ${lane.name} ${source.label(key)}: ${reasonsOf(reasons)}. Refresh and try again.`)
    beforePress.set(key, memory)
    await write(key, { ...next, pending: lane.name, actionError: null })
    quicken()
  }

  const actions = {
    press,
    answer:  (key: K, text: string) => write(key, presses.answer(memoryOf(key), text)),
    mute:    (key: K, at: Stamp | "*") => write(key, presses.mute(memoryOf(key), at)),
    unmute:  (key: K) => write(key, presses.unmute(memoryOf(key))),
    discard: (key: K) => write(key, presses.discard(memoryOf(key))),
    stop:    async (key: K) => {
      const session = memoryOf(key).session
      if (isRunning(session)) await io.workers.stop(session!)
      await write(key, presses.stopped(memoryOf(key)))
    },
    // A Worker that took the subject up on its own hands its session over: it is watched from that session on.
    adopt:   (key: K, session: Session) => write(key, presses.adopt(memoryOf(key), session)),
    setSwitch,
  }

  return { read, listed, load, refresh, quicken, tick, isRefreshDue, restingUntil, write, amend, memoryOf, subjectOf, actions }
}
