/** Day's report record and clock decisions. A sweep supplies the recap and
 * proposed changes; this module makes no claim from a Worker's state and
 * never writes to Backlog. */
import { boundedProse } from "./lib/durable-file"
import { boundedLine, isRecord, isTimestamp } from "./lib/decode"
import type { DayWorkerFeed, DayWorkerLifecycleFact } from "./lib/day-worker-feed"
import type { Items } from "./lib/published-items"
import { isPlanningDay, writtenOf, type Instant, type PlanningClock, type PlanningDay } from "./time"

export type ReportTrigger = "wrap-up" | "morning" | "standup" | "on-demand"
export type ReportSignal =
  | { kind: "wrap-up" }
  | { kind: "morning"; opening: boolean }
  | { kind: "standup"; occurrence: { id: string; title: string; start: Instant } }
  | { kind: "on-demand"; requestId: string }

export type ProposedBacklogChange =
  | { id: string; kind: "status" | "estimate"; itemId: string; value: string; reason: string }
  | { id: string; kind: "close"; itemId: string; reason: string }
  | { id: string; kind: "comment"; itemId: string; body: string; reason: string }

export type ReportSources = {
  workerFeed: { status: DayWorkerFeed["status"]; at: number | null }
  backlog: { source: string; publishedAt: Instant }
}
export type ReportInputs = ReportSources & { workers: readonly DayWorkerLifecycleFact[]; items: Items }
/** `lastNight` is Night's own record, listed by Day for the morning report (slice 8); the recap stays the sweep's words. */
export type ReportContent = { recap: string; changes: readonly ProposedBacklogChange[]; inputs: ReportInputs; lastNight?: readonly string[] }

export type ReportRun = {
  key: string
  day: PlanningDay
  trigger: ReportTrigger
  draftId: string
  requestedAt: Instant
  status: "claimed" | "finished"
  sweepSessionId: string | null
  finishedAt?: Instant
}
export type ReportDraft = {
  id: string
  day: PlanningDay
  revision: number
  createdAt: Instant
  updatedAt: Instant
  latestRunKey: string
  sweepSessionId: string | null
  recap: string
  sources: ReportSources
  changes: ProposedBacklogChange[]
  lastNight?: string[]
}
export type ReportBook = { runs: ReportRun[]; drafts: ReportDraft[] }
export const EMPTY_REPORT_BOOK: ReportBook = { runs: [], drafts: [] }

export type ReportClaim =
  | { kind: "wait"; book: ReportBook; until?: Instant; run?: undefined }
  | { kind: "start" | "resume" | "done"; book: ReportBook; run: ReportRun }

const TEN_MINUTES = 10 * 60_000
const MAX_RUNS = 10_000
const MAX_DRAFTS = 10_000
const MAX_CHANGES = 100
const ID_LIMIT = 200

const reportId = (id: string): string => {
  if (!boundedLine(id, ID_LIMIT)) throw new Error("A report run needs a bounded id.")
  return id
}

/** Source timestamps travel with the draft; stale Workers yield no current
 * roster facts for a sweep, though their last publication remains visible. */
export const reportInputsOf = (feed: DayWorkerFeed, items: Items): ReportInputs => ({
  workerFeed: { status: feed.status, at: feed.at },
  backlog: { source: items.source, publishedAt: items.publishedAt },
  workers: feed.status === "fresh" ? feed.workers : [],
  items,
})

export const isStandupTitle = (title: string): boolean => /\bstand[\s-]?up\b/i.test(title)

type Due = { trigger: ReportTrigger; day: PlanningDay; key: string }
type Waiting = { until?: Instant }

const dueReport = (clock: PlanningClock, now: Instant, signal: ReportSignal): Due | Waiting => {
  const day = clock.dayOf(now)
  if (signal.kind === "wrap-up") return { trigger: "wrap-up", day, key: `wrap-up:${day}` }
  if (signal.kind === "on-demand") return { trigger: "on-demand", day, key: `on-demand:${day}:${reportId(signal.requestId)}` }
  if (signal.kind === "morning") {
    const due = clock.timerAt(day, "08:00")
    return signal.opening || now >= due ? { trigger: "morning", day, key: `morning:${day}` } : { until: due }
  }
  const { id, title, start } = signal.occurrence
  if (!isStandupTitle(title) || !Number.isFinite(start) || now >= start) return {}
  if (now < start - TEN_MINUTES) return { until: start - TEN_MINUTES }
  const meetingDay = clock.dayOf(start)
  return { trigger: "standup", day: meetingDay, key: `standup:${meetingDay}:${reportId(id)}` }
}

