// lane.ts — a lane is a name, a switch, a list of rules and one way to work; the rules Tend's own memory answers live here. Imports rules, memory.

import { hasGivenUp, isHandledBy, isMutedAt, isRunning, type Mode, type Outcome, type Remembered, type Session, type Stamp } from "./memory"
import { doesPass, rule, type Rule } from "./rules"

export type Workers = {
  /** The remembered session when the daemon still has it — on the board, or back from the archive — else a new one started on the goal. */
  findOrCreate: (remembered: Session | null, input: { goal: string; branch: string }) => Promise<{ session: Session; isNew: boolean }>
  send: (session: Session, body: string) => Promise<void>
  /** Off the board, into the archive: what it said is kept, and nothing is sent to it again. */
  stop: (session: Session) => Promise<void>
  retire: (session: Session) => Promise<void>
}

/** What every lane store needs of the world; a context's Io extends it with its source. */
export type LaneIo<R> = {
  settings: { me: string; capacity: number; statePath: string }
  now: () => number
  file: { read: (path: string) => Promise<string | null>; write: (path: string, text: string) => Promise<void> }
  roster: () => Promise<Session[]>
  workers: Workers
  reports: { take: (session: Session) => Promise<R | null> }
}

export type Lane<S, D, Io, W extends string = string, L extends string = string> = {
  name: L
  switch: W | null
  needsWorker: boolean
  rules: Rule<S>[]
  work: (subject: S, io: Io) => Promise<Outcome<D, L>>
}

/** The rules Tend's memory answers, for a subject whose stamp is read by `stampOf`. The source's reasons come first in every lane; these follow, the switch last. */
export const memoryRules = <S extends Remembered<unknown, L>, L extends string = string>(stampOf: (subject: S) => Stamp) => ({
  isNotMuted:        rule<S>("isNotMuted",        "muted",                     (s) => !isMutedAt(s.memory, stampOf(s))),
  isNotBusy:         rule<S>("isNotBusy",         "a worker is on it",         (s) => !isRunning(s.memory.session)),
  hasSession:        rule<S>("hasSession",        "no worker",                 (s) => s.memory.session !== null),
  hasNoOpenQuestion: rule<S>("hasNoOpenQuestion", "asks you",                  (s) => s.memory.question === null),
  hasNoDraft:        rule<S>("hasNoDraft",        "draft waits for Post",      (s) => s.memory.draft === null),
  isNotHandledBy:    (lane: L) => rule<S>("isNotHandledBy",   "handled at this head",     (s) => s.memory.pressed || !isHandledBy(s.memory, stampOf(s), lane)),
  isNotGivenUp:      rule<S>("isNotGivenUp",      "failed twice at this head", (s) => s.memory.pressed || !hasGivenUp(s.memory, stampOf(s))),
  isAllowed:         rule<S>("isAllowed",         "switch off",                (s) => s.memory.pressed || s.memory.mode !== "off"),
})

export const underMode = <S extends Remembered<D, L>, D, L extends string>(subject: S, mode: Mode): S => ({ ...subject, memory: { ...subject.memory, mode } })
export const pressed = <S extends Remembered<D, L>, D, L extends string>(subject: S): S => ({ ...subject, memory: { ...subject.memory, pressed: true } })

export const startWorker = async <S extends Remembered<D, L>, D, L extends string, R>(subject: S, io: LaneIo<R>, brief: string, stamp: Stamp, branch: string): Promise<Outcome<D, L>> => {
  const { session, isNew } = await io.workers.findOrCreate(subject.memory.session, { goal: brief, branch })
  if (!isNew) await io.workers.send(session, brief)
  const now = io.now()
  return { kind: "started", session: { ...session, running: true, startedAt: now, lastActiveAt: now }, stamp }
}

export const candidates = <S extends Remembered<unknown>, D, Io>(lane: Lane<S, D, Io>, subjects: S[], me: string, order: (subjects: S[]) => S[] = (same) => same) =>
  order(subjects.filter((subject) => doesPass(lane.rules, subject, me)))
export const activeWorkers = <S extends Remembered<unknown>>(subjects: S[]) => subjects.filter((subject) => isRunning(subject.memory.session)).length
export const withinCapacity = <S>(subjects: S[], capacity: number, active: number) => subjects.slice(0, Math.max(0, capacity - active))
