import { dirname, join } from "node:path"

import type { LaneName } from "./memory"
import { sideOfLane, type SideName } from "./side"

export type SplitSide = SideName
export type SplitFiles = { read: (path: string) => Promise<string | null>; write: (path: string, text: string) => Promise<void> }
/** `from` is the old station's `prs.json`, `to` this station's; `leaseBook` is rewritten only by Fixers. */
export type SplitPaths = { from: string; to: string; leaseBook: string; me: string }
export type SplitOutcome = { kind: "split"; written: readonly string[] } | { kind: "already" } | { kind: "nothing-to-split" }

export const SPLIT_MARKER = "split-from-prs-v1.json"
export class SplitConflict extends Error {}

const FIXERS_WHOLE = ["stacks", "comment-triage", "prepared-pushes", "guided", "handbacks", "to-workers", "handoffs", "ladder", "push-approvals", "bot-rounds", "flake-filings", "dropped-auto-merge", "workflow-scope", "reviewer-rule", "reviewer-asks", "last-read"]
const SWITCH_OF: Readonly<Record<SplitSide, string>> = { fixers: "fixing", reviewers: "reviewing" }

type Json = Record<string, unknown>
type Memory = { sessions?: Record<string, { id?: unknown } | undefined> }
type State = { version?: unknown; switches?: Json; memories?: Record<string, Memory>; engine?: Json & { assignments?: { route: string }[]; receipts?: { route: string }[]; generations?: Record<string, number> } }

const pick = <T>(entries: Record<string, T>, keep: (key: string) => boolean): Record<string, T> => Object.fromEntries(Object.entries(entries).filter(([key]) => keep(key)))
const prOfRoute = (route: string): { pr: string; lane: string } | null => {
  const match = /^pr:(\d+):(.+)$/.exec(route)
  return match === null ? null : { pr: match[1]!, lane: match[2]! }
}

/** Who owns each PR: its author from the last read; else a review lane in its memory goes to Reviewers; else Fixers. */
const ownersOf = (state: State, lastRead: string | null, me: string): ((pr: string) => SplitSide) => {
  const authors = new Map<string, string>()
  const facts = lastRead === null ? [] : ((JSON.parse(lastRead) as { facts?: { number?: unknown; author?: unknown }[] }).facts ?? [])
  for (const fact of facts) if (typeof fact.number === "number" && typeof fact.author === "string") authors.set(String(fact.number), fact.author)
  return (pr) => {
    const author = authors.get(pr)
    if (author !== undefined) return author === me ? "fixers" : "reviewers"
    const lanes = Object.keys(state.memories?.[pr]?.sessions ?? {})
    return lanes.some((lane) => sideOfLane(lane as LaneName) === "reviewers") ? "reviewers" : "fixers"
  }
}

const routeSide = (owner: (pr: string) => SplitSide) => (route: string): SplitSide => {
  const parsed = prOfRoute(route)
  if (parsed === null) return "fixers"
  if (parsed.lane === "cleanup") return owner(parsed.pr)
  return sideOfLane(parsed.lane as LaneName)
}

