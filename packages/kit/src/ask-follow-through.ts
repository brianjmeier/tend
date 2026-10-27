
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
  /** Opens this ask's address when it is one to follow; it counts as
   *  followed only when the opener reports it opened. */
  follow(sessionId: string, ask: Pick<ConversationAsk, "requestId" | "open"> | null | undefined, open: (href: string) => boolean): void
}

export const createAskFollowThrough = (now: () => number): AskFollowThrough => {
  const answeredAt = new Map<string, number>()
  const followed = new Set<string>()
  const listeners = new Set<() => void>()
  const follow: AskFollowThrough["follow"] = (sessionId, ask, open) => {
    if (ask?.open === undefined || followed.has(ask.requestId)) return
    const at = answeredAt.get(sessionId)
    if (at === undefined || now() - at > ASK_FOLLOW_WINDOW_MS) return
    if (!open(ask.open)) return
    answeredAt.delete(sessionId)
    followed.add(ask.requestId)
  }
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
      let address: string | undefined
      follow(sessionId, ask, (href) => {
        address = href
        return true
      })
      return address
    },
    follow,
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
    const follow = () => askFollowThrough.follow(sessionId, ask, open)
    follow()
    return askFollowThrough.subscribe(follow)
  }, [sessionId, ask?.requestId, ask?.open, open])
}
