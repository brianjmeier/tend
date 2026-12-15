import type { Json, TendyId } from "tend"

import { groupIn, type Header } from "./parse"
import type { Asked } from "./asked"
import { waitsOn, type AskSeen } from "./moves"
import { BUILDERS_AT_MOST, TEND_REFUSED_WAIT_HOURS } from "./bounds"
import { firstAt, tendRefused, type Builds, type TendRefused } from "./builds"
import { slotsFullWords } from "./words"
import { workOf, type Held, type Stage, type Standing, type Work } from "./work"
import { writtenOf, type Read } from "./written"

export type Shown = "waits on you" | "being built" | "ready" | "filed" | "landed" | "done" | "dropped"

type Listed = Exclude<Shown, "dropped">

export const GROUPS: Readonly<Record<Listed, string>> = { "waits on you": "Waits on you", "being built": "Being built", ready: "Ready", filed: "Filed", landed: "Landed, not in your build", done: "Latest done" }

const ORDER: readonly Listed[] = ["waits on you", "being built", "ready", "filed", "landed", "done"]

export const DONE_SHOWN = 10

export type Ticket = { readonly path: string; readonly folder: string; readonly header: Header; readonly order: number | null; readonly blob: string; readonly passed: boolean }

export type Landing =
  | { readonly kind: "none" }
  | { readonly kind: "in your build"; readonly commit: string }
  | { readonly kind: "not in your build"; readonly commit: string; readonly at: number }
  | { readonly kind: "unchecked" }

export type Seen = { readonly ticket: Ticket; readonly named: number | null; readonly landing: Landing }

type Tone = "plain" | "ok" | "warn" | "waits"

type Placed = { readonly shown: Shown; readonly word: string | null; readonly tone: Tone; readonly opens: TendyId | null }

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

const forTime = (ms: number): string => {
  if (ms < HOUR_MS) return `${Math.max(1, Math.floor(ms / MINUTE_MS))} min`
  if (ms < DAY_MS) return `${Math.floor(ms / HOUR_MS)} h`
  const days = Math.floor(ms / DAY_MS)
  return days === 1 ? "1 day" : `${days} days`
}

export const buildsWords = (name: string, since: number, now: number): string => `${name} builds it · ${forTime(Math.max(0, now - since))}`

export const BOUND_HELD = {
  reviewers: "Held by Upkeep: two Reviewers were started on its Builder's work and neither gave a verdict; the Builder's branch stands as it was handed in",
  "changes asked": "Held by Upkeep: Reviewers asked for changes three times, and its Builder's branch stands",
} as const

export const heldWords = (held: Held): string => {
  if (held.by === "upkeep") return BOUND_HELD[held.bound]
  return held.earlier ? `Held on an earlier version of the file: ${held.reason}` : `Held: ${held.reason}`
}

export const stageWords = (name: string, since: number, stage: Stage, now: number): string => {
  if (stage.kind === "handed") return `Handed in by ${name}; a Reviewer is starting · round ${stage.round}`
  if (stage.kind === "reviewing") return `${stage.reviewerName} reviews ${name}'s work · round ${stage.round}`
  if (stage.kind === "fixing" && stage.last) return `${stage.reviewerName} asked for changes a third time, the most a Builder gets`
  if (stage.kind === "fixing") return `${name} fixes what ${stage.reviewerName} asked · round ${stage.round}`
  if (stage.kind === "approved") return `Approved by ${stage.reviewerName} · round ${stage.round}`
  return buildsWords(name, since, now)
}

const pausedWords = (name: string, round: number, refused: TendRefused, now: number): string => `Handed in by ${name} · round ${round}; ${tendRefusedWords(refused, now)}`

export const SPENT = "Two Builders ended without landing it"

export const spentWords = (why: string | null): string => (why === null ? SPENT : `${why.charAt(0).toUpperCase()}${why.slice(1)}`)

export const tendRefusedWords = (refused: TendRefused, now: number): string => `Tend would not start a ${refused.whom} ${forTime(Math.max(0, now - refused.at))} ago: ${refused.why.replace(/\.$/, "")}. Upkeep tries again within the hour.`

type Waiting = { readonly word: string; readonly tone: Tone }

const waitingOf = (tendSaid: TendRefused | null, builders: readonly string[], now: number): Waiting | null => {
  if (tendSaid !== null) return { word: tendRefusedWords(tendSaid, now), tone: "warn" }
  return builders.length >= BUILDERS_AT_MOST ? { word: slotsFullWords(builders), tone: "plain" } : null
}

export const tendWaits = (builds: Builds, now: number): TendRefused | null => {
  const refused = tendRefused(builds)
  return refused !== null && now - refused.at < TEND_REFUSED_WAIT_HOURS * HOUR_MS ? refused : null
}

export const BEFORE_THE_PASS = "Marked ready before there was a keeper; the keeper has not read it yet"

