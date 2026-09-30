/**
 * The composer's sent history (↑ / ↓): the words the person sent in this
 * session, oldest first, kept per session in local storage. ↑ walks back
 * through them, ↓ walks forward, and past the newest the draft being typed
 * returns — the draft is always the last entry. Editing a recalled entry
 * makes it the draft. Pure over a storage.
 */

const keyFor = (sessionId: string): string => `tend.chat.history.${sessionId}`

export const HISTORY_LIMIT = 100

export const loadHistory = (sessionId: string, storage: Storage | undefined = typeof window === "undefined" ? undefined : window.localStorage): readonly string[] => {
  try {
    const raw = storage?.getItem(keyFor(sessionId)) ?? null
    const parsed = raw === null ? [] : (JSON.parse(raw) as unknown)
    return Array.isArray(parsed) ? parsed.filter((entry): entry is string => typeof entry === "string") : []
  } catch {
    return []
  }
}

export const saveHistory = (sessionId: string, history: readonly string[], storage: Storage | undefined = typeof window === "undefined" ? undefined : window.localStorage): void => {
  try {
    storage?.setItem(keyFor(sessionId), JSON.stringify(history))
  } catch {
    /* a full or absent storage only costs persistence */
  }
}

/** A send appends its words; a repeat of the newest entry is not a new one. */
export const historyRecord = (history: readonly string[], words: string): readonly string[] => {
  const sent = words.trim()
  if (sent === "" || history[history.length - 1] === sent) return history
  return [...history, sent].slice(-HISTORY_LIMIT)
}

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
