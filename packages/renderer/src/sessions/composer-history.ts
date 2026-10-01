/**
 * The composer's sent history (↑ / ↓): the words the person sent in this
 * session, as the daemon keeps them on the session record. ↑ walks back
 * through them, ↓ walks forward, and past the newest the draft being typed
 * returns — the draft is always the last entry. Editing a recalled entry
 * makes it the draft. Pure.
 */

/** Where ↑ / ↓ stand: the list as it was when the walk began — a send from
 *  another device trims the live one under it — the recalled entry, and
 *  the draft held below it. */
export type HistoryBrowse = { readonly history: readonly string[]; readonly index: number; readonly held: string }

export const historyStep = (
  history: readonly string[],
  browse: HistoryBrowse | null,
  draft: string,
  delta: 1 | -1,
): { readonly draft: string; readonly browse: HistoryBrowse | null } | null => {
  const current = browse !== null && browse.history[browse.index] === draft ? browse : null
  if (current === null) {
    const newest = history.length - 1
    return delta === -1 && newest >= 0 ? { draft: history[newest]!, browse: { history, index: newest, held: draft } } : null
  }
  const index = current.index + delta
  if (index < 0) return null
  if (index >= current.history.length) return { draft: current.held, browse: null }
  return { draft: current.history[index]!, browse: { ...current, index } }
}
