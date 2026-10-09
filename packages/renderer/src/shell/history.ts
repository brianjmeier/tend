
export type Trail<T> = {
  readonly entries: readonly T[]
  readonly at: number
}

export type TabHistory = Trail<string>

export const EMPTY_TRAIL: Trail<never> = { entries: [], at: -1 }

export const EMPTY_HISTORY: TabHistory = EMPTY_TRAIL

export const TRAIL_CAP = 50

export const HISTORY_CAP = TRAIL_CAP

export const pushed = <T>(trail: Trail<T>, entry: T): Trail<T> => {
  const entries = [...trail.entries.slice(0, trail.at + 1), entry].slice(-TRAIL_CAP)
  return { entries, at: entries.length - 1 }
}

export const visited = <T>(trail: Trail<T>, entry: T, same: (a: T, b: T) => boolean): Trail<T> => {
  const standing = trail.entries[trail.at]
  if (standing === undefined || !same(standing, entry)) return pushed(trail, entry)
  if (standing === entry) return trail
  return { entries: trail.entries.map((held, index) => (index === trail.at ? entry : held)), at: trail.at }
}

export const stepped = <T>(
  trail: Trail<T>,
  delta: -1 | 1,
  live: (entry: T) => boolean,
): { readonly trail: Trail<T>; readonly entry: T } | null => {
  for (let index = trail.at + delta; index >= 0 && index < trail.entries.length; index += delta) {
    const entry = trail.entries[index]!
    if (live(entry)) return { trail: { entries: trail.entries, at: index }, entry }
  }
  return null
}

export const parseTrail = <T>(value: unknown, entryOf: (value: unknown) => T | undefined): Trail<T> | undefined => {
  if (typeof value !== "object" || value === null) return undefined
  const { entries, at } = value as { readonly entries?: unknown; readonly at?: unknown }
  if (!Array.isArray(entries)) return undefined
  const read = entries.map(entryOf)
  if (!read.every((entry): entry is T => entry !== undefined)) return undefined
  if (typeof at !== "number" || !Number.isInteger(at) || at < -1 || at >= read.length) return undefined
  const dropped = Math.max(0, read.length - TRAIL_CAP)
  return { entries: read.slice(dropped), at: Math.max(-1, at - dropped) }
}

export type Standing = (tabId: string) => boolean

const sameTab = (a: string, b: string): boolean => a === b

const tabOf = (value: unknown): string | undefined => (typeof value === "string" && value.length > 0 ? value : undefined)

export const visit = (history: TabHistory, tabId: string): TabHistory => visited(history, tabId, sameTab)

export const backTarget = (history: TabHistory, standing: Standing = () => true): string | null =>
  stepped(history, -1, standing)?.entry ?? null

export const forwardTarget = (history: TabHistory, standing: Standing = () => true): string | null =>
  stepped(history, 1, standing)?.entry ?? null

export const back = (history: TabHistory, standing: Standing = () => true): TabHistory =>
  stepped(history, -1, standing)?.trail ?? history

export const forward = (history: TabHistory, standing: Standing = () => true): TabHistory =>
  stepped(history, 1, standing)?.trail ?? history

export const parseHistory = (value: unknown): TabHistory | undefined => parseTrail(value, tabOf)
