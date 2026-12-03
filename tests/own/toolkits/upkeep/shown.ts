import type { Json } from "tend"

import type { Header } from "./parse"
import { writtenOf, type Read } from "./written"

export type Shown = "waits on you" | "being built" | "ready" | "filed" | "landed" | "done" | "dropped"

type Listed = Exclude<Shown, "dropped">

export const GROUPS: Readonly<Record<Listed, string>> = { "waits on you": "Waits on you", "being built": "Being built", ready: "Ready", filed: "Filed", landed: "Landed, not in your build", done: "Latest done" }

const ORDER: readonly Listed[] = ["waits on you", "being built", "ready", "filed", "landed", "done"]

export const DONE_SHOWN = 10

export type Ticket = { readonly path: string; readonly folder: string; readonly header: Header; readonly order: number | null }

export type Landing = { readonly kind: "none" } | { readonly kind: "in your build" } | { readonly kind: "not in your build"; readonly at: number } | { readonly kind: "unchecked" }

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
  return dated === null ? inWords(folder) : `${inWords(dated[1]!)} ${dated[2]!}`
}

const fileOf = (path: string): string => path.slice(path.lastIndexOf("/") + 1).replace(/\.md$/, "")

const numberOf = (ticket: Ticket): number | null => {
  const found = /(\d+)[a-z]?$/.exec(ticket.header.id ?? "") ?? /^(\d+)/.exec(fileOf(ticket.path))
  return found === null ? null : Number(found[1])
}

const standInOf = (ticket: Ticket): string => {
  const number = numberOf(ticket)
  const folder = folderWords(ticket.folder)
  return number === null ? `${folder}, ${inWords(fileOf(ticket.path))}` : `${folder} ${number}`
}

const titleOf = (ticket: Ticket): string => ticket.header.title ?? inWords(fileOf(ticket.path).replace(/^\d+-/, ""))

const inOrder = (left: Seen, right: Seen): number => {
  const [one, other] = [left.ticket, right.ticket]
  const byOrder = (one.order ?? Number.MAX_SAFE_INTEGER) - (other.order ?? Number.MAX_SAFE_INTEGER)
  if (byOrder !== 0) return byOrder
  const byAge = (one.header.created ?? "9999").localeCompare(other.header.created ?? "9999")
  return byAge !== 0 ? byAge : one.path.localeCompare(other.path)
}

const newestFirst = (left: Seen, right: Seen): number => (right.ticket.header.created ?? "").localeCompare(left.ticket.header.created ?? "") || left.ticket.path.localeCompare(right.ticket.path)

type Row = { readonly seen: Seen; readonly at: Placed }

type Grouped = { readonly row: Row; readonly shown: Listed }

const unique = (ids: readonly string[]): readonly string[] => {
  const counts = new Map<string, number>()
  return ids.map((id) => {
    const count = (counts.get(id) ?? 0) + 1
    counts.set(id, count)
    return count === 1 ? id : `${id} (${count})`
  })
}

export type Linked = (path: string) => string | null

export type Fetch = { readonly kind: "fetched" | "not fetched" | "elsewhere" | "refused"; readonly good: number | null; readonly why: string | null }

const fetchedAgo = (at: number, now: number): string => (now - at < MINUTE_MS ? "just now" : timeAgo(at, now))

const fetchWords = (fetch: Fetch, now: number): string => {
  if (fetch.kind === "fetched" && fetch.good !== null) return `main, fetched ${fetchedAgo(fetch.good, now)}`
  return fetch.good === null ? "main could not be fetched; shown as last fetched before Tend started" : `main could not be fetched; shown as fetched ${fetchedAgo(fetch.good, now)}`
}

const rowsOf = (grouped: readonly Grouped[], now: number, link: Linked): readonly Json[] => {
  const ids = unique(grouped.map(({ row }) => standInOf(row.seen.ticket)))
  return grouped.map(({ row, shown }, at) => ({
    id: ids[at]!,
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
