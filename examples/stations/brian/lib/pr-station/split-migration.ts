import { dirname, join } from "node:path"

import type { SessionRef } from "tend"

import type { LaneName } from "./memory"
import { sideOfLane, type SideName } from "./side"

export type SplitSide = SideName
export type SplitFiles = { read: (path: string) => Promise<string | null>; write: (path: string, text: string) => Promise<void> }
/** `from` is the old station's `prs.json`, `to` this station's; `leaseBook` is rewritten only by Fixers. */
export type SplitPaths = { from: string; to: string; leaseBook: string; me: string }

export const SPLIT_MARKER = "split-from-prs-v1.json"
export const LEAD_HANDOVER = "lead-handover.json"
export const FOLDED_REPORTS = "split-folded-reports.json"
export const OLD_MAILBOX = "prs.reports.json"
const OLD_LEAD_SLOT = "prs-lead"
/** Reviewers' assignment ids start this far past the old station's, so the two sides never mint the same id. */
export const REVIEWERS_ASSIGNMENT_OFFSET = 1_000_000_000
export class SplitConflict extends Error {}

const FIXERS_WHOLE = ["stacks", "comment-triage", "prepared-pushes", "guided", "handbacks", "to-workers", "handoffs", "ladder", "push-approvals", "bot-rounds", "flake-filings", "dropped-auto-merge", "workflow-scope", "reviewer-rule", "reviewer-asks", "last-read"]
const SWITCH_OF: Readonly<Record<SplitSide, string>> = { fixers: "fixing", reviewers: "reviewing" }
/** `{version, <key>: [...]}` files other parts of a station may write before its copy runs: merged by each item's id, a standing item kept. */
const LISTS: Readonly<Record<string, { key: string; id: string }>> = {
  "roster.json": { key: "entries", id: "slot" },
  "cleanup.json": { key: "intents", id: "slot" },
  "monitors.json": { key: "monitors", id: "id" },
  "lead-watches.json": { key: "watches", id: "id" },
}

type Json = Record<string, unknown>
type Memory = { sessions?: Record<string, { id?: unknown } | undefined> }
type State = { version?: unknown; switches?: Json; memories?: Record<string, Memory>; engine?: Json & { nextAssignment?: number; assignments?: { route: string }[]; receipts?: { route: string }[]; generations?: Record<string, number> } }
type ListFile = Json & { version?: unknown }
type RosterEntry = { slot: string; sessionId?: string; archived?: boolean; goal?: string; origin?: { kind?: string; stationId?: string } }
type MonitorRecord = { id: string; sessionId: string; pr?: { prs?: unknown } }
type WatchRecord = { id: string; lead: string; subjects?: unknown }
type Filed = { id?: string; session: string; report?: { kind?: unknown } }

const pick = <T>(entries: Record<string, T>, keep: (key: string) => boolean): Record<string, T> => Object.fromEntries(Object.entries(entries).filter(([key]) => keep(key)))
const prOfRoute = (route: string): { pr: string; lane: string } | null => {
  const match = /^pr:(\d+):(.+)$/.exec(route)
  return match === null ? null : { pr: match[1]!, lane: match[2]! }
}

/** Where an old session worked: the PR and lane its memory names, and the side that PR now belongs to. */
export type Placement = { side: SplitSide; pr: number | null; lane: LaneName | null }

/** The one placement rule for everything the old station held. A PR, with its memory and every route of its, goes by
 *  its author in the last read (Brian's to Fixers, others' to Reviewers), else by the lanes it ran (a review lane to
 *  Reviewers), else to Fixers. A session goes where its PR goes; one no memory names goes to Fixers, except that only a
 *  reviewer files `reviewed`. */
