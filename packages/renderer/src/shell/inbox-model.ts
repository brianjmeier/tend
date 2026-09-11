/**
 * The Inbox page's rules (h6), pure: the items as the wire carries them go
 * in; the filter, the Today / Earlier buckets, the subtitle and the empty
 * line come out. Read and resolved are separate facts (D-06): reading mutes
 * an item and keeps it in All until the daemon drops it (7 days); only its
 * source settling — the answer, the context withdrawing the row — takes it
 * out of Needs you.
 */

import { STATE_WORD } from "../../../kit/src/primitives"
import type { TendInboxItem } from "../../../protocol/src/client"
import { ageOf } from "../sessions/subagents"

export type InboxFilter = "needs" | "all"

export type InboxBucket = { readonly label: "Today" | "Earlier"; readonly items: readonly TendInboxItem[] }

/** What the page needs of the snapshot to say whether a target is here. */
export type InboxWorldContext = { readonly id: string; readonly sessions: readonly { readonly id: string }[] }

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

/** The row's ONE state word (review 4.3), the kit's vocabulary where it has
 *  one: a target that left the snapshot is 'gone' — the fact, not a guess at
 *  why, and it outranks the rest since nothing can be done to the row; one
 *  its source still publishes open 'needs you', whatever its kind; one that
 *  settled says so (the core cannot tell answered from withdrawn); the rest
 *  speak their kind. Read is never a word: the dot and the weight carry it,
 *  as the kit does everywhere else (D-06: read is not resolved). */
export const inboxWord = (item: TendInboxItem, available: boolean): string => {
  if (!available) return STATE_WORD.gone
  if (item.unresolved) return STATE_WORD.needs
  switch (item.kind) {
    case "returned":
      return STATE_WORD.returned
    case "mail":
      return "note"
    case "failed":
      return "failed"
    default:
      return STATE_WORD.settled
  }
}

/* The verb-colon openers the daemon (sessions/inbox.ts) and the workers'
   context (lib/worker-inbox.ts) put before the sentence. */
const NARRATION = ["asks: ", "asked: ", "returned: ", "sent a note: ", "launch failed: ", "failed: "] as const

/** The sentence alone (review 4.2): 'returned: the test went green' is the
 *  process narrating what the word already says, so the opener goes and the
 *  fact stays — in the source's own words after it (ledger 127). */
export const inboxWhat = (item: TendInboxItem): string => {
  const opener = NARRATION.find((each) => item.what.startsWith(each))
  return opener === undefined ? item.what : item.what.slice(opener.length)
}

/** The item's target is on the snapshot: its session, or its context for a
 *  desk or page. No world to ask leaves it available — nothing honest to
 *  print otherwise. */
export const inboxAvailable = (item: TendInboxItem, contexts: readonly InboxWorldContext[] | undefined): boolean => {
  if (contexts === undefined) return true
  const { target } = item
  return target.kind === "session"
    ? contexts.some((context) => context.sessions.some((session) => session.id === target.id))
    : contexts.some((context) => context.id === target.contextId)
}

/** '14m' · '3h' · '2d' — the item's age, the row's own rule. */
export const inboxAge = (iso: string, now: number): string => ageOf(iso, now)
