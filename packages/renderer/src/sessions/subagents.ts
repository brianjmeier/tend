/** Related sessions come from the author's presentation and the wire's parentId.
 * The renderer supplies live session facts and draws them in the deck pinned
 * over the composer (ledger 304), in presentation order. */

import type { TendBoardSession } from "../../../protocol/src/client"
import { ageOf, type DeckGlance, type LifeState } from "../../../kit/src/index"
import { sessionState } from "./session-state"
import type { StationPresentation } from "../../../protocol/src/presentation"

export type SubagentFacts = {
  readonly slot: string
  readonly sessionId: string | null
  readonly name: string
  readonly subtitle?: string
  readonly state: LifeState
  readonly word: string
  readonly age: string
  readonly hand?: string
  /** The report's summary once the child returned. */
  readonly returned?: string
  /** The child's own session, when it is on the snapshot. */
  readonly session?: TendBoardSession
  /** The model on the child's conversation (what the crumb prints, ledger
   *  248); the author’s model until the wire carries it. */
  readonly model?: string
  /** The effort the child is thinking at, as the glance names it — the
   *  card's chip beside the model (ledger 223). */
  readonly effort?: string
  /** What a needs-you child is asking, in its own words (ledger 127). */
  readonly question?: string
}

export { ageOf }

const WORD: Readonly<Record<LifeState, string>> = {
  working: "working",
  stopping: "stopping",
  settled: "settled",
  queued: "queued",
  needs: "needs you",
  returned: "returned",
  resting: "resting",
  gone: "gone",
  broken: "failed",
  lost: "lost",
}

/** Authored related sessions, followed by children the wire names through parentId. */
export const childrenOf = (
  presentation: StationPresentation | undefined,
  parentSessionId: string,
  sessions: ReadonlyMap<string, TendBoardSession>,
  now: number,
): readonly SubagentFacts[] => {
  const relatedSessions = presentation?.relatedSessions
  const placed = new Set<string>()
  const fromPresentation = (relatedSessions ?? []).flatMap((related): SubagentFacts[] => {
        if (related.parent !== parentSessionId) return []
        const session = related.sessionId === null ? undefined : sessions.get(related.sessionId)
        if (session?.parentId !== undefined && session.parentId !== parentSessionId) return []
        if (related.sessionId !== null) placed.add(related.sessionId)
        /* A named child the snapshot no longer holds has left while the
           author still calls it live: it prints the title it had and
           `gone` (TDA-14), never the author's stale state word. */
        const left = related.sessionId !== null && session === undefined && related.live
        const state: LifeState = left ? "gone" : related.state === "working" && session !== undefined ? sessionState(session) : related.state
        const named = session !== undefined && session.displayName.length > 0 ? session.displayName : related.title
        const hand = session?.conversation?.statusLine
        const model = session?.conversation?.model ?? related.model
        const effort = session?.conversation?.thinkingLevel
        const question = session?.conversation?.question
        return [
          {
            slot: related.id,
            sessionId: related.sessionId,
            name: named,
            ...(session?.subtitle === undefined ? {} : { subtitle: session.subtitle }),
            state,
            word: WORD[state],
            age: ageOf(related.at ?? session?.createdAt, now),
            ...(hand === undefined || hand.length === 0 ? {} : { hand }),
            ...(related.summary === undefined ? {} : { returned: related.summary }),
            ...(session === undefined ? {} : { session }),
            ...(model === undefined ? {} : { model }),
            ...(effort === undefined ? {} : { effort }),
            ...(question === undefined || question.length === 0 ? {} : { question }),
          },
        ]
      })
  const fromWire = [...sessions.values()].flatMap((session): SubagentFacts[] => {
    if (session.parentId !== parentSessionId || placed.has(session.id)) return []
    const state = sessionState(session)
    const hand = session.conversation?.statusLine
    return [
      {
        slot: `session:${session.id}`,
        sessionId: session.id,
        name: session.displayName.length > 0 ? session.displayName : session.id,
        ...(session.subtitle === undefined ? {} : { subtitle: session.subtitle }),
        state,
        word: WORD[state],
        age: ageOf(session.createdAt, now),
        ...(hand === undefined || hand.length === 0 ? {} : { hand }),
        session,
        ...(session.conversation?.model === undefined ? {} : { model: session.conversation.model }),
        ...(session.conversation?.thinkingLevel === undefined ? {} : { effort: session.conversation.thinkingLevel }),
        ...(session.conversation?.question === undefined || session.conversation.question.length === 0
          ? {}
          : { question: session.conversation.question }),
      },
    ]
  })
  return [...fromPresentation, ...fromWire]
}

/** Where each state stands in the fold's line: a child asking for you is
 *  the one fact a folded deck must not swallow, so it leads. A Record, as
 *  WORD is — the compiler names a state left out, where a list would drop
 *  it from the glance in silence. */
const GLANCE_RANK: Readonly<Record<LifeState, number>> = {
  needs: 0,
  broken: 1,
  working: 2,
  stopping: 3,
  queued: 4,
  settled: 5,
  returned: 6,
  resting: 7,
  lost: 8,
  gone: 9,
}

/** The deck's folded line: every state present, with how many wear it. */
export const glanceOf = (children: readonly SubagentFacts[]): readonly DeckGlance[] => {
  const counts = new Map<LifeState, number>()
  for (const child of children) counts.set(child.state, (counts.get(child.state) ?? 0) + 1)
  return [...counts]
    .sort(([one], [other]) => GLANCE_RANK[one] - GLANCE_RANK[other])
    .map(([state, count]) => ({ state, word: WORD[state], count }))
}

/** The explicit related-session declarations used by navigation. */
export const relatedChildrenOf = (presentation: StationPresentation | undefined): ReadonlyMap<string, { readonly parent: string; readonly live: boolean }> =>
  new Map((presentation?.relatedSessions ?? []).flatMap((child) => child.sessionId === null ? [] : [[child.sessionId, { parent: child.parent, live: child.live }] as const]))

/** Wire parentId is authoritative; an authored declaration can add older relationships. */
export const childrenIndexOf = (
  presentation: StationPresentation | undefined,
  sessions: readonly TendBoardSession[],
): ReadonlyMap<string, { readonly parent: string; readonly live: boolean }> => {
  const declared = relatedChildrenOf(presentation)
  const index = new Map<string, { readonly parent: string; readonly live: boolean }>()
  for (const session of sessions) {
    const fromPresentation = declared.get(session.id)
    if (session.parentId !== undefined) {
      index.set(session.id, { parent: session.parentId, live: fromPresentation?.parent === session.parentId ? fromPresentation.live : session.alive })
    } else if (fromPresentation !== undefined) {
      index.set(session.id, fromPresentation)
    }
  }
  return index
}
