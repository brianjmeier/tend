/** Related sessions come from the author's presentation and the wire's parentId.
 * The renderer supplies live session facts and prints them after the transcript. */

import type { ChatEntry } from "../chat/chat-session"
import type { TendBoardSession } from "../../../protocol/src/client"
import { ageOf, type LifeState } from "../../../kit/src/index"
import { sessionState } from "./session-state"
import type { ContextPresentation } from "../../../protocol/src/presentation"
import { goalOfName } from "./names"

export type SubagentFacts = {
  readonly slot: string
  readonly sessionId: string | null
  readonly name: string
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
  presentation: ContextPresentation | undefined,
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
        const named = session !== undefined && session.displayName.length > 0 ? goalOfName(session.displayName) : related.title
        const hand = session?.conversation?.statusLine
        const model = session?.conversation?.model ?? related.model
        const effort = session?.conversation?.thinkingLevel
        const question = session?.conversation?.question
        return [
          {
            slot: related.id,
            sessionId: related.sessionId,
            name: named,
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
    const state = session.alive ? sessionState(session) : "returned"
    const hand = session.conversation?.statusLine
    return [
      {
        slot: `session:${session.id}`,
        sessionId: session.id,
        name: session.displayName.length > 0 ? goalOfName(session.displayName) : session.id,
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

/** The states the fold prints, urgent first: a child asking for you is the
 *  one fact a folded deck must not swallow. */
const GLANCE_ORDER: readonly LifeState[] = [
  "needs",
  "broken",
  "working",
  "queued",
  "settled",
  "returned",
  "resting",
  "lost",
  "gone",
]

/** The deck's folded line: every state present, with how many wear it. */
export const glanceOf = (
  children: readonly SubagentFacts[],
): readonly { readonly state: LifeState; readonly word: string; readonly count: number }[] =>
  GLANCE_ORDER.flatMap((state) => {
    const count = children.filter((child) => child.state === state).length
    return count === 0 ? [] : [{ state, word: WORD[state], count }]
  })

/** Where child rows print: ALWAYS at the transcript's end, in presentation order
 *  (Brian's ruling on ledger 56 — (c); page 1 Subagents draws them after
 *  'Delegated both.'). Nothing hangs under an entry any more; the shape
 *  stays so the surface's rendering needs no change. The surface draws
 *  `rest` inside one folding `SubagentDeck` AFTER the live tail, the loose
 *  asks and the queued turns — 'the end' is the end of everything now, not
 *  of the settled entries alone. */
export const placeChildren = (
  _entries: readonly ChatEntry[],
  children: readonly SubagentFacts[],
): { readonly under: ReadonlyMap<string, readonly SubagentFacts[]>; readonly rest: readonly SubagentFacts[] } => ({
  under: new Map(),
  rest: [...children],
})

/** The explicit related-session declarations used by navigation. */
export const relatedChildrenOf = (presentation: ContextPresentation | undefined): ReadonlyMap<string, { readonly parent: string; readonly live: boolean }> =>
  new Map((presentation?.relatedSessions ?? []).flatMap((child) => child.sessionId === null ? [] : [[child.sessionId, { parent: child.parent, live: child.live }] as const]))

/** Wire parentId is authoritative; an authored declaration can add older relationships. */
export const childrenIndexOf = (
  presentation: ContextPresentation | undefined,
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
