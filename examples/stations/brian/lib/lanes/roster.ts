
import { sessionsOf, type Memory, type Session } from "./memory"

const liveOf = (session: Session, roster: readonly Session[]): Session | undefined =>
  roster.find((live) => live.id === session.id) ?? roster.find((live) => session.handle !== undefined && live.handle === session.handle)

export const withRoster = <D, L extends string, C extends string>(memory: Memory<D, L, C>, roster: readonly Session[], keeps = false): Memory<D, L, C> => {
  const sessions = sessionsOf(memory).flatMap(([lane, session]): [L, Session][] => {
    const live = liveOf(session, roster)
    if (live === undefined) return keeps ? [[lane, { ...session, running: false, offBoard: true }]] : []
    const { offBoard: _, ...onBoard } = session
    return [[lane, { ...onBoard, id: live.id, running: live.running, lastActiveAt: Math.max(live.lastActiveAt, session.lastActiveAt), reported: session.reported === true && live.running, seenLive: true, ...(live.error === undefined ? {} : { error: live.error }) }]]
  })
  return { ...memory, sessions: Object.fromEntries(sessions) as Partial<Record<L, Session>> }
}

const hasQuit = (before: Session | undefined, now: Session) => before !== undefined && before.running && before.reported !== true && !now.running && now.offBoard !== true
const lanesStopped = <D, L extends string, C extends string>(before: Memory<D, L, C>, synced: Memory<D, L, C>, isOwned: (lane: L) => boolean): [L, Session][] =>
  sessionsOf(synced).filter(([lane, session]) => isOwned(lane) && hasQuit(before.sessions[lane], session))

const lanesVanished = <D, L extends string, C extends string>(before: Memory<D, L, C>, synced: Memory<D, L, C>, isOwned: (lane: L) => boolean): [L, Session][] =>
  sessionsOf(before).flatMap(([lane, session]): [L, Session][] => {
    if (!isOwned(lane) || session.seenLive !== true || session.running !== true || session.reported === true) return []
    const still = sessionsOf(synced).some(([keptLane, kept]) => keptLane === lane && kept.id === session.id && kept.offBoard !== true)
    return still ? [] : [[lane, { ...session, running: false }]]
  })

export const quitsSince = <D, L extends string, C extends string>(before: Memory<D, L, C> | undefined, synced: Memory<D, L, C>, isOwned: (lane: L) => boolean): [L, Session][] =>
  before === undefined ? [] : [...lanesStopped(before, synced, isOwned), ...lanesVanished(before, synced, isOwned)]
