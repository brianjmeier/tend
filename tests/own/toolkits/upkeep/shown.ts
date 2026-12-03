import type { Json } from "tend"

import { groupIn, type Header } from "./parse"
import { writtenOf, type Read } from "./written"

export type Shown = "waits on you" | "being built" | "ready" | "filed" | "landed" | "done" | "dropped"

type Listed = Exclude<Shown, "dropped">

export const GROUPS: Readonly<Record<Listed, string>> = { "waits on you": "Waits on you", "being built": "Being built", ready: "Ready", filed: "Filed", landed: "Landed, not in your build", done: "Latest done" }

const ORDER: readonly Listed[] = ["waits on you", "being built", "ready", "filed", "landed", "done"]

export const DONE_SHOWN = 10

export type Ticket = { readonly path: string; readonly folder: string; readonly header: Header; readonly order: number | null }

export type Landing = { readonly kind: "none" } | { readonly kind: "in your build" } | { readonly kind: "not in your build"; readonly at: number } | { readonly kind: "unchecked" } | { readonly kind: "unknown" }

export type Seen = { readonly ticket: Ticket; readonly named: number | null; readonly landing: Landing }

type Tone = "plain" | "ok" | "warn" | "waits"

type Placed = { readonly shown: Shown; readonly word: string | null; readonly tone: Tone }

const DAY_MS = 86_400_000

const HOUR_MS = 3_600_000

const MINUTE_MS = 60_000

const timeAgo = (at: number, now: number): string => {
  const ms = Math.max(0, now - at)
  if (ms < HOUR_MS) return `${Math.max(1, Math.floor(ms / MINUTE_MS))} min ago`
  if (ms < DAY_MS) return `${Math.floor(ms / HOUR_MS)} h ago`
  const days = Math.floor(ms / DAY_MS)
  return days === 1 ? "yesterday" : `${days} days ago`
}

const filedWords = (created: string | null, now: number): string => {
  if (created === null) return ""
  const days = Math.floor((now - Date.parse(`${created}T00:00:00Z`)) / DAY_MS)
  if (days < 1) return "filed today"
  return days === 1 ? "filed yesterday" : `filed ${days} days ago`
}

const filedPlace = (read: Read, named: number | null, now: number): Placed => {
  if (read.kind === "unreadable") return { shown: "filed", word: "Its status cannot be read", tone: "warn" }
  if (read.written === "needs-info") return { shown: "filed", word: "Needs facts first", tone: "plain" }
  if (read.written === "in-review" && named !== null) return { shown: "filed", word: `Landed ${timeAgo(named * 1000, now)}, waits to be confirmed`, tone: "ok" }
  if (read.written === "in-review") return { shown: "filed", word: "Built, not landed; the keeper settles it", tone: "plain" }
  return { shown: "filed", word: "Not looked at yet", tone: "plain" }
}

const doneOrLanded = (landing: Landing, now: number): Placed => {
  if (landing.kind === "not in your build") return { shown: "landed", word: `Landed ${timeAgo(landing.at * 1000, now)}`, tone: "ok" }
  if (landing.kind === "unchecked") return { shown: "landed", word: "Landed; your build could not be checked for it", tone: "warn" }
  if (landing.kind === "unknown") return { shown: "landed", word: "Landed; git does not know the commit it names", tone: "warn" }
  return { shown: "done", word: null, tone: "plain" }
}

export const placed = (seen: Seen, now: number): Placed => {
  const read = writtenOf(seen.ticket.header.status)
  if (read.kind === "written" && read.written === "ready-for-human") return { shown: "waits on you", word: "Yours to do", tone: "waits" }
  if (read.kind === "written" && read.written === "ready-for-agent") return { shown: "ready", word: "No Builder on it yet", tone: "plain" }
  if (read.kind === "written" && read.written === "done") return doneOrLanded(seen.landing, now)
  if (read.kind === "written" && read.written === "wontfix") return { shown: "dropped", word: null, tone: "plain" }
  return filedPlace(read, seen.named, now)
}

const DATED = /^(.*)-(\d{4}-\d{2}-\d{2})$/

const inWords = (slug: string): string => {
  const spaced = slug.replaceAll("-", " ")
  return `${spaced.charAt(0).toUpperCase()}${spaced.slice(1)}`
}

export const folderWords = (folder: string): string => {
  const dated = DATED.exec(folder)
  return dated === null ? inWords(folder) : `${inWords(groupIn(dated, 1))} ${groupIn(dated, 2)}`
}

const fileOf = (path: string): string => path.slice(path.lastIndexOf("/") + 1).replace(/\.md$/, "")

