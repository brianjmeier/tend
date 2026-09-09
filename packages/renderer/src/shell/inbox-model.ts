/**
 * The Inbox page's rules (h6), pure: the items as the wire carries them go
 * in; the filter, the Today / Earlier buckets, the subtitle and the empty
 * line come out. Read and resolved are separate facts (D-06): reading mutes
 * an item and keeps it in All until the daemon drops it (7 days); only its
 * source settling — the answer, the context withdrawing the row — takes it
 * out of Needs you.
 */

import type { TendInboxItem } from "../../../protocol/src/client"
import { ageOf } from "../sessions/subagents"

export type InboxFilter = "needs" | "all"

export type InboxBucket = { readonly label: "Today" | "Earlier"; readonly items: readonly TendInboxItem[] }

/** Local midnight, before which an item is 'Earlier'. */
export const midnightOf = (now: number): number => {
  const date = new Date(now)
  date.setHours(0, 0, 0, 0)
  return date.getTime()
}

/** Needs you = unresolved, read or not; never the unread. */
export const inboxFiltered = (items: readonly TendInboxItem[], filter: InboxFilter): readonly TendInboxItem[] =>
  filter === "all" ? items : items.filter((item) => item.unresolved)

export const inboxBuckets = (items: readonly TendInboxItem[], now: number): readonly InboxBucket[] => {
  const midnight = midnightOf(now)
  const today: TendInboxItem[] = []
  const earlier: TendInboxItem[] = []
  for (const item of items) (Date.parse(item.at) >= midnight ? today : earlier).push(item)
  return [
    ...(today.length === 0 ? [] : [{ label: "Today" as const, items: today }]),
    ...(earlier.length === 0 ? [] : [{ label: "Earlier" as const, items: earlier }]),
  ]
}

/** 'N unread · M need you' — M = the unresolved items, what Needs you
 *  lists (h6, D-06); a read request still needs you. */
export const inboxSubtitle = (items: readonly TendInboxItem[]): string => {
  let unread = 0
  let needs = 0
  for (const item of items) {
    if (!item.read) unread += 1
    if (item.unresolved) needs += 1
  }
  return `${unread} unread · ${needs} need you`
}

export const inboxEmptyLine = (filter: InboxFilter): string => (filter === "needs" ? "Nothing needs you" : "Nothing yet")

/** '14m' · '3h' · '2d' — the item's age, the row's own rule. */
export const inboxAge = (iso: string, now: number): string => ageOf(iso, now)
