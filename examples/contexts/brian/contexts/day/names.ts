// names.ts — what Day can name a block by: the items another station published, taken as they are. The one matcher that lists them under the name field as Brian types — deterministic code, no model: an exact key, then keys that start with the words, then titles that do, then titles whose words do, the published order within each — how a picked item becomes a block's name, how words Brian kept as his own become a text block, and how a block named by an item wears the item's latest words. Imports block; types from lib/published-items. Safe in a view bundle: nothing here reaches node.

import { textName, type BlockName } from "./block"
import type { Item, Items } from "./lib/published-items"

export type Nameable = { readonly key: string; readonly title: string }
/** What the view sends back for a pick: the item's kind and its opaque id. */
export type Pick = { readonly kind: Item["kind"]; readonly id: string }

export const MATCHES_AT_MOST = 8

const EXACT_KEY = 0
const KEY_STARTS = 1
const TITLE_STARTS = 2
const WORDS_START = 3
const ANYWHERE = 4

const wordsOf = (text: string): string[] => text.split(/\s+/).filter((word) => word !== "")

const rankOf = (item: Nameable, typed: string, tokens: readonly string[]): number | null => {
  const key = item.key.toLowerCase()
  const title = item.title.toLowerCase()
  const text = `${key} ${title}`
  if (!tokens.every((token) => text.includes(token))) return null
  const hasKey = key !== ""
  if (hasKey && key === typed) return EXACT_KEY
  if (hasKey && key.startsWith(typed)) return KEY_STARTS
  if (title.startsWith(typed)) return TITLE_STARTS
  const words = wordsOf(text)
  if (tokens.every((token) => words.some((word) => word.startsWith(token)))) return WORDS_START
  return ANYWHERE
}

type Ranked<T> = { item: T; rank: number; at: number }

const byRank = <T>(a: Ranked<T>, b: Ranked<T>): number => a.rank - b.rank || a.at - b.at

export const matchesOf = <T extends Nameable>(items: readonly T[], typed: string): T[] => {
  const words = typed.trim().toLowerCase()
  const tokens = wordsOf(words)
  if (tokens.length === 0) return []
  return items
    .flatMap((item, at): Ranked<T>[] => {
      const rank = rankOf(item, words, tokens)
      return rank === null ? [] : [{ item, rank, at }]
    })
    .sort(byRank)
    .slice(0, MATCHES_AT_MOST)
    .map((ranked) => ranked.item)
}

export const nameOfItem = (item: Item, source: string): BlockName =>
  item.kind === "project"
    ? { kind: "project", id: item.id, name: item.title, source, tickets: item.tickets.map((ticket) => ({ ...ticket })) }
    : { kind: "ticket", id: item.id, key: item.key, title: item.title, isDone: item.isDone }

const isPicked = (pick: Pick) => (item: Item): boolean => item.kind === pick.kind && item.id === pick.id

export const pickedName = (items: Items, pick: Pick): BlockName => {
  const item = items.items.find(isPicked(pick))
  if (item === undefined) throw new Error("What was picked is no longer among the items Day names a block by; name the block again.")
  return nameOfItem(item, items.source)
}

/** Brian's own words: a text block, sent to be resolved only when they matched nothing published. */
export const textNameOf = (words: string, items: readonly Item[]): BlockName => textName(words, matchesOf(items, words).length === 0)

/** Where the source opens the item a name was named by; none for words, an item no longer published, or one published without a link. */
export const linkOf = (name: BlockName, items: Items): string => {
  if (name.kind === "text") return ""
  return items.items.find(isPicked(name))?.url ?? ""
}

/** The name as its item now stands, when it was named by one still published. */
export const latestName = (name: BlockName, items: Items): BlockName => {
  if (name.kind === "text") return name
  const item = items.items.find(isPicked(name))
  return item === undefined ? name : nameOfItem(item, items.source)
}