const numberOf = (ticket: Ticket): number | null => {
  const byId = ticket.header.id === null ? null : /(\d+)[a-z]?$/.exec(ticket.header.id)
  const found = byId === null ? /^(\d+)/.exec(fileOf(ticket.path)) : byId
  return found === null ? null : Number(groupIn(found, 1))
}

const standInOf = (ticket: Ticket): string => {
  const number = numberOf(ticket)
  const folder = folderWords(ticket.folder)
  return number === null ? `${folder}, ${inWords(fileOf(ticket.path))}` : `${folder} ${number}`
}

const titleOf = (ticket: Ticket): string => (ticket.header.title === null ? inWords(fileOf(ticket.path).replace(/^\d+-/, "")) : ticket.header.title)

const placeOf = (order: number | null): number => (order === null ? Number.MAX_SAFE_INTEGER : order)

const dayOr = (created: string | null, none: string): string => (created === null ? none : created)

const inOrder = (left: Seen, right: Seen): number => {
  const [one, other] = [left.ticket, right.ticket]
  const byOrder = placeOf(one.order) - placeOf(other.order)
  if (byOrder !== 0) return byOrder
  const byAge = dayOr(one.header.created, "9999").localeCompare(dayOr(other.header.created, "9999"))
  return byAge !== 0 ? byAge : one.path.localeCompare(other.path)
}

const newestFirst = (left: Seen, right: Seen): number => dayOr(right.ticket.header.created, "").localeCompare(dayOr(left.ticket.header.created, "")) || left.ticket.path.localeCompare(right.ticket.path)

type Row = { readonly seen: Seen; readonly at: Placed }

type Grouped = { readonly row: Row; readonly shown: Listed }

type Named = { readonly grouped: Grouped; readonly id: string }

const unique = (grouped: readonly Grouped[]): readonly Named[] => {
  const ids = grouped.map(({ row }) => standInOf(row.seen.ticket))
  return grouped.map((one, at) => {
    const id = standInOf(one.row.seen.ticket)
    const count = ids.slice(0, at + 1).filter((other) => other === id).length
    return { grouped: one, id: count === 1 ? id : `${id} (${count})` }
  })
}

export type Linked = (path: string) => string | null

export type Fetch =
  | { readonly kind: "fetched"; readonly good: number; readonly why: null }
  | { readonly kind: "not fetched"; readonly good: number | null; readonly why: string }
  | { readonly kind: "elsewhere" | "refused"; readonly good: null; readonly why: string }

const fetchedAgo = (at: number, now: number): string => (now - at < MINUTE_MS ? "just now" : timeAgo(at, now))

const fetchWords = (fetch: Fetch, now: number): string => {
  if (fetch.kind === "fetched") return `main, fetched ${fetchedAgo(fetch.good, now)}`
  if (fetch.kind === "elsewhere") return `main, not fetched here: ${fetch.why}`
  if (fetch.kind === "refused") return `main, not fetched: ${fetch.why}`
  if (fetch.good === null) return `main could not be fetched: ${fetch.why}`
  return `main could not be fetched; shown as fetched ${fetchedAgo(fetch.good, now)}`
}

const rowsOf = (grouped: readonly Grouped[], now: number, link: Linked): readonly Json[] => {
  return unique(grouped).map(({ grouped: { row, shown }, id }) => ({
    id,
    title: titleOf(row.seen.ticket),
    end: filedWords(row.seen.ticket.header.created, now),
    word: row.at.word,
    tone: row.at.tone,
    press: null,
    also: null,
    address: link(row.seen.ticket.path),
    opens: null,
    asks: null,
    group: GROUPS[shown],
    tags: [],
    progress: null,
  }))
}

const ofShown = (rows: readonly Row[], shown: Shown): readonly Row[] => rows.filter((row) => row.at.shown === shown)

export const boardOf = (seen: readonly Seen[], now: number, link: Linked, fetch: Fetch): Json => {
  const rows = [...seen].sort(inOrder).map((one) => ({ seen: one, at: placed(one, now) }))
  const done = ofShown(rows, "done")
  const latest = [...done].sort((left, right) => newestFirst(left.seen, right.seen)).slice(0, DONE_SHOWN)
  const shownRows = ORDER.flatMap((shown) => (shown === "done" ? latest : ofShown(rows, shown)).map((row) => ({ row, shown })))
  return {
    from: `${fetchWords(fetch, now)} · ${seen.length} tickets · ${done.length} done · ${ofShown(rows, "dropped").length} dropped`,
    groups: ORDER.map((shown) => ({ name: GROUPS[shown], waits: shown === "waits on you" })),
    items: rowsOf(shownRows, now, link),
  }
}
