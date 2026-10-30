
import { currentSession, sessionsOf, type Memory, type Session } from "./memory"

const onBoardOf = (roster: readonly Session[]): Session[] => roster.filter((live) => live.offBoard !== true)
const isSeenGone = (session: Session, roster: readonly Session[]): boolean => roster.some((live) => live.id === session.id && live.offBoard === true && live.alive === false)
const liveOf = (session: Session, listed: readonly Session[]): Session | undefined => {
  const roster = onBoardOf(listed)
  return roster.find((live) => live.id === session.id) ?? roster.find((live) => session.handle !== undefined && live.handle === session.handle)
}

const hasNewInput = (session: Session, live: Session) => live.inputRevision !== undefined && live.inputRevision > (session.inputRevision ?? -1)

const askerHeard = <D, L extends string, C extends string>(memory: Memory<D, L, C>, roster: readonly Session[]): boolean => {
  const asker = memory.question === null ? null : currentSession(memory)
  const live = asker === null ? undefined : liveOf(asker, roster)
  return asker !== null && live !== undefined && hasNewInput(asker, live)
}

export const withRoster = <D, L extends string, C extends string>(memory: Memory<D, L, C>, roster: readonly Session[], keeps = false, observedAt?: number): Memory<D, L, C> => {
  const bindings = { ...memory.bindings }
  const heldBindings = { ...memory.heldBindings }
  const sessions = sessionsOf(memory).flatMap(([lane, session]): [L, Session][] => {
    const live = liveOf(session, roster)
    const { cardRefused: _card, ...withoutCard } = session
    if (live === undefined) return keeps ? [[lane, { ...withoutCard, running: false, offBoard: true, ...(isSeenGone(session, roster) ? { alive: false } : {}) }]] : []
    const binding = bindings[lane]
    if (binding !== undefined && binding.sessionId === session.id && live.id !== session.id) bindings[lane] = { ...binding, sessionId: live.id }
    const held = heldBindings[lane]
    if (held !== undefined && held.sessionId === session.id && live.id !== session.id) heldBindings[lane] = { ...held, sessionId: live.id }
    const { offBoard: _, waitingForAgent: _waiting, waitingUntil: _until, alive: _alive, limited: _limited, waitingForMemory: _memory, turnEnd: _turnEnd, ...onBoard } = withoutCard
    const isWaiting = live.waitingForAgent === true || live.waitingForMemory === true
    const running = live.running || isWaiting
    const hasResumed = (session.waitingForAgent === true || session.waitingForMemory === true) && !isWaiting
    const newInput = hasNewInput(session, live)
    const newWork = newInput || hasResumed || live.inputRevision === undefined && live.running && !session.running && session.reported !== true
    const beganAt = newInput || hasResumed ? observedAt ?? live.lastActiveAt : live.lastActiveAt
    const lastActiveAt = Math.max(live.lastActiveAt, session.lastActiveAt)
    return [[lane, {
      ...onBoard, id: live.id, running, heldBy: live.heldBy, checkout: live.checkout === "" ? session.checkout : live.checkout,
      startedAt: newWork ? Math.max(session.startedAt, beganAt) : session.startedAt,
      lastActiveAt: newWork ? Math.max(lastActiveAt, beganAt) : lastActiveAt,
      ...(live.inputRevision === undefined ? {} : { inputRevision: Math.max(live.inputRevision, session.inputRevision ?? 0) }),
      ...(live.lastPromptAt === undefined ? {} : { lastPromptAt: live.lastPromptAt }),
      reported: !newWork && session.reported === true && running, seenLive: true,
      ...(live.error === undefined ? {} : { error: live.error }),
      ...(live.turnEnd === undefined ? {} : { turnEnd: live.turnEnd }),
      ...(live.waitingForAgent === true ? { waitingForAgent: true } : {}),
      ...(live.waitingForAgent === true && live.waitingUntil !== undefined ? { waitingUntil: live.waitingUntil } : {}),
      ...(live.waitingForAgent === true && live.alive !== undefined ? { alive: live.alive } : {}),
      ...(live.limited === true ? { limited: true } : {}),
      ...(live.waitingForMemory === true ? { waitingForMemory: true } : {}),
      ...(live.cardRefused === undefined ? {} : { cardRefused: live.cardRefused }),
    }]]
  })
  return { ...memory, bindings, heldBindings, sessions: Object.fromEntries(sessions) as Partial<Record<L, Session>>, question: askerHeard(memory, roster) ? null : memory.question }
}

const hasQuit = (before: Session | undefined, now: Session) => before !== undefined && before.running && before.reported !== true && !now.running && now.offBoard !== true
const lanesStopped = <D, L extends string, C extends string>(before: Memory<D, L, C>, synced: Memory<D, L, C>, isOwned: (lane: L) => boolean): [L, Session][] =>
  sessionsOf(synced).filter(([lane, session]) => isOwned(lane) && hasQuit(before.sessions[lane], session))

const lanesVanished = <D, L extends string, C extends string>(before: Memory<D, L, C>, synced: Memory<D, L, C>, isOwned: (lane: L) => boolean): [L, Session][] =>
  sessionsOf(before).flatMap(([lane, session]): [L, Session][] => {
    if (!isOwned(lane) || session.seenLive !== true || session.running !== true || session.reported === true) return []
    const kept = synced.sessions[lane]
    if (kept !== undefined && kept.id === session.id && kept.offBoard !== true) return []
    return [[lane, kept !== undefined && kept.id === session.id ? kept : { ...session, running: false, offBoard: true }]]
  })

export const quitsSince = <D, L extends string, C extends string>(before: Memory<D, L, C> | undefined, synced: Memory<D, L, C>, isOwned: (lane: L) => boolean): [L, Session][] =>
  before === undefined ? [] : [...lanesStopped(before, synced, isOwned), ...lanesVanished(before, synced, isOwned)]
