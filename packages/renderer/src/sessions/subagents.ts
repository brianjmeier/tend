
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
  readonly returned?: string
  readonly session?: TendBoardSession
  readonly model?: string
  readonly effort?: string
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

export const glanceOf = (children: readonly SubagentFacts[]): readonly DeckGlance[] => {
  const counts = new Map<LifeState, number>()
  for (const child of children) counts.set(child.state, (counts.get(child.state) ?? 0) + 1)
  return [...counts]
    .sort(([one], [other]) => GLANCE_RANK[one] - GLANCE_RANK[other])
    .map(([state, count]) => ({ state, word: WORD[state], count }))
}

export const relatedChildrenOf = (presentation: StationPresentation | undefined): ReadonlyMap<string, { readonly parent: string; readonly live: boolean }> =>
  new Map((presentation?.relatedSessions ?? []).flatMap((child) => child.sessionId === null ? [] : [[child.sessionId, { parent: child.parent, live: child.live }] as const]))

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
