// lane.ts — a lane is a name, a switch, a list of rules and one way to work; the rules Tend's own memory answers live here. Imports rules, memory.

import { asReadBy, hasGivenUp, isBusy, isHandledBy, isHandledFor, isMutedAt, isRunning, isStopping, sessionsOf, type LedgerRecord, type Mode, type Outcome, type Ref, type Remembered, type Session, type Stamp } from "./memory"
import { doesPass, rule, wait, type Rule } from "./rules"

/** Who pressed, as the invocation's caller says — never its input. */
export type CallerKind = "user" | "agent"
/** Words a caller said on its own press. */
export type Said = { text: string; by: CallerKind }
export const saidOf = (text: string | null, by: CallerKind): Said | null => (text === null ? null : { text, by })

export type Workers = {
  /** The remembered session when the daemon still has it — on the board, or back from the archive — else a new one started on the goal, wearing `refs` — the subject it is on — so a report from a session no memory holds can still be matched to it. `model`/`thinkingLevel` choose the new session's route; absent means the profile's own. */
  findOrCreate: (remembered: Session | null, input: { goal: string; branch: string; refs?: Ref[]; model?: string; thinkingLevel?: string }) => Promise<{ session: Session; isNew: boolean }>
  /** Words to a remembered session; one kept `offBoard` is restored from the archive first. Mail to a resting one carries `tags`. */
  send: (session: Session, body: string, tags: string[]) => Promise<void>
  /** Words a caller said on its press, in the caller's own voice: the person's read to the session as his own prompt, an agent's as its mail. One kept `offBoard` is restored from the archive first. */
  relay: (session: Session, said: Said) => Promise<void>
  /** Off the board, into the archive: what it said is kept, and nothing is sent to it again. */
  stop: (session: Session) => Promise<void>
  retire: (session: Session) => Promise<void>
  /** Ends the turn in flight and leaves the conversation where it is: what a store that keeps its conversations does where another would stop one. */
  abort?: (session: Session) => Promise<void>
  /** Folds the conversation's history into a summary, so a cold wake does not re-read all of it. */
  compact?: (session: Session) => Promise<void>
}

/** What every lane store needs of the world; a station's Io extends it with its source. */
export type LaneIo<R> = {
  settings: { me: string; capacity: number; statePath: string }
  now: () => number
  file: { read: (path: string) => Promise<string | null>; write: (path: string, text: string) => Promise<void> }
  roster: () => Promise<Session[]>
  workers: Workers
  reports: {
    take: (session: Session) => Promise<R | null>
    acknowledge?: (lane: string) => boolean
    peek?: (session: Session) => Promise<{ id: string; report: R } | null>
    ack?: (id: string) => Promise<void>
  }
  /** Where a landing or a hold is written down for the retrospective: one record appended per report that carries `land`. */
  ledger: { append: (record: LedgerRecord) => Promise<void> }
}

/** Which other lane's session a lane goes on with: the seam continuity is tried at. `fresh` — the only one shipped — never hands one over, and every lane starts its own. */
export type Handoff<S, L extends string> = (from: L, to: L, subject: S) => Session | null
export const fresh = <S, L extends string>(): Handoff<S, L> => () => null

export type Lane<S, D, Io, W extends string = string, L extends string = string, C extends string = string> = {
  name: L
  switch: W | null
  needsWorker: boolean
  rules: Rule<S>[]
  work: (subject: S, io: Io, handoff: Handoff<S, L>) => Promise<Outcome<D, L, C>>
  /** A lane whose sessions belong to another station remembers them and reads them off the roster, but never stops, reaps or retires one. Default true. */
  ownsSessions?: boolean
}

export const doesOwnSessions = <S, D, Io>(lane: Pick<Lane<S, D, Io>, "ownsSessions">) => lane.ownsSessions !== false

/** A subject the store stamped is as old as its read; one built by hand is as fresh as now. */
const readAtOf = <S extends Remembered<unknown>>(subject: S) => subject.readAt ?? Infinity

/** The rules Tend's memory answers, for a subject whose stamp is read by `stampOf`; `source` is its name as the row says it (`GitHub has not caught up`). The source's reasons come first in every lane; these follow, the switch last. */
export const memoryRules = <S extends Remembered<unknown, L>, L extends string = string>(stampOf: (subject: S) => Stamp, source = "the source") => ({
  /** A read older than Tend's last act on the subject answers nothing yet: a press stands pending behind the next read. First in every lane of a source Tend writes to. */
  isCaughtUp:        wait<S>("isCaughtUp",        `${source} has not caught up`, (s) => readAtOf(s) > s.memory.actedAt),
  isNotMuted:        rule<S>("isNotMuted",        "muted",                     (s) => !isMutedAt(s.memory, stampOf(s))),
  /** A turn told to end is no worker on it: a press stands pending behind the stop. */
  isNotStopping:     wait<S>("isNotStopping",     "stopping",                  (s) => !isStopping(s.memory)),
  isNotBusy:         rule<S>("isNotBusy",         "a worker is on it",         (s) => !isBusy(s.memory) || isStopping(s.memory)),
  hasSession:        rule<S>("hasSession",        "no worker",                 (s) => sessionsOf(s.memory).length > 0),
  hasNoOpenQuestion: rule<S>("hasNoOpenQuestion", "asks you",                  (s) => s.memory.question === null),
  hasNoDraft:        rule<S>("hasNoDraft",        "draft waits for Post",      (s) => s.memory.draft === null),
  /** Handled at this stamp; or, `durable`, handled at all — the lane's work stands until a press or a worker undoes it. */
  isNotHandled:      (lane: L, how: { durable?: boolean; reason?: string } = {}) =>
    rule<S>("isNotHandled", how.reason ?? "handled at this stamp", (s) => s.memory.pressed || !(how.durable === true ? isHandledFor(s.memory, lane) : isHandledBy(s.memory, stampOf(s), lane))),
  isNotGivenUp:      rule<S>("isNotGivenUp",      "gave up at this head",    (s) => s.memory.pressed || !hasGivenUp(s.memory, stampOf(s))),
  isAllowed:         rule<S>("isAllowed",         "switch off",                (s) => s.memory.pressed || s.memory.mode !== "off"),
})

