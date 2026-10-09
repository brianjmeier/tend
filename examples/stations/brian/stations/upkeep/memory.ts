import { isInstant, isRecord, isString, isStringArray } from "./lib/decode"
import type { LogGroupListing, Report, ReportListing } from "tend"

export type Phase = "speccing" | "ready" | "building" | "installing" | "done" | "dismissed"
export type Size = "reload" | "install"

export type Spec = { problem: string; cause: string; change: string; tests: string; size: Size }

export type Origin =
  | { kind: "report"; machine: string; number: number }
  | { kind: "you"; at: number; page: string | null }

export type AgentPick = { program: string; model: string }

export type Agents = { uplifters: readonly AgentPick[]; watcher: AgentPick }

export const DEFAULT_AGENTS: Agents = {
  uplifters: [{ program: "claude-code", model: "claude-opus-5-5" }, { program: "pi", model: "openai-codex/gpt-6.1-sol" }],
  watcher: { program: "pi", model: "openai-codex/gpt-6-luna" },
}

export const pickId = (pick: AgentPick): string => `${pick.program}:${pick.model}`
export const isLiteLLM = (pick: AgentPick): boolean => pick.model.startsWith("litellm/")

export type Outcome =
  | { kind: "open" }
  | { kind: "dismissed"; by: "uplifter" | "you"; reason: string }
  | { kind: "landed"; commit: string; size: Size }

export type Case = {
  id: string
  origin: Origin
  title: string
  phase: Phase
  uplifter: string | null
  spec: Spec | null
  outcome: Outcome
  filings: number
  told: readonly string[]
}

export type Watcher = {
  on: boolean
  session: string | null
  seen: readonly string[]
  lastPassAt: number | null
  filtered: number
  sent: number
}

export type State = { next: number; cases: readonly Case[]; watcher: Watcher; agents: Agents }

export const EMPTY_STATE: State = {
  next: 1,
  cases: [],
  watcher: { on: true, session: null, seen: [], lastPassAt: null, filtered: 0, sent: 0 },
  agents: DEFAULT_AGENTS,
}

export const WATCH_EVERY_MS = 5 * 60 * 1000

const reportKey = (machine: string, number: number): string => `${machine}#${number}`
const originKey = (origin: Origin): string | null => origin.kind === "report" ? reportKey(origin.machine, origin.number) : null

export const reportsOf = (listing: ReportListing): readonly Report[] => listing.hosts.flatMap((host) => host.reports)

export const reportOfCase = (listing: ReportListing, held: Case): Report | null => {
  if (held.origin.kind !== "report") return null
  const { machine, number } = held.origin
  return reportsOf(listing).find((report) => report.machine === machine && report.number === number) ?? null
}

const isClosed = (phase: Phase): boolean => phase === "done" || phase === "dismissed"

const replaced = (state: State, next: Case): State => ({ ...state, cases: state.cases.map((held) => held.id === next.id ? next : held) })

export const caseNamed = (state: State, id: string): Case => {
  const found = state.cases.find((held) => held.id === id)
  if (found === undefined) throw new Error(`No report ${id} is in Upkeep.`)
  return found
}

export const caseOfUplifter = (state: State, sessionId: string): Case => {
  const found = state.cases.find((held) => held.uplifter === sessionId)
  if (found === undefined) throw new Error("No report in Upkeep belongs to this session.")
  return found
}

export type Arrivals = { state: State; reopened: readonly Case[]; joinedDismissed: readonly Case[] }

export const withReports = (state: State, listing: ReportListing): Arrivals => {
  const known = new Map(state.cases.flatMap((held) => {
    const key = originKey(held.origin)
    return key === null ? [] : [[key, held] as const]
  }))
  const reopened: Case[] = []
  const joinedDismissed: Case[] = []
  let next = state.next
  let cases = [...state.cases]
  for (const report of reportsOf(listing)) {
    const held = known.get(reportKey(report.machine, report.number))
    if (held === undefined) {
      const opened: Case = { id: `R-${next}`, origin: { kind: "report", machine: report.machine, number: report.number }, title: report.title,
        phase: "speccing", uplifter: null, spec: null, outcome: { kind: "open" }, filings: report.count, told: [] }
      next += 1
      cases = [...cases, opened]
    } else if (report.count > held.filings) {
      const joined: Case = held.phase === "done"
        ? { ...held, phase: "speccing", spec: null, outcome: { kind: "open" }, filings: report.count, told: [] }
        : { ...held, filings: report.count }
      if (held.phase === "done") reopened.push(joined)
      if (held.phase === "dismissed") joinedDismissed.push(joined)
      cases = cases.map((candidate) => candidate.id === held.id ? joined : candidate)
    }
  }
  return { state: { ...state, next, cases }, reopened, joinedDismissed }
}