const previousDayOf = (clock: PlanningClock, day: PlanningDay): PlanningDay =>
  clock.dayOf(clock.boundsOf(day).start - 1)

const draftIdFor = (book: ReportBook, clock: PlanningClock, due: Due): string => {
  if (due.trigger !== "morning") return due.key
  const evening = `wrap-up:${previousDayOf(clock, due.day)}`
  return book.drafts.some((draft) => draft.id === evening) ? evening : due.key
}

/** Claim before a sweep starts. A claimed key is resumed with the same
 * sweep session; a finished key cannot make a second draft after restart. */
export const claimReport = (book: ReportBook, clock: PlanningClock, now: Instant, signal: ReportSignal): ReportClaim => {
  if (signal.kind === "morning") {
    const earlier = book.runs.find((run) => run.key === `morning:${clock.dayOf(now)}`)
    if (earlier !== undefined) return { kind: earlier.status === "finished" ? "done" : "resume", book, run: earlier }
  }
  const due = dueReport(clock, now, signal)
  if (!("key" in due)) return { kind: "wait", book, ...("until" in due ? { until: due.until } : {}) }
  const existing = book.runs.find((run) => run.key === due.key)
  if (existing !== undefined) return { kind: existing.status === "finished" ? "done" : "resume", book, run: existing }
  if (book.runs.length >= MAX_RUNS) throw new Error("Day's report run ledger is full.")
  const run: ReportRun = { key: due.key, day: due.day, trigger: due.trigger, draftId: draftIdFor(book, clock, due), requestedAt: now, status: "claimed", sweepSessionId: null }
  return { kind: "start", book: { ...book, runs: [...book.runs, run] }, run }
}

/** Resume a durable claim even after its trigger day or meeting has passed. */
export const resumeReport = (book: ReportBook, key: string): ReportClaim => {
  const run = book.runs.find((entry) => entry.key === key)
  return run === undefined ? { kind: "wait", book } : { kind: run.status === "finished" ? "done" : "resume", book, run }
}

/** A sweep belongs to one durable claim, so retrying a claim cannot attach a
 * second chat to the same report. */
export const withSweepSession = (book: ReportBook, key: string, sessionId: string): ReportBook => {
  reportId(sessionId)
  const run = book.runs.find((entry) => entry.key === key)
  if (run === undefined) throw new Error(`No report run ${key}.`)
  if (run.sweepSessionId === sessionId) return book
  if (run.sweepSessionId !== null) throw new Error(`Report ${key} already owns ${run.sweepSessionId}.`)
  return { ...book, runs: book.runs.map((entry) => entry.key === key ? { ...entry, sweepSessionId: sessionId } : entry) }
}

const knownTicketIds = (items: Items): Set<string> => new Set(items.items.flatMap((item) =>
  item.kind === "project" ? item.tickets.map((ticket) => ticket.id) : [item.id]))

const checkedChange = (change: ProposedBacklogChange, tickets: ReadonlySet<string>): ProposedBacklogChange => {
  reportId(change.id)
  reportId(change.itemId)
  if (!tickets.has(change.itemId)) throw new Error(`Ticket ${change.itemId} is not in Backlog's published items.`)
  const reason = boundedProse(change.reason, "ticket change reason", 2_000)
  if (change.kind === "close") return { ...change, reason }
  if (change.kind === "comment") return { ...change, reason, body: boundedProse(change.body, "ticket comment", 4_000) }
  return { ...change, reason, value: boundedProse(change.value, "ticket change value", 200) }
}

const checkedChanges = (changes: readonly ProposedBacklogChange[], items: Items, retained: ReadonlySet<string> = new Set()): ProposedBacklogChange[] => {
  if (changes.length > MAX_CHANGES) throw new Error("A report has too many proposed ticket changes.")
  const tickets = knownTicketIds(items)
  for (const id of retained) tickets.add(id)
  const checked = changes.map((change) => checkedChange(change, tickets))
  if (new Set(checked.map((change) => change.id)).size !== checked.length) throw new Error("A report repeats a proposed change id.")
  return checked
}

const draftFrom = (run: ReportRun, previous: ReportDraft | undefined, at: Instant, content: ReportContent): ReportDraft => ({
  id: run.draftId,
  day: previous?.day ?? run.day,
  revision: (previous?.revision ?? 0) + 1,
  createdAt: previous?.createdAt ?? at,
  updatedAt: at,
  latestRunKey: run.key,
  sweepSessionId: run.sweepSessionId,
  recap: boundedProse(content.recap, "report recap", 16_000),
  sources: { workerFeed: content.inputs.workerFeed, backlog: content.inputs.backlog },
  changes: checkedChanges(content.changes, content.inputs.items),
  ...lastNightOf(content.lastNight ?? previous?.lastNight ?? []),
})

