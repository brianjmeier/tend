import type { TendyId } from "../../../../packages/protocol/src/index"
import type { Place } from "../shell/tabs"

export type Stashes = (key: string) => Place

export const stashKey = (tendy: TendyId): string => `tend.chat.stash.${tendy}`

export type SendsFrom = "window" | "overlay"

export const sendsKey = (tendy: TendyId, from: SendsFrom): string => `tend.chat.sends.${from}.${tendy}`

export const draftsKey = (from: SendsFrom): string => `tend.comments.drafts.${from}`

const parsed = (raw: string): unknown => {
  try {
    return JSON.parse(raw)
  } catch {
    return []
  }
}

export const readText = (place: Place): string | null => {
  try {
    return place.read()
  } catch {
    return null
  }
}

export const readKept = (place: Place): unknown => {
  const raw = readText(place)
  return raw === null ? [] : parsed(raw)
}

export const writeKept = (place: Place, kept: unknown): void => {
  try {
    place.write(JSON.stringify(kept))
  } catch {}
}

export const loadStash = (place: Place): readonly string[] => {
  const kept = readKept(place)
  return Array.isArray(kept) ? kept.filter((entry): entry is string => typeof entry === "string") : []
}

export const saveStash = (place: Place, stash: readonly string[]): void => writeKept(place, stash)

export type Stashed = { readonly draft: string; readonly stash: readonly string[] }

export const stashToggle = (draft: string, stash: readonly string[]): Stashed => {
  const words = draft.trim()
  if (words !== "") return { draft: "", stash: [...stash, words] }
  const latest = stash.at(-1)
  return latest === undefined ? { draft, stash } : { draft: latest, stash: stash.slice(0, -1) }
}

export const stashRestore = (draft: string, stash: readonly string[], index: number): Stashed => {
  const chosen = stash[index]
  if (chosen === undefined) return { draft, stash }
  const rest = stash.filter((_, at) => at !== index)
  const words = draft.trim()
  return { draft: chosen, stash: words === "" ? rest : [...rest, words] }
}

export const stashDiscard = (stash: readonly string[], index: number): readonly string[] => stash.filter((_, at) => at !== index)
