
import type { ConversationAsk } from "../../protocol/src/wire-vocabulary"
import { useEffect } from "react"

export const ASK_FOLLOW_WINDOW_MS = 5 * 60_000

export type AskFollowThrough = {
  subscribe(listener: () => void): () => void
  /** This renderer answered an ask on the session. */
  noteAnswered(sessionId: string): void
  /** The address to open for this ask, once — undefined when this
   *  renderer did not answer lately, or already followed it. */
  addressToFollow(sessionId: string, ask: Pick<ConversationAsk, "requestId" | "open"> | null | undefined): string | undefined
}

export const createAskFollowThrough = (now: () => number): AskFollowThrough => {
  const answeredAt = new Map<string, number>()
  const followed = new Set<string>()
  const listeners = new Set<() => void>()
  return {
    subscribe: (listener) => {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    noteAnswered: (sessionId) => {
      answeredAt.set(sessionId, now())
      for (const listener of listeners) listener()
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

export const useAskFollowThrough = (
  sessionId: string,
  ask: Pick<ConversationAsk, "requestId" | "open"> | null | undefined,
  open: ((href: string) => boolean) | undefined,
): void => {
  useEffect(() => {
    if (open === undefined || ask?.open === undefined) return
    const follow = () => {
      const href = askFollowThrough.addressToFollow(sessionId, ask)
      if (href !== undefined) open(href)
    }
    follow()
    return askFollowThrough.subscribe(follow)
  }, [sessionId, ask?.requestId, ask?.open, open])
}
