/**
 * The session clocks (ledger 18 a): every record carries `createdAt` and
 * `lastActiveAt` from the spawn that made it. A record written before the
 * clocks existed is backfilled once, at boot, with its FIRST SIGHTING — the
 * honest instant this daemon can vouch for — so ages print for every
 * session on the board and none is invented. Pure over the document.
 */

import type { StateDocument } from "../state/state-document"

/** The document with every unstamped session stamped `now`; `undefined`
 *  when every record already carries its clocks. */
export const backfillSessionClocks = (
  document: StateDocument,
  now: number,
): StateDocument | undefined => {
  const stamp = new Date(now).toISOString()
  let changed = false
  const stamped = <Session extends { createdAt?: string; lastActiveAt?: string }>(session: Session): Session => {
    if (session.createdAt !== undefined && session.lastActiveAt !== undefined) return session
    changed = true
    return {
      ...session,
      createdAt: session.createdAt ?? stamp,
      lastActiveAt: session.lastActiveAt ?? session.createdAt ?? stamp,
    }
  }
  const contexts = document.contexts.map((context) => ({
    ...context,
    sessions: context.sessions.map(stamped),
  }))
  /* The archive too: a restored record prints an age like any other. */
  const archived = document.archived.map((entry) => ({ ...entry, session: stamped(entry.session) }))
  return changed ? { ...document, contexts, archived } : undefined
}
