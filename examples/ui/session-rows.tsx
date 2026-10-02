/**
 * The shared `@ui/` layer the templates lean on: a station's sessions as
 * the kit's rows (page 1: dot · name · word · hand · chips · age). One
 * place to read a session's state off the wire, so every template's list
 * speaks the same state language (h1) — and one place that says what
 * 'N inside' counts (ledger 119 a / 280: the LIVE children).
 */

import { ageOf, Row, STATE_WORD, useNow, useRuntime, type LifeState, type RegionProps, type RegionStage, type RelatedSession, type InsideRow } from "tend/kit"

type WireSession = RegionProps["sessions"][number]

/** The state word a session on the wire wears (a template's reading of h1). */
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

/** The children a row folds, by parent id. */
export type InsideIndex<Session = WireSession> = ReadonlyMap<string, readonly Session[]>

/** What the rule reads off a session: who its parent is and whether it is
 *  still alive — a view's own richer session shape passes through. */
type Kin = { readonly id: string; readonly alive: boolean; readonly parentId?: string }

/**
 * The one rule for 'N inside' (ledger 119 a, 280): a LIVE child rides under
 * its parent and is no row of its own; a returned one has left the tree and
 * stands on the page like any other session. The wire's `parentId` is
 * authoritative; the roster the station published can add older kinships and
 * says whether they are still live.
 */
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
    // Keep a root when an authored relationship would close a cycle.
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
  /** The stamp the ages print against; absent, the shell's minute clock,
   *  so an idle board's '2m' becomes '3m' (ledger 210 #11). */
  readonly now?: number
  /** The children each row folds, when the view already split them out of
   *  its own grouping; absent, these rows are split here. */
  readonly inside?: InsideIndex
}) {
  /* The rename verb the shell lends (§5) is the row's; the rest of the
     hand is the ⋯ menu the stage anchors. */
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