export const needsUplifter = (held: Case): boolean => held.phase === "speccing" && held.uplifter === null

export const roleOf = (phase: Phase): "spec" | "build" => phase === "building" || phase === "installing" ? "build" : "spec"

export const uplifterName = (held: Case): string => `${held.id} · ${roleOf(held.phase)} · ${held.title}`

const pickable = (picks: readonly AgentPick[], offered: readonly AgentPick[]): void => {
  for (const pick of picks) {
    if (isLiteLLM(pick)) throw new Error("Upkeep never runs on LiteLLM.")
    if (!offered.some((candidate) => pickId(candidate) === pickId(pick))) throw new Error(`${pickId(pick)} is not offered on this Mac.`)
  }
}

export const uplifterLadderSet = (state: State, ladder: readonly AgentPick[], offered: readonly AgentPick[]): State => {
  if (ladder.length === 0 || ladder.length > 2) throw new Error("Uplifters run on one model, or one then another.")
  if (ladder.length === 2 && pickId(ladder[0]!) === pickId(ladder[1]!)) throw new Error("The second model must differ from the first.")
  pickable(ladder, offered)
  return { ...state, agents: { ...state.agents, uplifters: ladder } }
}

export const watcherPicked = (state: State, pick: AgentPick, offered: readonly AgentPick[]): State => {
  pickable([pick], offered)
  return { ...state, agents: { ...state.agents, watcher: pick }, watcher: { ...state.watcher, session: null } }
}

export const startedByYou = (state: State, at: number, page: string | null): { state: State; opened: Case } => {
  const opened: Case = { id: `R-${state.next}`, origin: { kind: "you", at, page }, title: "New report from you", phase: "speccing", uplifter: null,
    spec: null, outcome: { kind: "open" }, filings: 1, told: [] }
  return { state: { ...state, next: state.next + 1, cases: [...state.cases, opened] }, opened }
}

export const withUplifter = (state: State, id: string, session: string): State => replaced(state, { ...caseNamed(state, id), uplifter: session })

export const specWritten = (state: State, session: string, title: string, spec: Spec): { state: State; held: Case } => {
  const held = caseOfUplifter(state, session)
  if (held.phase !== "speccing" && held.phase !== "ready") throw new Error(`${held.id} is ${held.phase}; its spec is settled.`)
  const next: Case = { ...held, title, spec, phase: "ready" }
  return { state: replaced(state, next), held: next }
}

export const dismissed = (state: State, held: Case, by: "uplifter" | "you", reason: string): { state: State; held: Case } => {
  if (isClosed(held.phase)) throw new Error(`${held.id} is already ${held.phase}.`)
  if (held.phase === "building" || held.phase === "installing") throw new Error(`${held.id} is being built; it lands or is stopped by its uplifter.`)
  const next: Case = { ...held, phase: "dismissed", outcome: { kind: "dismissed", by, reason } }
  return { state: replaced(state, next), held: next }
}

export const wentAhead = (state: State, id: string): { state: State; held: Case } => {
  const held = caseNamed(state, id)
  if (held.phase !== "ready") throw new Error(`${held.id} has no spec waiting for your go-ahead.`)
  const next: Case = { ...held, phase: "building" }
  return { state: replaced(state, next), held: next }
}

export const landed = (state: State, session: string, commit: string, size: Size): { state: State; held: Case } => {
  const held = caseOfUplifter(state, session)
  if (held.phase !== "building") throw new Error(`${held.id} is ${held.phase}; only a go-ahead build lands.`)
  const next: Case = { ...held, phase: size === "reload" ? "done" : "installing", outcome: { kind: "landed", commit, size } }
  return { state: replaced(state, next), held: next }
}

export const installed = (state: State, id: string): { state: State; held: Case } => {
  const held = caseNamed(state, id)
  if (held.phase !== "installing") throw new Error(`${held.id} is not waiting for an install.`)
  const next: Case = { ...held, phase: "done" }
  return { state: replaced(state, next), held: next }
}

export const toldAll = (state: State, id: string, sessions: readonly string[]): State => {
  const held = caseNamed(state, id)
  return replaced(state, { ...held, told: [...new Set([...held.told, ...sessions])] })
}

export const watcherSwitched = (state: State, on: boolean): State => ({ ...state, watcher: { ...state.watcher, on } })

export const watcherSession = (state: State, session: string | null): State => ({ ...state, watcher: { ...state.watcher, session } })

