
import type { ConversationAsk } from "../../protocol/src/wire-vocabulary"

export const ASK_FOLLOW_WINDOW_MS = 5 * 60_000

export type AskFollowThrough = {
  /** This renderer answered an ask on the session. */
  noteAnswered(sessionId: string): void
  /** The address to open for this ask, once — undefined when this
   *  renderer did not answer lately, or already followed it. */
  addressToFollow(sessionId: string, ask: Pick<ConversationAsk, "requestId" | "open"> | null | undefined): string | undefined
}

export const createAskFollowThrough = (now: () => number): AskFollowThrough => {
  const answeredAt = new Map<string, number>()
  const followed = new Set<string>()
  return {
    noteAnswered: (sessionId) => {
      answeredAt.set(sessionId, now())
    },
    addressToFollow: (sessionId, ask) => {
      if (ask?.open === undefined || followed.has(ask.requestId)) return undefined
      const at = answeredAt.get(sessionId)
      if (at === undefined || now() - at > ASK_FOLLOW_WINDOW_MS) return undefined
      answeredAt.delete(sessionId)
      followed.add(ask.requestId)
      return ask.open
    },
  }
}

/** The renderer's one instance, on the wall clock: every surface that answers notes here,
 *  every surface that shows an ask follows from here. */
export const askFollowThrough: AskFollowThrough = createAskFollowThrough(Date.now)