const LAST_NIGHT_AT_MOST = 200

const lastNightOf = (lines: readonly string[]): { lastNight?: string[] } => (lines.length === 0 ? {} : { lastNight: lines.slice(0, LAST_NIGHT_AT_MOST).map((line) => boundedProse(line, "last night line", 2_000)) })

/** Accept externally supplied words and proposals as one draft revision. It
 * records them for review; applying anything is a separate Backlog action. */
export const finishReport = (book: ReportBook, key: string, at: Instant, content: ReportContent): { book: ReportBook; draft: ReportDraft } => {
  const run = book.runs.find((entry) => entry.key === key)
  if (run === undefined) throw new Error(`No report run ${key}.`)
  const previous = book.drafts.find((draft) => draft.id === run.draftId)
  if (run.status === "finished") {
    if (previous === undefined) throw new Error(`Finished report ${key} has no draft.`)
    return { book, draft: previous }
  }
  if (previous === undefined && book.drafts.length >= MAX_DRAFTS) throw new Error("Day's report drafts are full.")
  const draft = draftFrom(run, previous, at, content)
  const drafts = previous === undefined ? [...book.drafts, draft] : book.drafts.map((entry) => entry.id === draft.id ? draft : entry)
  const runs = book.runs.map((entry) => entry.key === key ? { ...entry, status: "finished" as const, finishedAt: at } : entry)
  return { book: { runs, drafts }, draft }
}

/** Brian's edits change only the proposed draft. They never call Backlog. */
export const editReportDraft = (book: ReportBook, id: string, expectedRevision: number, at: Instant, content: Pick<ReportContent, "recap" | "changes" | "inputs">): ReportBook => {
  const previous = book.drafts.find((draft) => draft.id === id)
  if (previous === undefined) throw new Error(`No report draft ${id}.`)
  if (previous.revision !== expectedRevision) throw new Error("This report changed since you opened it. Your edits are still here; reload the latest report before saving.")
  const recap = boundedProse(content.recap, "report recap", 16_000)
  const changes = checkedChanges(content.changes, content.inputs.items, new Set(previous.changes.map((change) => change.itemId)))
  const draft: ReportDraft = { ...previous, revision: previous.revision + 1, updatedAt: at, recap, changes,
    sources: { workerFeed: content.inputs.workerFeed, backlog: content.inputs.backlog } }
  return { ...book, drafts: book.drafts.map((entry) => entry.id === id ? draft : entry) }
}

const writtenRun = (run: ReportRun) => ({
  ...run, requestedAt: writtenOf(run.requestedAt),
  ...(run.finishedAt === undefined ? {} : { finishedAt: writtenOf(run.finishedAt) }),
})
const writtenDraft = (draft: ReportDraft) => ({
  ...draft, createdAt: writtenOf(draft.createdAt), updatedAt: writtenOf(draft.updatedAt),
  sources: { ...draft.sources, backlog: { ...draft.sources.backlog, publishedAt: writtenOf(draft.sources.backlog.publishedAt) } },
})

export const encodeReportBook = (book: ReportBook): unknown => ({ version: 1, runs: book.runs.map(writtenRun), drafts: book.drafts.map(writtenDraft) })

const readRun = (value: unknown): ReportRun => {
  if (!isRecord(value) || !boundedLine(value.key, ID_LIMIT * 3) || !isPlanningDay(value.day) ||
      !["wrap-up", "morning", "standup", "on-demand"].includes(String(value.trigger)) ||
      !boundedLine(value.draftId, ID_LIMIT * 3) || !isTimestamp(value.requestedAt) ||
      !(value.status === "claimed" || value.status === "finished") ||
      !(value.sweepSessionId === null || boundedLine(value.sweepSessionId, ID_LIMIT)) ||
      !(value.finishedAt === undefined || isTimestamp(value.finishedAt)) ||
      (value.status === "finished") !== (value.finishedAt !== undefined)) throw new Error("A Day report run is malformed.")
  return {
    key: value.key, day: value.day, trigger: value.trigger as ReportTrigger,
    draftId: value.draftId, requestedAt: Date.parse(value.requestedAt),
    status: value.status, sweepSessionId: value.sweepSessionId as string | null,
    ...(value.finishedAt === undefined ? {} : { finishedAt: Date.parse(value.finishedAt as string) }),
  }
}

