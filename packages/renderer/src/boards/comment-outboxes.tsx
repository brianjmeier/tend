import { createContext, useContext, useMemo, type ReactNode } from "react"

import type { TendBoardCommentsClient } from "../../../protocol/src/client"
import { useMintId } from "../platform/ids"
import { createCommentOutbox, type CommentOutbox } from "./comment-outbox"

type OutboxOf = (port: TendBoardCommentsClient) => CommentOutbox

const CommentOutboxesContext = createContext<OutboxOf | null>(null)

export function CommentOutboxesProvider({ children }: { readonly children: ReactNode }) {
  const mint = useMintId()
  const outboxOf = useMemo((): OutboxOf => {
    const held = new WeakMap<TendBoardCommentsClient, CommentOutbox>()
    return (port) => {
      const standing = held.get(port)
      if (standing !== undefined) return standing
      const outbox = createCommentOutbox({ port, mintKey: mint })
      held.set(port, outbox)
      return outbox
    }
  }, [mint])
  return <CommentOutboxesContext.Provider value={outboxOf}>{children}</CommentOutboxesContext.Provider>
}

export const useCommentOutbox = (port: TendBoardCommentsClient): CommentOutbox => {
  const outboxOf = useContext(CommentOutboxesContext)
  if (outboxOf === null) throw new Error("CommentOutboxesContext.Provider is required at the renderer root.")
  return outboxOf(port)
}
