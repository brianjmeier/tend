// roster.ts — a memory's sessions as the daemon's roster shows them now: the ones still listed, brought up to date, and the ones of our own lanes that quit or left the board since the last read. Imports memory.

import { sessionsOf, type Memory, type Session } from "./memory"

/** A session the roster no longer lists is gone: the next start delegates afresh — unless the store keeps its conversations, when it is remembered off the board and restored on its next wake. One asked for through a request is known by its handle until the daemon names its id. */
const liveOf = (session: Session, roster: readonly Session[]): Session | undefined =>
  roster.find((live) => live.id === session.id) ?? roster.find((live) => session.handle !== undefined && live.handle === session.handle)

/** The memory's sessions as the roster lists them: named by id, running or not, active as lately as either side says, `reported` only while still running, and carrying the diagnostics' reading of a death where the roster has one. */
export const withRoster = <D, L extends string, C extends string>(memory: Memory<D, L, C>, roster: readonly Session[], keeps = false): Memory<D, L, C> => {
  const sessions = sessionsOf(memory).flatMap(([lane, session]): [L, Session][] => {
    const live = liveOf(session, roster)
    if (live === undefined) return keeps ? [[lane, { ...session, running: false, offBoard: true }]] : []
    const { offBoard: _, ...onBoard } = session
    return [[lane, { ...onBoard, id: live.id, running: live.running, lastActiveAt: Math.max(live.lastActiveAt, session.lastActiveAt), reported: session.reported === true && live.running, seenLive: true, ...(live.error === undefined ? {} : { error: live.error }) }]]
  })
  return { ...memory, sessions: Object.fromEntries(sessions) as Partial<Record<L, Session>> }
}

// The sessions the roster showed stopped since the last read; the ones of our own lanes that filed no report quit on their own. One that had filed its report was saying its last words: its stop is the rest that report settled to.
const hasQuit = (before: Session | undefined, now: Session) => before !== undefined && before.running && before.reported !== true && !now.running && now.offBoard !== true
const lanesStopped = <D, L extends string, C extends string>(before: Memory<D, L, C>, synced: Memory<D, L, C>, isOwned: (lane: L) => boolean): [L, Session][] =>
  sessionsOf(synced).filter(([lane, session]) => isOwned(lane) && hasQuit(before.sessions[lane], session))

// A session the roster listed last read and no longer lists at all left the board without a word — archived from outside. That is the same failure a quit is, at the stamp it was on; one the roster never listed was still being stood up, and one already failed or reported is let go.
const lanesVanished = <D, L extends string, C extends string>(before: Memory<D, L, C>, synced: Memory<D, L, C>, isOwned: (lane: L) => boolean): [L, Session][] =>
  sessionsOf(before).flatMap(([lane, session]): [L, Session][] => {
    if (!isOwned(lane) || session.seenLive !== true || session.running !== true || session.reported === true) return []
    const still = sessionsOf(synced).some(([keptLane, kept]) => keptLane === lane && kept.id === session.id && kept.offBoard !== true)
    return still ? [] : [[lane, { ...session, running: false }]]
  })

/** The sessions of the lanes we own that quit on their own since the memory was last read — stopped on the roster, or gone from it — each as it stands now: stopped. A memory read for the first time has none. */
export const quitsSince = <D, L extends string, C extends string>(before: Memory<D, L, C> | undefined, synced: Memory<D, L, C>, isOwned: (lane: L) => boolean): [L, Session][] =>
  before === undefined ? [] : [...lanesStopped(before, synced, isOwned), ...lanesVanished(before, synced, isOwned)]
