/**
 * A pane's history (page 5 G21, Brian's ruling A): what its active tab
 * showed, in order — a session, a desk, a page, the Inbox, the Archive,
 * Settings. An entry is a tab activation or an open-in-place (a row click,
 * the palette's ↵, a card click); a split starts a fresh trail in the new
 * pane and never writes into this one. ‹ › walk it (⌘[ ⌘]); the phone's
 * back chevron is the same walk. Pure: a trail in, a trail out; the tile
 * carries it (`WorkspaceTile.history`), so it persists with the tree.
 */

export type TabHistory = {
  /** Oldest first. */
  readonly entries: readonly string[]
  /** The entry the pane shows now; -1 with none. */
  readonly at: number
}

export const EMPTY_HISTORY: TabHistory = { entries: [], at: -1 }

/** The trail never grows past this: the oldest entries fall off. */
export const HISTORY_CAP = 50

/** The pane showed `tabId`: it becomes the trail's newest entry, and
 *  whatever stood ahead of the cursor (a forward trail) is gone — the
 *  browser's rule. Showing what is already current writes nothing. */
export const visit = (history: TabHistory, tabId: string): TabHistory => {
  if (history.entries[history.at] === tabId) return history
  const kept = history.entries.slice(0, history.at + 1)
  const entries = [...kept, tabId].slice(-HISTORY_CAP)
  return { entries, at: entries.length - 1 }
}

/** Whether `tabId` still names something the pane can show. */
export type Standing = (tabId: string) => boolean

const stepTo = (history: TabHistory, delta: -1 | 1, standing: Standing): number | null => {
  let index = history.at + delta
  while (index >= 0 && index < history.entries.length) {
    if (standing(history.entries[index]!)) return index
    index += delta
  }
  return null
}

/** The entry ‹ lands on, or null at the trail's start (entries that left
 *  the board are walked past, never shown). */
export const backTarget = (history: TabHistory, standing: Standing = () => true): string | null => {
  const index = stepTo(history, -1, standing)
  return index === null ? null : history.entries[index]!
}

export const forwardTarget = (history: TabHistory, standing: Standing = () => true): string | null => {
  const index = stepTo(history, 1, standing)
  return index === null ? null : history.entries[index]!
}

/** The trail after ‹: the cursor moves, nothing is written. */
export const back = (history: TabHistory, standing: Standing = () => true): TabHistory => {
  const index = stepTo(history, -1, standing)
  return index === null ? history : { ...history, at: index }
}

export const forward = (history: TabHistory, standing: Standing = () => true): TabHistory => {
  const index = stepTo(history, 1, standing)
  return index === null ? history : { ...history, at: index }
}

/** A remembered trail off the document, or undefined when it is not one. */
export const parseHistory = (value: unknown): TabHistory | undefined => {
  if (typeof value !== "object" || value === null) return undefined
  const { entries, at } = value as { readonly entries?: unknown; readonly at?: unknown }
  if (!Array.isArray(entries) || !entries.every((entry) => typeof entry === "string" && entry.length > 0)) return undefined
  if (typeof at !== "number" || !Number.isInteger(at) || at < -1 || at >= entries.length) return undefined
  /* An oversized trail keeps its newest entries; the cursor moves with them. */
  const dropped = Math.max(0, entries.length - HISTORY_CAP)
  return { entries: entries.slice(dropped), at: Math.max(-1, at - dropped) }
}