export const BUILT_NEXT = "Built next, when a Builder is free"

export const NO_BUILDER = "No Builder on it yet"

const buildingPlace = (work: Extract<Work, { readonly kind: "building" }>, paused: TendRefused | null, now: number): Placed => {
  if (work.stage.kind === "handed" && paused !== null) return { shown: "being built", word: pausedWords(work.name, work.stage.round, paused, now), tone: "warn", opens: work.tendy }
  return { shown: "being built", word: stageWords(work.name, work.since, work.stage, now), tone: "ok", opens: work.tendy }
}

const workPlace = (work: Work, paused: TendRefused | null, now: number): Placed => {
  if (work.kind === "building") return buildingPlace(work, paused, now)
  if (work.kind === "held") return { shown: "filed", word: heldWords(work.held), tone: "warn", opens: null }
  if (work.kind === "spent") return { shown: "filed", word: spentWords(work.why), tone: "warn", opens: null }
  if (work.kind === "before the pass") return { shown: "filed", word: BEFORE_THE_PASS, tone: "plain", opens: null }
  return { shown: "ready", word: NO_BUILDER, tone: "plain", opens: null }
}

const keeperPlace = (read: Read, named: number | null, now: number): Placed => {
  if (read.kind === "unreadable") return { shown: "filed", word: "Its status cannot be read", tone: "warn", opens: null }
  if (read.written === "needs-info") return { shown: "filed", word: "Needs facts first", tone: "plain", opens: null }
  if (read.written === "in-review" && named !== null) return { shown: "filed", word: `Landed ${timeAgo(named * 1000, now)}, waits to be confirmed`, tone: "ok", opens: null }
  if (read.written === "in-review") return { shown: "filed", word: "Built, not landed; the keeper settles it", tone: "plain", opens: null }
  return { shown: "filed", word: "Not looked at yet", tone: "plain", opens: null }
}

const closedPlace = (read: Read, landing: Landing, now: number): Placed => {
  if (read.kind === "written" && read.written === "wontfix") return { shown: "dropped", word: null, tone: "plain", opens: null }
  if (landing.kind === "not in your build") return { shown: "landed", word: `Landed ${timeAgo(landing.at * 1000, now)}`, tone: "ok", opens: null }
  return { shown: "done", word: null, tone: "plain", opens: null }
}

