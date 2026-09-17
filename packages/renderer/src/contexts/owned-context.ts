/**
 * A context owned by a session lives and dies with that session; it is
 * never in the contexts root, so the shell never draws it as a rail
 * section or a top-level ⌘K context — it nests under its owner wherever
 * the owner's row is drawn.
 */

import type { TendBoardContext } from "../../../protocol/src/client"

export const ownerSessionIdOf = (context: Pick<TendBoardContext, "ownerSessionId">): string | undefined =>
  context.ownerSessionId === undefined || context.ownerSessionId.length === 0 ? undefined : context.ownerSessionId

export const isOwnedContext = (context: Pick<TendBoardContext, "ownerSessionId">): boolean =>
  ownerSessionIdOf(context) !== undefined

/** The session that owns a context, wherever on the snapshot it sits. */
export const ownerOf = (
  context: Pick<TendBoardContext, "ownerSessionId">,
  contexts: readonly Pick<TendBoardContext, "sessions">[],
): TendBoardContext["sessions"][number] | undefined => {
  const ownerId = ownerSessionIdOf(context)
  if (ownerId === undefined) return undefined
  for (const candidate of contexts) {
    const owner = candidate.sessions.find((session) => session.id === ownerId)
    if (owner !== undefined) return owner
  }
  return undefined
}
