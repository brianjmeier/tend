
import { ageOf, Row, STATE_WORD, useNow, useRuntime, type LifeState, type RegionProps, type RegionStage, type RelatedSession, type InsideRow } from "tend/kit"

type WireSession = RegionProps["sessions"][number]

export const stateOf = (session: WireSession): LifeState => {
  if (!session.alive) return "resting"
  switch (session.conversation?.status) {
    case "running":
    case "compacting":
      return "working"
    case "stopping":
      return "stopping"
    case "waiting":
      return "needs"
    case "exited":
      return "returned"
    case "failed":
      return "broken"
    default:
      return "settled"
  }
}

export type InsideIndex<Session = WireSession> = ReadonlyMap<string, readonly Session[]>

type Kin = { readonly id: string; readonly alive: boolean; readonly parentId?: string }

export const nestLive = <Session extends Kin>(
  sessions: readonly Session[],
  related: readonly RelatedSession[] = [],
): { readonly top: readonly Session[]; readonly inside: InsideIndex<Session> } => {
  const declared = new Map(related.flatMap((child) => (child.sessionId === null ? [] : [[child.sessionId, { parent: child.parent, live: child.live }] as const])))
  const known = new Set(sessions.map((session) => session.id))
  const inside = new Map<string, Session[]>()
  const parents = new Map<string, string>()
  const top: Session[] = []
  for (const session of sessions) {
    const roster = declared.get(session.id)
    const kin =
      session.parentId !== undefined
        ? { parent: session.parentId, live: roster?.parent === session.parentId ? roster.live : session.alive }
        : roster
    if (kin === undefined || !kin.live || kin.parent === session.id || !known.has(kin.parent)) {
      top.push(session)
      continue
    }
    let ancestor: string | undefined = kin.parent
    while (ancestor !== undefined && ancestor !== session.id) ancestor = parents.get(ancestor)
    if (ancestor === session.id) {
      top.push(session)
      continue
    }
    parents.set(session.id, kin.parent)
    inside.set(kin.parent, [...(inside.get(kin.parent) ?? []), session])
  }
  return { top, inside }
}

export function SessionRows({
  sessions,
  stage,
  now: given,
  inside,
}: {
  readonly sessions: readonly WireSession[]
  readonly stage?: RegionStage
  readonly now?: number
  readonly inside?: InsideIndex
}) {
  const { affordances, station } = useRuntime()
  const ticking = useNow()
  const now = given ?? ticking
  const nested = inside === undefined ? nestLive(sessions, station.presentation?.relatedSessions) : { top: sessions, inside }
  const rendered = new Set<string>()
  const rowOf = (session: WireSession): InsideRow => {
    rendered.add(session.id)
    const children = (nested.inside.get(session.id) ?? []).flatMap((child) => rendered.has(child.id) ? [] : [rowOf(child)])
    const state = stateOf(session)
    const whole = station.sessions.find((candidate) => candidate.id === session.id)
    return {
      id: session.id,
      ...(children.length === 0 ? {} : { inside: children }),
      name: session.displayName.length > 0 ? session.displayName : session.id,
      ...(session.subtitle === undefined ? {} : { subtitle: session.subtitle }),
      state,
      word: STATE_WORD[state],
      age: session.createdAt === undefined ? "" : ageOf(session.createdAt, now),
      ...(session.conversation?.statusLine === undefined ? {} : { hand: session.conversation.statusLine }),
      ...(session.conversation?.model === undefined ? {} : { chips: [session.conversation.model] }),
      ...(stage?.openSession === undefined ? {} : { onOpen: () => stage.openSession!(session.id, "replace"), onOpenBeside: () => stage.openSession!(session.id, "beside") }),
      ...(stage?.sessionMenu === undefined
        ? {}
        : { onMore: (event) => stage.sessionMenu!(session.id, { x: event.clientX, y: event.clientY }) }),
      ...(affordances === undefined || whole === undefined
        ? {}
        : { onRename: () => void affordances.rename(whole, whole.displayName).catch(() => {}) }),
    }
  }
  return (
    <>
      {nested.top.flatMap((session) => rendered.has(session.id) ? [] : [<Row key={session.id} {...rowOf(session)} />])}
    </>
  )
}