export const placed = (seen: Seen, ask: AskSeen, work: Work, first: number | null, paused: TendRefused | null, now: number): Placed => {
  const read = writtenOf(seen.ticket.header.status)
  const waits = waitsOn(read, ask, work)
  if (waits === "him") return { shown: "waits on you", word: ask === "open" ? "Waits on your answer" : "Yours to do", tone: "waits", opens: null }
  if (waits === "ready") return { shown: "ready", word: first === null ? NO_BUILDER : BUILT_NEXT, tone: "plain", opens: null }
  if (waits === "closed") return closedPlace(read, seen.landing, now)
  if (read.kind === "written" && read.written === "ready-for-agent") return workPlace(work, paused, now)
  return keeperPlace(read, seen.named, now)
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

export const pathTitle = (path: string): string => inWords(fileOf(path).replace(/^\d+-/, ""))

export const titleOf = (ticket: Ticket): string => (ticket.header.title === null ? pathTitle(ticket.path) : ticket.header.title)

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

type Row = { readonly seen: Seen; readonly at: Placed; readonly first: number | null; readonly work: Work }

type Grouped = { readonly row: Row; readonly shown: Listed; readonly pressable: boolean; readonly waiting: Waiting | null }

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

export const FIRST_PRESS = "Build it next"

export const FIRST_ASK_SAYS = "It goes to the front of Ready, and the next Builder free builds it."

export const firstAskWords = (title: string): string => `Build "${title}" next?`

const pressOf = (row: Row, pressable: boolean): Json => (pressable ? { label: FIRST_PRESS, tool: "upkeep.first", input: { ticket: row.seen.ticket.path }, open: [], glyph: "play" } : null)

const rowAsksOf = (row: Row, pressable: boolean): Json => (pressable ? { question: firstAskWords(titleOf(row.seen.ticket)), says: FIRST_ASK_SAYS } : null)

const rowsOf = (grouped: readonly Grouped[], now: number, link: Linked, once: ReadonlySet<string>): readonly Json[] =>
  grouped.map(({ row, shown, pressable, waiting }) => ({
    id: keyOf(row.seen.ticket, once),
    reference: null,
    title: titleOf(row.seen.ticket),
    end: endOf(row.seen.ticket, now),
    word: waiting === null ? row.at.word : waiting.word,
    tone: waiting === null ? row.at.tone : waiting.tone,
    press: pressOf(row, pressable),
    also: null,
    address: row.at.opens === null ? link(row.seen.ticket.path) : null,
    opens: row.at.opens,
    asks: rowAsksOf(row, pressable),
    group: GROUPS[shown],
    tags: [],
    progress: null,
  }))

export const carriedOnce = (tickets: readonly Ticket[]): ReadonlySet<string> => {
  const ids = tickets.flatMap((one) => (one.header.id === null ? [] : [one.header.id]))
  return new Set(ids.filter((id) => ids.indexOf(id) === ids.lastIndexOf(id)))
}

const keyOf = (ticket: Ticket, once: ReadonlySet<string>): string => (ticket.header.id !== null && once.has(ticket.header.id) ? `ticket:${ticket.header.id}` : `path:${ticket.path}`)

const endOf = (ticket: Ticket, now: number): string => [folderWords(ticket.folder), filedWords(ticket.header.created, now)].filter((part) => part !== "").join(" · ")

const ofShown = (rows: readonly Row[], shown: Shown): readonly Row[] => rows.filter((row) => row.at.shown === shown)

export type Worked = (ticket: Ticket) => Work

export const workedOf = (builds: Builds, standing: Standing): Worked => (ticket) => workOf(builds, { path: ticket.path, blob: ticket.blob, passed: ticket.passed }, standing)

const firstThen = (left: Row, right: Row): number => {
  if (left.first !== null && right.first !== null) return right.first - left.first
  if (left.first !== null || right.first !== null) return left.first === null ? 1 : -1
  return inOrder(left.seen, right.seen)
}

const rowsIn = (seen: readonly Seen[], asked: Asked, worked: Worked, builds: Builds, now: number): readonly Row[] =>
  [...seen].sort(inOrder).map((one) => {
    const first = firstAt(builds, one.ticket.path)
    const work = worked(one.ticket)
    const at = placed(one, asked(one.ticket.path), work, first, tendWaits(builds, now), now)
    return { seen: one, at, first: at.shown === "ready" ? first : null, work }
  })

export type BeingBuilt = { readonly path: string; readonly tendy: TendyId; readonly name: string; readonly briefed: string; readonly stage: Stage }

export const beingBuilt = (seen: readonly Seen[], asked: Asked, worked: Worked): readonly BeingBuilt[] =>
  [...seen].sort(inOrder).flatMap((one) => {
    const work = worked(one.ticket)
    const waits = waitsOn(writtenOf(one.ticket.header.status), asked(one.ticket.path), work)
    return work.kind === "building" && waits === "building" ? [{ path: one.ticket.path, tendy: work.tendy, name: work.name, briefed: work.briefed, stage: work.stage }] : []
  })

export const boardReads = (seen: readonly Seen[], asked: Asked, worked: Worked, builds: Builds, now: number, path: string): string | null => {
  const row = rowsIn(seen, asked, worked, builds, now).find((one) => one.seen.ticket.path === path)
  if (row === undefined) return null
  if (row.at.shown === "done" || row.at.shown === "dropped") return row.at.shown
  return row.at.word === null ? GROUPS[row.at.shown] : `${GROUPS[row.at.shown]}, "${row.at.word}"`
}

export const readyInOrder = (seen: readonly Seen[], asked: Asked, worked: Worked, builds: Builds, now: number): readonly Seen[] => [...ofShown(rowsIn(seen, asked, worked, builds, now), "ready")].sort(firstThen).map((row) => row.seen)

export const boardOf = (seen: readonly Seen[], asked: Asked, worked: Worked, builds: Builds, now: number, link: Linked, fetch: Fetch): Json => {
  const rows = rowsIn(seen, asked, worked, builds, now)
  const done = ofShown(rows, "done")
  const latest = [...done].sort((left, right) => newestFirst(left.seen, right.seen)).slice(0, DONE_SHOWN)
  const inGroup = (shown: Listed): readonly Row[] => {
    if (shown === "done") return latest
    return shown === "ready" ? [...ofShown(rows, shown)].sort(firstThen) : ofShown(rows, shown)
  }
  const leads = (row: Row, at: number): boolean => at === 0 && row.first !== null
  const builders = beingBuilt(seen, asked, worked).map((one) => one.name)
  const waiting = waitingOf(tendWaits(builds, now), builders, now)
  const waitingAt = (shown: Listed, at: number): Waiting | null => (shown === "ready" && at === 0 ? waiting : null)
  const shownRows = ORDER.flatMap((shown) => inGroup(shown).map((row, at) => ({ row, shown, pressable: shown === "ready" && !leads(row, at), waiting: waitingAt(shown, at) })))
  return {
    from: `${fetchWords(fetch, now)} · ${seen.length} tickets · ${done.length} done · ${ofShown(rows, "dropped").length} dropped`,
    groups: ORDER.filter((shown) => shown !== "landed" || inGroup(shown).length > 0).map((shown) => ({ name: GROUPS[shown], waits: shown === "waits on you" })),
    items: rowsOf(shownRows, now, link, carriedOnce(seen.map((one) => one.ticket))),
  }
}