export const placementRuleOf = (stateText: string | null, lastReadText: string | null, me: string) => {
  const state = stateText === null ? {} : (JSON.parse(stateText) as State)
  const authors = new Map<string, string>()
  const facts = lastReadText === null ? [] : ((JSON.parse(lastReadText) as { facts?: { number?: unknown; author?: unknown }[] }).facts ?? [])
  for (const fact of facts) if (typeof fact.number === "number" && typeof fact.author === "string") authors.set(String(fact.number), fact.author)
  const routeLanes = new Map<string, Set<string>>()
  for (const route of [...(state.engine?.assignments ?? []).map((entry) => entry.route), ...Object.keys(state.engine?.generations ?? {})]) {
    const parsed = prOfRoute(route)
    if (parsed !== null) routeLanes.set(parsed.pr, (routeLanes.get(parsed.pr) ?? new Set()).add(parsed.lane))
  }
  const ownerOf = (pr: string): SplitSide => {
    const author = authors.get(pr)
    if (author !== undefined) return author === me ? "fixers" : "reviewers"
    const lanes = [...Object.keys(state.memories?.[pr]?.sessions ?? {}), ...(routeLanes.get(pr) ?? [])]
    return lanes.some((lane) => sideOfLane(lane as LaneName) === "reviewers") ? "reviewers" : "fixers"
  }
  const worked = new Map(Object.entries(state.memories ?? {}).flatMap(([pr, memory]) => Object.entries(memory.sessions ?? {}).map(([lane, session]): [string, { pr: string; lane: LaneName }] => [String(session?.id), { pr, lane: lane as LaneName }])).reverse())
  const sessionOf = (sessionId: string): Placement | null => {
    const at = worked.get(sessionId)
    return at === undefined ? null : { side: ownerOf(at.pr), pr: Number(at.pr), lane: at.lane }
  }
  return {
    state,
    ownerOf,
    /** Whether the old station knew this PR at all: its last read or a memory names it. */
    knows: (pr: string): boolean => authors.has(pr) || state.memories?.[pr] !== undefined || routeLanes.has(pr),
    /** Several PRs' side: theirs when they agree, else Fixers. */
    ownerOfAll: (prs: readonly string[]): SplitSide => {
      const sides = new Set(prs.map(ownerOf))
      return sides.size === 1 ? [...sides][0]! : "fixers"
    },
    sessionOf,
    sessionSide: (sessionId: string): SplitSide => sessionOf(sessionId)?.side ?? "fixers",
    reportSide: (entry: Filed): SplitSide => sessionOf(entry.session)?.side ?? (entry.report?.kind === "reviewed" ? "reviewers" : "fixers"),
  }
}

const OLD_STATION = "prs"
/** A session's refs with every desk of the old station pointed at Fixers, which holds Brian's PRs; null when none points there. */
export const retargetedFromPrs = (refs: readonly SessionRef[]): SessionRef[] | null => {
  if (!refs.some((ref) => ref.target?.station === OLD_STATION)) return null
  return refs.map((ref) => (ref.target?.station === OLD_STATION ? { ...ref, target: { ...ref.target, station: "fixers" } } : ref))
}

/** The old lead's session, as its talk-back roster last saw it; null when it never stood. */
const retiredLeadOf = (talkBackText: string | null): string | null => {
  if (talkBackText === null) return null
  const entry = ((JSON.parse(talkBackText) as { entries?: { slot?: unknown; sessionId?: unknown }[] }).entries ?? []).find((each) => each.slot === OLD_LEAD_SLOT)
  return typeof entry?.sessionId === "string" ? entry.sessionId : null
}