const readSources = (value: unknown): ReportSources => {
  if (!isRecord(value) || !isRecord(value.workerFeed) || !isRecord(value.backlog) ||
      !["missing", "fresh", "stale"].includes(String(value.workerFeed.status)) ||
      !(value.workerFeed.at === null || typeof value.workerFeed.at === "number" && Number.isFinite(value.workerFeed.at)) ||
      typeof value.backlog.source !== "string" || !isTimestamp(value.backlog.publishedAt)) throw new Error("A Day report source is malformed.")
  return {
    workerFeed: { status: value.workerFeed.status as DayWorkerFeed["status"], at: value.workerFeed.at as number | null },
    backlog: { source: value.backlog.source, publishedAt: Date.parse(value.backlog.publishedAt) },
  }
}

const readChange = (value: unknown): ProposedBacklogChange => {
  if (!isRecord(value) || !boundedLine(value.id, ID_LIMIT) || !boundedLine(value.itemId, ID_LIMIT) ||
      typeof value.reason !== "string" || value.reason.length > 2_000) throw new Error("A proposed Backlog change is malformed.")
  const base = { id: value.id, itemId: value.itemId, reason: value.reason }
  if (value.kind === "close") return { ...base, kind: "close" }
  if (value.kind === "comment" && typeof value.body === "string" && value.body.length <= 4_000) return { ...base, kind: "comment", body: value.body }
  if ((value.kind === "status" || value.kind === "estimate") && typeof value.value === "string" && value.value.length <= 200) return { ...base, kind: value.kind, value: value.value }
  throw new Error("A proposed Backlog change is malformed.")
}

/** Action input has one JSON object shape; this parser restores the exact
 * proposed-change union before the draft validator checks published tickets. */
export const proposedChangesOf = (value: unknown): ProposedBacklogChange[] => {
  if (!Array.isArray(value) || value.length > MAX_CHANGES) throw new Error("A report has too many proposed ticket changes.")
  return value.map(readChange)
}

const readLastNight = (value: unknown): { lastNight?: string[] } => {
  if (value === undefined) return {}
  if (!Array.isArray(value) || value.length > LAST_NIGHT_AT_MOST || !value.every((line) => typeof line === "string" && line.length <= 2_000)) throw new Error("A Day report's last night is malformed.")
  return { lastNight: [...value] as string[] }
}

const readDraft = (value: unknown): ReportDraft => {
  if (!isRecord(value) || !boundedLine(value.id, ID_LIMIT * 3) || !isPlanningDay(value.day) ||
      !Number.isSafeInteger(value.revision) || (value.revision as number) < 1 ||
      !isTimestamp(value.createdAt) || !isTimestamp(value.updatedAt) ||
      !boundedLine(value.latestRunKey, ID_LIMIT * 3) ||
      !(value.sweepSessionId === null || boundedLine(value.sweepSessionId, ID_LIMIT)) ||
      typeof value.recap !== "string" || value.recap.length < 1 || value.recap.length > 16_000 ||
      !Array.isArray(value.changes) || value.changes.length > MAX_CHANGES) throw new Error("A Day report draft is malformed.")
  return {
    id: value.id, day: value.day, revision: value.revision as number,
    createdAt: Date.parse(value.createdAt), updatedAt: Date.parse(value.updatedAt),
    latestRunKey: value.latestRunKey, sweepSessionId: value.sweepSessionId as string | null,
    recap: value.recap, sources: readSources(value.sources), changes: value.changes.map(readChange),
    ...readLastNight(value.lastNight),
  }
}

export const decodeReportBook = (value: unknown): ReportBook => {
  if (!isRecord(value) || value.version !== 1 || !Array.isArray(value.runs) || !Array.isArray(value.drafts) ||
      value.runs.length > MAX_RUNS || value.drafts.length > MAX_DRAFTS) throw new Error("Day's report book is malformed.")
  const runs = value.runs.map(readRun)
  const drafts = value.drafts.map(readDraft)
  if (new Set(runs.map((run) => run.key)).size !== runs.length || new Set(drafts.map((draft) => draft.id)).size !== drafts.length) throw new Error("Day's report book repeats a key.")
  const finished = new Map(runs.filter((run) => run.status === "finished").map((run) => [run.key, run]))
  if (runs.some((run) => run.status === "finished" && !drafts.some((draft) => draft.id === run.draftId))) throw new Error("A finished report is without its draft.")
  if (drafts.some((draft) => finished.get(draft.latestRunKey)?.draftId !== draft.id)) throw new Error("A report draft has no finished run.")
  return { runs, drafts }
}