/** The subject under the mode its lane runs it at this tick: the lane's switch. */
export const underMode = <S extends Remembered<D, L>, D, L extends string>(subject: S, mode: Mode): S => ({ ...subject, memory: { ...subject.memory, mode } })
/** The subject as one lane looks at it: under the lane's mode, pressed only if the press was its. */
export const asSeenBy = <S extends Remembered<D, L>, D, L extends string>(subject: S, lane: L, mode: Mode): S => ({ ...subject, memory: { ...asReadBy(subject.memory, lane), mode } })
export const pressed = <S extends Remembered<D, L>, D, L extends string>(subject: S): S => ({ ...subject, memory: { ...subject.memory, pressed: true } })

/** The session the lane goes on with: its own, else one another lane hands over (named as `from`), else none. */
export const sessionToWake = <S extends Remembered<D, L>, D, L extends string>(subject: S, lane: L, handoff: Handoff<S, L>): { session: Session | null; from?: L } => {
  const own = subject.memory.sessions[lane]
  if (own !== undefined) return { session: own }
  const handed = sessionsOf(subject.memory).filter(([from]) => from !== lane).map(([from]) => ({ from, session: handoff(from, lane, subject) })).find(({ session }) => session !== null)
  return handed ?? { session: null }
}

/** The draft, the lane names and the landing criteria a subject's memory is typed over, so a start infers them from the subject and the lane it is asked for is checked against them. */
export type DraftOf<S> = S extends Remembered<infer D, string> ? D : never
export type LaneOf<S> = S extends Remembered<unknown, infer L> ? L : never
export type CriterionOf<S> = S extends Remembered<unknown, string, infer C> ? C : never

/** What a start takes beside the subject, the lane and the Io: the brief the worker is told, the stamp the outcome is filed under, the branch it works on; a handoff from another lane's session (fresh by default), the refs its session wears and the route it launches with when the lane names one. `compactAfterIdleMs`: a conversation woken after resting this long is compacted first — nobody is there to choose, and its prompt cache is cold. */
export type Start<S, L extends string> = { brief: string; stamp: Stamp; branch: string; handoff?: Handoff<S, L>; refs?: Ref[]; launch?: { model?: string; thinkingLevel?: string }; compactAfterIdleMs?: number }

/** A compaction the program refuses leaves the conversation as it was; the wake goes on. */
const compactIfCold = async <R>(io: LaneIo<R>, session: Session, afterIdleMs: number | undefined) => {
  const isCold = afterIdleMs !== undefined && io.now() - session.lastActiveAt >= afterIdleMs
  if (!isCold || io.workers.compact === undefined) return
  try { await io.workers.compact(session) } catch { return }
}

export const startWorker = async <S extends Remembered<D, L, C>, D = DraftOf<S>, L extends string = LaneOf<S>, C extends string = CriterionOf<S>, R = unknown>(subject: S, lane: NoInfer<L>, io: LaneIo<R>, { brief, stamp, branch, handoff = fresh(), refs = [], launch = {}, compactAfterIdleMs }: Start<S, NoInfer<L>>): Promise<Outcome<D, L, C>> => {
  const wake = sessionToWake(subject, lane, handoff)
  const { session, isNew } = await io.workers.findOrCreate(wake.session, { goal: brief, branch, refs, ...launch })
  if (!isNew) {
    await compactIfCold(io, session, compactAfterIdleMs)
    await io.workers.send(session, brief, ["brief"])
  }
  const now = io.now()
  return { kind: "started", session: { ...session, running: true, reported: false, startedAt: now, lastActiveAt: now }, stamp, ...(wake.from === undefined ? {} : { from: wake.from }) }
}

export const candidates = <S extends Remembered<unknown>, D, Io>(lane: Lane<S, D, Io>, subjects: S[], me: string, order: (subjects: S[]) => S[] = (same) => same) =>
  order(subjects.filter((subject) => doesPass(lane.rules, subject, me)))
/** The subjects a running worker of one of `lanes` is on — the ones this store's capacity pays for. */
export const activeWorkers = <S extends Remembered<unknown, L>, L extends string>(subjects: S[], lanes: readonly L[]) =>
  subjects.filter((subject) => sessionsOf(subject.memory).some(([lane, session]) => lanes.includes(lane) && isRunning(session))).length
export const withinCapacity = <S>(subjects: S[], capacity: number, active: number) => subjects.slice(0, Math.max(0, capacity - active))