const listOf = <T>(text: string | null, key: string): { file: ListFile; items: T[] } | null => {
  if (text === null) return null
  const file = JSON.parse(text) as ListFile
  return { file, items: (file[key] as T[] | undefined) ?? [] }
}
const listText = (file: ListFile, key: string, items: readonly unknown[]): string => JSON.stringify({ ...file, version: file.version ?? 1, [key]: items })
const prsOfMonitor = (record: MonitorRecord): string[] | null => {
  const prs = record.pr?.prs
  return Array.isArray(prs) && prs.every((pr) => typeof pr === "number") ? prs.map(String) : null
}
const subjectsOf = (watch: WatchRecord): string[] => (Array.isArray(watch.subjects) ? watch.subjects.map((subject) => String(subject).replace(/^#/, "")) : [])

/** The old station's files, keyed by name, partitioned for one side; a name absent from the answer is not written. Pure.
 *  The talk-back roster is not carried: its counts and owed replies belong to the old lead's own conversation. */
export const partitionPrs = (side: SplitSide, sources: Readonly<Record<string, string | null>>, me: string): Record<string, string> => {
  const stateText = sources["prs.json"] ?? null
  if (stateText === null) return {}
  const rule = placementRuleOf(stateText, sources["prs.json.last-read.json"] ?? null, me)
  const { state } = rule
  const onSide = (route: string): SplitSide => {
    const parsed = prOfRoute(route)
    return parsed === null ? "fixers" : rule.ownerOf(parsed.pr)
  }
  const engine = state.engine ?? {}
  const out: Record<string, string> = {}
  out["prs.json"] = JSON.stringify({
    ...state,
    switches: pick(state.switches ?? {}, (name) => name === SWITCH_OF[side]),
    memories: pick(state.memories ?? {}, (pr) => rule.ownerOf(pr) === side),
    engine: {
      ...engine,
      ...(side === "reviewers" && typeof engine.nextAssignment === "number" ? { nextAssignment: engine.nextAssignment + REVIEWERS_ASSIGNMENT_OFFSET } : {}),
      assignments: (engine.assignments ?? []).filter((entry) => onSide(entry.route) === side),
      receipts: (engine.receipts ?? []).filter((entry) => onSide(entry.route) === side),
      generations: pick(engine.generations ?? {}, (route) => onSide(route) === side),
    },
  })
  const runs = sources["prs.json.run-comments.json"] ?? null
  const runSide = (run: { pr?: unknown; lane: LaneName }): SplitSide => (typeof run.pr === "number" && rule.knows(String(run.pr)) ? rule.ownerOf(String(run.pr)) : sideOfLane(run.lane))
  if (runs !== null) out["prs.json.run-comments.json"] = JSON.stringify((JSON.parse(runs) as { run: { pr?: unknown; lane: LaneName } }[]).filter((entry) => runSide(entry.run) === side))
  if (side === "fixers") for (const name of FIXERS_WHOLE) {
    const text = sources[`prs.json.${name}.json`] ?? null
    if (text !== null) out[`prs.json.${name}.json`] = text
  }

  const roster = listOf<RosterEntry>(sources["roster.json"] ?? null, "entries")
  if (roster !== null) {
    const sideOfEntry = (entry: RosterEntry): SplitSide => {
      if (entry.sessionId !== undefined) return rule.sessionSide(entry.sessionId)
      const pr = /PR #(\d+)/.exec(entry.goal ?? "")?.[1]
      return pr === undefined ? "fixers" : rule.ownerOf(pr)
    }
    const live = roster.items.filter((entry) => entry.archived !== true && sideOfEntry(entry) === side)
    out["roster.json"] = listText(roster.file, "entries", live.map((entry) => (entry.origin?.kind === "station" && entry.origin.stationId === "prs" ? { ...entry, origin: { ...entry.origin, stationId: side } } : entry)))
  }
  const cleanup = sources["cleanup.json"] ?? null
  if (cleanup !== null && side === "fixers") out["cleanup.json"] = cleanup

  const lead = retiredLeadOf(sources["lead-talk-back.json"] ?? null)
  let carriesLead = side === "fixers" && lead !== null
  const monitors = listOf<MonitorRecord>(sources["monitors.json"] ?? null, "monitors")
  if (monitors !== null) {
    const sideOfMonitor = (record: MonitorRecord): SplitSide => {
      if (record.sessionId !== lead) return rule.sessionSide(record.sessionId)
      const prs = prsOfMonitor(record)
      return prs === null ? "fixers" : rule.ownerOfAll(prs)
    }
    const mine = monitors.items.filter((record) => sideOfMonitor(record) === side)
    carriesLead ||= mine.some((record) => record.sessionId === lead)
    out["monitors.json"] = listText(monitors.file, "monitors", mine)
  }
  const watches = listOf<WatchRecord>(sources["lead-watches.json"] ?? null, "watches")
  if (watches !== null) {
    const mine = watches.items.filter((watch) => rule.ownerOfAll(subjectsOf(watch)) === side)
    carriesLead ||= mine.some((watch) => watch.lead === lead)
    out["lead-watches.json"] = listText(watches.file, "watches", mine)
  }
  if (carriesLead) out[LEAD_HANDOVER] = JSON.stringify({ version: 1, from: lead })
  return out
}

type Setters = { leases: readonly { rules?: { rules?: readonly { setBy?: unknown }[] }; gates?: readonly { setBy?: unknown }[] }[] }

/** Every rule and gate one setter set, set by another instead. Pure. */
export const withSetterRebound = <B extends Setters>(book: B, from: string, to: string): B => {
  const rebound = <T extends { setBy?: unknown }>(each: T): T => (each.setBy === from ? { ...each, setBy: to } : each)
  return { ...book, leases: book.leases.map((lease) => ({ ...lease, ...(lease.rules?.rules === undefined ? {} : { rules: { ...lease.rules, rules: lease.rules.rules.map(rebound) } }), ...(lease.gates === undefined ? {} : { gates: lease.gates.map(rebound) }) })) }
}

type OldLease = Setters["leases"][number] & { holder?: { kind?: unknown; id?: unknown } | null }
const isOldStationHold = (lease: OldLease): boolean => lease.holder?.kind === "station" && lease.holder.id === "prs"

/** The lease book with the old station's holds, and the rules and gates it set, handed to Fixers. Pure; null when nothing changes. */
export const leaseBookHandedToFixers = (text: string | null): string | null => {
  if (text === null) return null
  const book = JSON.parse(text) as Json & { leases?: OldLease[] }
  const leases = book.leases ?? []
  const handed = withSetterRebound({ ...book, leases: leases.map((lease) => (isOldStationHold(lease) ? { ...lease, holder: { kind: "station", id: "fixers" } } : lease)) }, "prs", "fixers")
  const next = JSON.stringify(handed)
  return next === JSON.stringify({ ...book, leases }) ? null : next
}

const SOURCE_NAMES = ["prs.json", "prs.json.run-comments.json", ...FIXERS_WHOLE.map((name) => `prs.json.${name}.json`), ...Object.keys(LISTS), "lead-talk-back.json"]

/** A list that already stands keeps every item it holds, and gains the copied items it lacks; null when the file is not a list. */
const mergedList = (name: string, standing: string, copied: string): string | null => {
  const list = LISTS[name]
  if (list === undefined) return null
  const held = listOf<Json>(standing, list.key)!
  const ids = new Set(held.items.map((item) => item[list.id]))
  return listText(held.file, list.key, [...held.items, ...listOf<Json>(copied, list.key)!.items.filter((item) => !ids.has(item[list.id]))])
}

export type SplitOutcome = { kind: "already" } | { kind: "copied"; files: string[] }

/** Once per station: copies its part of the old station's state, never changing it. A rerun writes the same bytes; a
 *  list another part of the station wrote first is merged; any other target that differs with no marker refuses by
 *  name. On every boot, Fixers also takes the old station's name off the lease book, since a rollback writes it again. */
export const splitFromPrs = async (side: SplitSide, files: SplitFiles, paths: SplitPaths): Promise<SplitOutcome> => {
  const marker = join(dirname(paths.to), SPLIT_MARKER)
  const isCopied = (await files.read(marker)) !== null
  const targets = isCopied ? [] : await targetsOf(side, files, paths)
  for (const target of targets) await files.write(target.path, target.text)
  if (side === "fixers") {
    const book = leaseBookHandedToFixers(await files.read(paths.leaseBook))
    if (book !== null) await files.write(paths.leaseBook, book)
  }
  if (isCopied) return { kind: "already" }
  await files.write(marker, JSON.stringify({ version: 1, from: paths.from, files: targets.map((target) => target.path) }))
  return { kind: "copied", files: targets.map((target) => target.path) }
}

const targetsOf = async (side: SplitSide, files: SplitFiles, paths: SplitPaths): Promise<{ path: string; text: string }[]> => {
  const from = dirname(paths.from)
  const sources: Record<string, string | null> = {}
  for (const name of SOURCE_NAMES) sources[name] = await files.read(join(from, name))
  const targets: { path: string; text: string }[] = []
  for (const [name, text] of Object.entries(partitionPrs(side, sources, paths.me))) {
    const path = join(dirname(paths.to), name)
    const standing = await files.read(path)
    const merged = standing === null || standing === text ? text : mergedList(name, standing, text)
    if (merged === null) throw new SplitConflict(`${path} already holds other state, and ${side} has not split from prs yet: move it aside or delete it, then restart the station.`)
    targets.push({ path, text: merged })
  }
  return targets
}

/** What the copy wrote, as the station's log says it. */
export const splitLine = (side: SplitSide, outcome: SplitOutcome): string =>
  outcome.kind === "already" ? `${side} split from prs already; wrote nothing.` : `${side} split from prs: wrote ${outcome.files.length === 0 ? "nothing to copy" : outcome.files.join(", ")}.`

/** Each pass: the reports the retired station queued in its own mailbox before it was removed, filed into this side's mailbox once each.
 *  The old mailbox is only read; which entries this side took is its own ledger. Answers how many it filed. */
export const foldRetiredReports = async (side: SplitSide, files: SplitFiles, paths: SplitPaths, file: (session: string, report: unknown) => Promise<void>): Promise<number> => {
  const from = dirname(paths.from)
  const mailbox = await files.read(join(from, OLD_MAILBOX))
  if (mailbox === null) return 0
  const ledgerPath = join(dirname(paths.to), FOLDED_REPORTS)
  const keyOf = (entry: Filed) => entry.id ?? JSON.stringify(entry)
  const ledger = await files.read(ledgerPath)
  const taken = new Set<string>(ledger === null ? [] : (JSON.parse(ledger) as { taken: string[] }).taken)
  const fresh = (JSON.parse(mailbox) as Filed[]).filter((entry) => !taken.has(keyOf(entry)))
  if (fresh.length === 0) return 0
  const rule = placementRuleOf(await files.read(paths.from), await files.read(join(from, "prs.json.last-read.json")), paths.me)
  let filed = 0
  for (const entry of fresh) {
    if (rule.reportSide(entry) === side) {
      await file(entry.session, entry.report)
      filed += 1
    }
    taken.add(keyOf(entry))
    await files.write(ledgerPath, JSON.stringify({ version: 1, taken: [...taken] }))
  }
  return filed
}

export type HandoverSeams = {
  files: SplitFiles
  /** This station's state directory. */
  dir: string
  /** The lead standing now, or one opened to own what it takes over. */
  lead: () => Promise<string>
  rebindMonitors: (from: string, to: string) => Promise<void>
  /** The rules and gates the old lead set; null on Reviewers, which keeps none. */
  rebindSetters: ((from: string, to: string) => Promise<void>) | null
}

/** Once the copy carried the old lead's monitors, watches or rules over, this station's lead takes them. Answers the
 *  lead's session on the pass it took them, null once there is nothing left to take. */
export const takeOverRetiredLead = async (seams: HandoverSeams): Promise<string | null> => {
  const path = join(seams.dir, LEAD_HANDOVER)
  const text = await seams.files.read(path)
  if (text === null) return null
  const handover = JSON.parse(text) as { version: 1; from: string; to?: string }
  if (handover.to !== undefined) return null
  const lead = await seams.lead()
  await seams.rebindMonitors(handover.from, lead)
  const watchesPath = join(seams.dir, "lead-watches.json")
  const watches = listOf<WatchRecord>(await seams.files.read(watchesPath), "watches")
  if (watches !== null && watches.items.some((watch) => watch.lead === handover.from)) await seams.files.write(watchesPath, listText(watches.file, "watches", watches.items.map((watch) => (watch.lead === handover.from ? { ...watch, lead } : watch))))
  if (seams.rebindSetters !== null) await seams.rebindSetters(handover.from, lead)
  await seams.files.write(path, JSON.stringify({ ...handover, to: lead }))
  return lead
}

/** The monitors one session held, held by another instead; slot-owned ones follow their slot. Pure. */
export const monitorsRebound = <M extends { sessionId: string; slot?: string }>(records: readonly M[], from: string, to: string): M[] =>
  records.map((record) => (record.slot === undefined && record.sessionId === from ? { ...record, sessionId: to } : record))
