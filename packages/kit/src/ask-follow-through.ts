/**
 * The device that answered an ask is the one that follows the next: a
 * secret ask arrives with an address (a sign-in page whose code is the
 * answer), and it opens once, on the renderer that answered the previous
 * ask on that session — the Allow was pressed here, so the browser opens
 * here, not on every phone and window that also shows the row. An answer
 * is good for a few minutes; following it spends it, so a retry's fresh
 * address waits for the next answer.
 */

import type { ConversationAsk } from "../../protocol/src/wire-vocabulary"

/** How long an answer keeps this renderer as the one that follows. */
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
