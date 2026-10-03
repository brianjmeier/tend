
export type TabHistory = {
  readonly entries: readonly string[]
  readonly at: number
}

export const EMPTY_HISTORY: TabHistory = { entries: [], at: -1 }

export const HISTORY_CAP = 50

export const visit = (history: TabHistory, tabId: string): TabHistory => {
  if (history.entries[history.at] === tabId) return history
  const kept = history.entries.slice(0, history.at + 1)
  const entries = [...kept, tabId].slice(-HISTORY_CAP)
  return { entries, at: entries.length - 1 }
}

export type Standing = (tabId: string) => boolean

const stepTo = (history: TabHistory, delta: -1 | 1, standing: Standing): number | null => {
  let index = history.at + delta
  while (index >= 0 && index < history.entries.length) {
    if (standing(history.entries[index]!)) return index
    index += delta
  }
  return null
}

export const backTarget = (history: TabHistory, standing: Standing = () => true): string | null => {
  const index = stepTo(history, -1, standing)
  return index === null ? null : history.entries[index]!
}

export const forwardTarget = (history: TabHistory, standing: Standing = () => true): string | null => {
  const index = stepTo(history, 1, standing)
  return index === null ? null : history.entries[index]!
}

export const back = (history: TabHistory, standing: Standing = () => true): TabHistory => {
  const index = stepTo(history, -1, standing)
  return index === null ? history : { ...history, at: index }
}

export const forward = (history: TabHistory, standing: Standing = () => true): TabHistory => {
  const index = stepTo(history, 1, standing)
  return index === null ? history : { ...history, at: index }
}

export const parseHistory = (value: unknown): TabHistory | undefined => {
  if (typeof value !== "object" || value === null) return undefined
  const { entries, at } = value as { readonly entries?: unknown; readonly at?: unknown }
  if (!Array.isArray(entries) || !entries.every((entry) => typeof entry === "string" && entry.length > 0)) return undefined
  if (typeof at !== "number" || !Number.isInteger(at) || at < -1 || at >= entries.length) return undefined
  const dropped = Math.max(0, entries.length - HISTORY_CAP)
  return { entries: entries.slice(dropped), at: Math.max(-1, at - dropped) }
}
