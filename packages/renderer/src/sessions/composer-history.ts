/**
 * The composer's sent history (↑ / ↓): the person's messages in this
 * session's transcript, which the daemon keeps. ↑ walks back
 * through them, ↓ walks forward, and past the newest the draft being typed
 * returns — the draft is always the last entry. Editing a recalled entry
 * makes it the draft. Pure.
 */

import type { ChatEntry } from "../chat/chat-session"

/** The person's own messages in the loaded transcript, oldest first: a
 *  row cut short by its page is not the whole message and a repeat of the
 *  previous one is not a new entry. */
export const sentOf = (entries: readonly ChatEntry[]): readonly string[] =>
  entries.reduce<string[]>((sent, entry) => {
    if (entry.kind !== "user" || entry.omitted) return sent
    const words = entry.text.trim()
    if (words === "" || sent[sent.length - 1] === words) return sent
    sent.push(words)
    return sent
  }, [])

/** Where ↑ / ↓ stand: the recalled entry, and the draft held below it. */
export type HistoryBrowse = { readonly index: number; readonly held: string }

export const historyStep = (
  history: readonly string[],
  browse: HistoryBrowse | null,
  draft: string,
  delta: 1 | -1,
): { readonly draft: string; readonly browse: HistoryBrowse | null } | null => {
  const current = browse !== null && history[browse.index] === draft ? browse : null
  if (current === null) {
    const newest = history.length - 1
    return delta === -1 && newest >= 0 ? { draft: history[newest]!, browse: { index: newest, held: draft } } : null
  }
  const index = current.index + delta
  if (index < 0) return null
  if (index >= history.length) return { draft: current.held, browse: null }
  return { draft: history[index]!, browse: { index, held: current.held } }
}