/** The old station's files, keyed by name, partitioned for one side; a name absent from the answer is not written. Pure. */
export const partitionPrs = (side: SplitSide, sources: Readonly<Record<string, string | null>>, me: string): Record<string, string> => {
  const stateText = sources["prs.json"] ?? null
  if (stateText === null) return {}
  const state = JSON.parse(stateText) as State
  const owner = ownersOf(state, sources["prs.json.last-read.json"] ?? null, me)
  const onSide = routeSide(owner)
  const sessionsOf = new Set(Object.entries(state.memories ?? {}).filter(([pr]) => owner(pr) === side).flatMap(([, memory]) => Object.values(memory.sessions ?? {}).map((session) => String(session?.id))))
  const allSessions = new Set(Object.values(state.memories ?? {}).flatMap((memory) => Object.values(memory.sessions ?? {}).map((session) => String(session?.id))))
  const engine = state.engine ?? {}
  const out: Record<string, string> = {}
  out["prs.json"] = JSON.stringify({
    ...state,
    switches: pick(state.switches ?? {}, (name) => name === SWITCH_OF[side]),
    memories: pick(state.memories ?? {}, (pr) => owner(pr) === side),
    engine: {
      ...engine,
      assignments: (engine.assignments ?? []).filter((entry) => onSide(entry.route) === side),
      receipts: (engine.receipts ?? []).filter((entry) => onSide(entry.route) === side),
      generations: pick(engine.generations ?? {}, (route) => onSide(route) === side),
    },
  })
  const mailbox = sources["prs.reports.json"] ?? null
  if (mailbox !== null) {
    const entries = JSON.parse(mailbox) as { session: string }[]
    out["prs.reports.json"] = JSON.stringify(entries.filter((entry) => (allSessions.has(entry.session) ? sessionsOf.has(entry.session) : side === "fixers")), null, 2)
  }
  const runs = sources["prs.json.run-comments.json"] ?? null
  if (runs !== null) out["prs.json.run-comments.json"] = JSON.stringify((JSON.parse(runs) as { run: { lane: LaneName } }[]).filter((entry) => sideOfLane(entry.run.lane as LaneName) === side))
  if (side === "fixers") for (const name of FIXERS_WHOLE) {
    const text = sources[`prs.json.${name}.json`] ?? null
    if (text !== null) out[`prs.json.${name}.json`] = text
  }
  return out
}

/** The lease book with the old station's holds handed to Fixers. Pure; null when nothing changes. */
export const leaseBookHandedToFixers = (text: string | null): string | null => {
  if (text === null) return null
  const book = JSON.parse(text) as { leases?: { holder?: { kind?: unknown; id?: unknown } | null }[] }
  const held = (book.leases ?? []).some((lease) => lease.holder?.kind === "station" && lease.holder.id === "prs")
  if (!held) return null
  return JSON.stringify({ ...book, leases: (book.leases ?? []).map((lease) => (lease.holder?.kind === "station" && lease.holder.id === "prs" ? { ...lease, holder: { kind: "station", id: "fixers" } } : lease)) })
}

const SOURCE_NAMES = ["prs.json", "prs.reports.json", "prs.json.run-comments.json", ...FIXERS_WHOLE.map((name) => `prs.json.${name}.json`)]

/** Once per station: copies its part of the old station's state, never moving it. A rerun writes the same bytes; a target that differs with no marker refuses by name. */
export const splitFromPrs = async (side: SplitSide, files: SplitFiles, paths: SplitPaths): Promise<SplitOutcome> => {
  const from = dirname(paths.from)
  const to = dirname(paths.to)
  const marker = join(to, SPLIT_MARKER)
  if ((await files.read(marker)) !== null) return { kind: "already" }
  const sources: Record<string, string | null> = {}
  for (const name of SOURCE_NAMES) sources[name] = await files.read(join(from, name))
  const parts = partitionPrs(side, sources, paths.me)
  const targets = Object.entries(parts).map(([name, text]) => ({ path: join(to, name), text }))
  for (const target of targets) {
    const standing = await files.read(target.path)
    if (standing !== null && standing !== target.text) throw new SplitConflict(`${target.path} already holds other state, and ${side} has not split from prs yet: move it aside or delete it, then restart the station.`)
  }
  for (const target of targets) await files.write(target.path, target.text)
  if (side === "fixers") {
    const book = leaseBookHandedToFixers(await files.read(paths.leaseBook))
    if (book !== null) await files.write(paths.leaseBook, book)
  }
  await files.write(marker, JSON.stringify({ version: 1, from: paths.from, files: targets.map((target) => target.path) }))
  return targets.length === 0 ? { kind: "nothing-to-split" } : { kind: "split", written: targets.map((target) => target.path) }
}