export const isWatchDue = (state: State, at: number): boolean =>
  state.watcher.on && (state.watcher.lastPassAt === null || at - state.watcher.lastPassAt >= WATCH_EVERY_MS)

export type GroupSeen = { key: string; machine: string; kind: string; message: string; count: number; detail: readonly string[] }

export const groupKeyOf = (machine: string, key: string): string => `${machine}\n${key}`

export const watcherPassed = (state: State, at: number, listing: LogGroupListing): { state: State; fresh: readonly GroupSeen[] } => {
  const seen = new Set(state.watcher.seen)
  const all = listing.hosts.flatMap((host) => host.groups.map((group) => ({ key: groupKeyOf(host.machine, group.key), machine: host.machine, kind: group.kind, message: group.message, count: group.count, detail: group.detail })))
  const fresh = all.filter((group) => !seen.has(group.key))
  const filtered = all.reduce((sum, group) => sum + group.count, 0)
  return {
    state: { ...state, watcher: { ...state.watcher, seen: [...seen, ...fresh.map((group) => group.key)], lastPassAt: at, filtered, sent: state.watcher.sent + fresh.length } },
    fresh,
  }
}

export const STATE = { name: "upkeep.json", version: 1 }

const refused = (): never => { throw new Error(`${STATE.name} does not hold Upkeep's state.`) }
const record = (value: unknown): Record<string, unknown> => isRecord(value) ? value : refused()
const text = (value: unknown): string => isString(value) ? value : refused()
const textOrNull = (value: unknown): string | null => value === null ? null : text(value)
const instant = (value: unknown): number => isInstant(value) ? value : refused()
const instantOrNull = (value: unknown): number | null => value === null ? null : instant(value)
const texts = (value: unknown): readonly string[] => isStringArray(value) ? value : refused()
const flag = (value: unknown): boolean => typeof value === "boolean" ? value : refused()
const oneOf = <T extends string>(value: unknown, allowed: readonly T[]): T => allowed.includes(value as T) ? value as T : refused()

const PHASES: readonly Phase[] = ["speccing", "ready", "building", "installing", "done", "dismissed"]
const SIZES: readonly Size[] = ["reload", "install"]

const decodeOrigin = (value: unknown): Origin => {
  const origin = record(value)
  if (origin.kind === "report") return { kind: "report", machine: text(origin.machine), number: instant(origin.number) }
  if (origin.kind === "you") return { kind: "you", at: instant(origin.at), page: textOrNull(origin.page) }
  return refused()
}

const decodeSpec = (value: unknown): Spec | null => {
  if (value === null) return null
  const spec = record(value)
  return { problem: text(spec.problem), cause: text(spec.cause), change: text(spec.change), tests: text(spec.tests), size: oneOf(spec.size, SIZES) }
}

const decodeOutcome = (value: unknown): Outcome => {
  const outcome = record(value)
  if (outcome.kind === "open") return { kind: "open" }
  if (outcome.kind === "dismissed") return { kind: "dismissed", by: oneOf(outcome.by, ["uplifter", "you"] as const), reason: text(outcome.reason) }
  if (outcome.kind === "landed") return { kind: "landed", commit: text(outcome.commit), size: oneOf(outcome.size, SIZES) }
  return refused()
}

const decodeCase = (value: unknown): Case => {
  const held = record(value)
  return { id: text(held.id), origin: decodeOrigin(held.origin), title: text(held.title), phase: oneOf(held.phase, PHASES), uplifter: textOrNull(held.uplifter),
    spec: decodeSpec(held.spec), outcome: decodeOutcome(held.outcome), filings: instant(held.filings), told: texts(held.told) }
}

export const decodeState = (value: unknown): State => {
  const stored = record(value)
  if (stored.version !== STATE.version) refused()
  const watcher = record(stored.watcher)
  const agents = record(stored.agents)
  const pickOf = (value: unknown): AgentPick => {
    const pick = record(value)
    return { program: text(pick.program), model: text(pick.model) }
  }
  return {
    agents: { uplifters: (Array.isArray(agents.uplifters) ? agents.uplifters : refused()).map(pickOf), watcher: pickOf(agents.watcher) },
    next: instant(stored.next),
    cases: (Array.isArray(stored.cases) ? stored.cases : refused()).map(decodeCase),
    watcher: { on: flag(watcher.on), session: textOrNull(watcher.session), seen: texts(watcher.seen), lastPassAt: instantOrNull(watcher.lastPassAt),
      filtered: instant(watcher.filtered), sent: instant(watcher.sent) },
  }
}

export const encodeState = (state: State): unknown => ({ version: STATE.version, next: state.next, cases: state.cases, watcher: state.watcher, agents: state.agents })
