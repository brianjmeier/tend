import type { LogGroup, LogGroupListing, Report, ReportListing } from "tend"

import { decoderRefusing } from "./file-decoder"
import { clockOf } from "./lib/text"
import type { StoredFile } from "./stored"

export type Phase = "reading" | "asking" | "waiting" | "queued" | "building" | "installing" | "done" | "dismissed" | "joined"
export type Size = "reload" | "install"

export type Spec = { problem: string; cause: string; change: string; tests: string; size: Size }

export type Origin =
  | { kind: "report"; machine: string; number: number }
  | { kind: "you"; at: number; page: string | null }

export type AgentPick = { program: string; model: string }

export type Agents = { uplifter: AgentPick; watcher: AgentPick }

export const DEFAULT_AGENTS: Agents = {
  uplifter: { program: "claude-code", model: "opus" },
  watcher: { program: "pi", model: "openai-codex/gpt-6-luna" },
}

const RETIRED_DEFAULT_UPLIFTER: AgentPick = { program: "claude-code", model: "claude-opus-5-5" }

export const pickId = (pick: AgentPick): string => `${pick.program}:${pick.model}`
export const isLiteLLM = (pick: AgentPick): boolean => pick.model.startsWith("litellm/")

export type Outcome =
  | { kind: "open" }
  | { kind: "dismissed"; by: "keeper" | "you"; reason: string }
  | { kind: "joined"; into: string }
  | { kind: "landed"; commit: string; size: Size }

export type Asked = { sessions: readonly string[]; question: string; at: number }

export type StartFailure = { at: number; message: string }

export type Case = {
  id: string
  origin: Origin
  title: string
  phase: Phase
  builder: string | null
  spec: Spec | null
  outcome: Outcome
  filings: number
  told: readonly string[]
  handed: boolean
  question: string | null
  boardAsk: string | null
  asked: Asked | null
  queuedAt: number | null
  startFailure: StartFailure | null
  stopped: boolean
  revived: boolean
}

export type Watcher = {
  on: boolean
  session: string | null
  seen: readonly string[]
  lastPassAt: number | null
  filtered: number
  sent: number
}

export type Sweep = { at: number; lastAt: number; freed: number; bytes: number }

export type State = { next: number; cases: readonly Case[]; keeper: string | null; retired: readonly string[]; watcher: Watcher; agents: Agents; sweep: Sweep | null; failuresMailed: readonly string[] }

const EMPTY_STATE: State = {
  next: 1,
  cases: [],
  keeper: null,
  retired: [],
  watcher: { on: true, session: null, seen: [], lastPassAt: null, filtered: 0, sent: 0 },
  agents: DEFAULT_AGENTS,
  sweep: null,
  failuresMailed: [],
}

export const WATCH_EVERY_MS = 5 * 60 * 1000
export const HANDED_AT_ONCE = 8
export const RETRY_START_MS = 30 * 60 * 1000
export const BUILDER_IDLE_MS = 2 * 60 * 60 * 1000
export const REPORTER_ANSWERS_MS = 2 * 60 * 60 * 1000
export const SWEEP_GAP_MS = 10 * 60 * 1000

const reportKey = (machine: string, number: number): string => `${machine}#${number}`
const originKey = (origin: Origin): string | null => origin.kind === "report" ? reportKey(origin.machine, origin.number) : null

export const reportsOf = (listing: ReportListing): readonly Report[] => listing.hosts.flatMap((host) => host.reports)

export const reportOfCase = (listing: ReportListing, held: Case): Report | null => {
  if (held.origin.kind !== "report") return null
  const { machine, number } = held.origin
  return reportsOf(listing).find((report) => report.machine === machine && report.number === number) ?? null
}

const CLOSED: readonly Phase[] = ["done", "dismissed", "joined"]
const BUILDING: readonly Phase[] = ["building", "installing"]
const KEEPERS: readonly Phase[] = ["reading", "asking", "waiting", "queued"]

export const isClosed = (phase: Phase): boolean => CLOSED.includes(phase)

const replaced = (state: State, next: Case): State => ({ ...state, cases: state.cases.map((held) => held.id === next.id ? next : held) })

const opened = (id: string, origin: Origin, title: string, filings: number): Case => ({
  id, origin, title, phase: "reading", builder: null, spec: null, outcome: { kind: "open" }, filings, told: [],
  handed: false, question: null, boardAsk: null, asked: null, queuedAt: null, startFailure: null, stopped: false, revived: false,
})

export const caseNamed = (state: State, id: string): Case => {
  const found = state.cases.find((held) => held.id === id)
  if (found === undefined) throw new Error(`No report ${id} is in Upkeep.`)
  return found
}

export const caseOfBuilder = (state: State, sessionId: string): Case => {
  const found = state.cases.find((held) => held.builder === sessionId && !isClosed(held.phase))
  if (found === undefined) throw new Error("No report Upkeep is building belongs to this session.")
  return found
}

export const keeperOnly = (state: State, sessionId: string): void => {
  if (state.keeper !== sessionId) throw new Error("Only Upkeep's keeper works the backlog.")
}

export const keeperCase = (state: State, id: string): Case => {
  const held = caseNamed(state, id)
  if (held.phase === "building" && held.queuedAt !== null) throw new Error(`${held.id} is already building on the spec you wrote at ${clockOf(held.queuedAt)}; it is not the keeper's to change.`)
  if (!KEEPERS.includes(held.phase)) throw new Error(`${held.id} is ${held.phase}; it is not the keeper's to change.`)
  return held
}

export const joinedTo = (state: State, id: string): readonly Case[] =>
  state.cases.filter((held) => held.outcome.kind === "joined" && held.outcome.into === id)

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
      cases = [...cases, opened(`R-${next}`, { kind: "report", machine: report.machine, number: report.number }, report.title, report.count)]
      next += 1
    } else if (report.count > held.filings) {
      const joined: Case = held.phase === "done"
        ? { ...opened(held.id, held.origin, held.title, report.count), question: CAME_BACK }
        : { ...held, filings: report.count }
      if (held.phase === "done") reopened.push(joined)
      if (held.phase === "dismissed") joinedDismissed.push(joined)
      cases = cases.map((candidate) => candidate.id === held.id ? joined : candidate)
    }
  }
  return { state: { ...state, next, cases }, reopened, joinedDismissed }
}

export const CAME_BACK = "It came back: the same trouble was reported again after its fix landed."

const HANDED: readonly Phase[] = ["reading", "asking", "waiting"]

export const toHand = (state: State, readable: (held: Case) => boolean): readonly Case[] =>
  state.cases.filter((held) => !held.handed && HANDED.includes(held.phase) && readable(held)).slice(0, HANDED_AT_ONCE)

export const keeperRenewed = (state: State, session: string | null, handing: readonly string[]): State => ({
  ...state,
  keeper: session,
  cases: state.cases.map((held) => HANDED.includes(held.phase) && !handing.includes(held.id) ? { ...held, handed: false } : held),
})

export const handed = (state: State, ids: readonly string[]): State =>
  ({ ...state, cases: state.cases.map((held) => ids.includes(held.id) ? { ...held, handed: true } : held) })

export const roleOf = (phase: Phase): "build" | "keeper" => BUILDING.includes(phase) ? "build" : "keeper"

export const builderName = (held: Case): string => `${held.id} · build · ${held.title}`

const pickable = (picks: readonly AgentPick[], offered: readonly AgentPick[]): void => {
  for (const pick of picks) {
    if (isLiteLLM(pick)) throw new Error("Upkeep never runs on LiteLLM.")
    if (!offered.some((candidate) => pickId(candidate) === pickId(pick))) throw new Error(`${pickId(pick)} is not offered on this Mac.`)
  }
}

export const uplifterPicked = (state: State, pick: AgentPick, offered: readonly AgentPick[]): State => {
  pickable([pick], offered)
  return { ...state, agents: { ...state.agents, uplifter: pick }, cases: state.cases.map((held) => ({ ...held, startFailure: null })) }
}

export const watcherPicked = (state: State, pick: AgentPick, offered: readonly AgentPick[]): State => {
  pickable([pick], offered)
  return { ...state, agents: { ...state.agents, watcher: pick }, watcher: { ...state.watcher, session: null } }
}

export const YOUR_QUESTION = "What went wrong, and where?"

export const startedByYou = (state: State, at: number, page: string | null): { state: State; opened: Case } => {
  const made: Case = { ...opened(`R-${state.next}`, { kind: "you", at, page }, "New report from you", 1), phase: "asking", question: YOUR_QUESTION, handed: true }
  return { state: { ...state, next: state.next + 1, cases: [...state.cases, made] }, opened: made }
}

export const merged = (state: State, id: string, into: string): { state: State; held: Case } => {
  if (id === into) throw new Error(`${id} cannot join itself.`)
  const target = caseNamed(state, into)
  if (isClosed(target.phase)) throw new Error(`${into} is ${target.phase}; join ${id} to an open report.`)
  const next: Case = { ...keeperCase(state, id), phase: "joined", outcome: { kind: "joined", into }, question: null, boardAsk: null, asked: null }
  const moved = joinedTo(state, id).map((held): Case => ({ ...held, outcome: { kind: "joined", into } }))
  return { state: [next, ...moved].reduce(replaced, state), held: next }
}

export const askedYou = (state: State, id: string, question: string): { state: State; held: Case } => {
  const next: Case = { ...keeperCase(state, id), phase: "asking", question, boardAsk: null, asked: null }
  return { state: replaced(state, next), held: next }
}

export const askedOnBoard = (state: State, id: string, ask: string): State => {
  const asking = caseNamed(state, id)
  return asking.phase === "asking" ? replaced(state, { ...asking, boardAsk: ask }) : state
}

export const youAnswered = (state: State, id: string, ask: string): { state: State; moved: boolean } => {
  const asking = caseNamed(state, id)
  if (asking.phase !== "asking" || asking.boardAsk !== ask) return { state, moved: false }
  return { state: replaced(state, { ...asking, phase: "reading", question: null, boardAsk: null }), moved: true }
}

export const askedReporters = (state: State, id: string, question: string, sessions: readonly string[], at: number): { state: State; held: Case } => {
  if (sessions.length === 0) throw new Error(`No agent that reported ${id} could be reached; ask Brian, or read the code.`)
  const next: Case = { ...keeperCase(state, id), phase: "waiting", question, asked: { sessions, question, at } }
  return { state: replaced(state, next), held: next }
}

export const reporterAnswered = (state: State, id: string, at: number): { state: State; moved: boolean } => {
  const waiting = caseNamed(state, id)
  if (waiting.phase !== "waiting" || waiting.asked?.at !== at) return { state, moved: false }
  return { state: replaced(state, { ...waiting, phase: "reading", question: null, boardAsk: null, asked: null }), moved: true }
}

export const askMarkOf = (held: Case, at: number): string => `(Upkeep asks ${held.id}·${at})`

export const builderStopped = (state: State, id: string, session: string, gone: boolean): { state: State; held: Case | null } => {
  const building = caseNamed(state, id)
  if (building.phase !== "building" || building.builder !== session) return { state, held: null }
  const next: Case = { ...building, phase: gone ? "queued" : "reading", builder: gone ? null : session, question: gone ? null : STOPPED, handed: !gone }
  return { state: replaced(state, next), held: next }
}

export const builderExited = (state: State, id: string, session: string): { state: State; held: Case | null } => {
  const building = caseNamed(state, id)
  if (building.phase !== "building" || building.builder !== session || building.stopped) return { state, held: null }
  const next: Case = { ...building, stopped: true, revived: true }
  return { state: replaced(state, next), held: next }
}

export const builderRevived = (state: State, id: string, session: string): { state: State; held: Case | null } => {
  const building = caseNamed(state, id)
  if (building.phase !== "building" || building.builder !== session || building.revived) return { state, held: null }
  const next: Case = { ...building, revived: true }
  return { state: replaced(state, next), held: next }
}

export const builderBack = (state: State, id: string, session: string): State => {
  const building = caseNamed(state, id)
  if (building.builder !== session || !building.stopped) return state
  return replaced(state, { ...building, stopped: false })
}

export const STOPPED = "Its builder has rested two hours without landing or holding."

export const specWritten = (state: State, id: string, title: string, spec: Spec, at: number): { state: State; held: Case } => {
  const next: Case = { ...keeperCase(state, id), title, spec, phase: "queued", question: null, boardAsk: null, asked: null, queuedAt: at, startFailure: null }
  return { state: replaced(state, next), held: next }
}

export const toBuild = (state: State, at: number, buildersAtOnce: number): readonly Case[] => {
  const room = buildersAtOnce - state.cases.filter((held) => held.phase === "building").length
  if (room <= 0) return []
  return state.cases
    .filter((held) => held.phase === "queued" && (held.startFailure === null || at - held.startFailure.at >= RETRY_START_MS))
    .sort((a, b) => (a.queuedAt ?? 0) - (b.queuedAt ?? 0))
    .slice(0, room)
}

export const buildStarted = (state: State, id: string, session: string): { state: State; held: Case | null } => {
  const queued = caseNamed(state, id)
  if (queued.phase === "building" && queued.builder === session) return { state, held: queued }
  if (queued.phase !== "queued") return { state, held: null }
  const next: Case = { ...queued, phase: "building", builder: session, startFailure: null, stopped: false, revived: false }
  return { state: replaced(state, next), held: next }
}

export const buildRefused = (state: State, id: string, at: number, message: string): State =>
  replaced(state, { ...caseNamed(state, id), startFailure: { at, message } })

export const held = (state: State, session: string, reason: string): { state: State; held: Case } => {
  const building = caseOfBuilder(state, session)
  if (building.phase === "installing") throw new Error(`${building.id} has landed; it waits for Brian's install.`)
  const next: Case = { ...building, phase: "reading", question: reason, queuedAt: null }
  return { state: replaced(state, next), held: next }
}

export const dismissed = (state: State, target: Case, by: "keeper" | "you", reason: string): { state: State; held: Case } => {
  if (isClosed(target.phase)) throw new Error(`${target.id} is already ${target.phase}.`)
  if (BUILDING.includes(target.phase)) throw new Error(`${target.id} is being built; its builder lands it or holds it.`)
  const next: Case = { ...target, phase: "dismissed", outcome: { kind: "dismissed", by, reason }, question: null, boardAsk: null, asked: null }
  return { state: replaced(state, next), held: next }
}

export const landed = (state: State, session: string, commit: string, size: Size): { state: State; held: Case; again: boolean } => {
  const already = state.cases.find((held) => held.builder === session && held.outcome.kind === "landed" && held.outcome.commit === commit)
  if (already !== undefined) return { state, held: already, again: true }
  const building = caseOfBuilder(state, session)
  if (building.phase === "installing") throw new Error(`${building.id} has landed; it waits for Brian's install.`)
  const next: Case = { ...building, phase: size === "reload" ? "done" : "installing", outcome: { kind: "landed", commit, size } }
  return { state: replaced(state, next), held: next, again: false }
}

export const installed = (state: State, id: string): { state: State; held: Case } => {
  const waiting = caseNamed(state, id)
  if (waiting.phase !== "installing") throw new Error(`${waiting.id} is not waiting for an install.`)
  const next: Case = { ...waiting, phase: "done" }
  return { state: replaced(state, next), held: next }
}

export const toldAll = (state: State, id: string, sessions: readonly string[]): State => {
  const told = caseNamed(state, id)
  return replaced(state, { ...told, told: [...new Set([...told.told, ...sessions])] })
}

export const retiredAll = (state: State, rested: readonly string[]): State => ({ ...state, retired: state.retired.filter((session) => !rested.includes(session)) })

export const swept = (state: State, at: number, freed: number, bytes: number): State => {
  if (freed === 0) return state
  const last = state.sweep
  if (last === null || at - last.lastAt > SWEEP_GAP_MS) return { ...state, sweep: { at, lastAt: at, freed, bytes } }
  return { ...state, sweep: { ...last, lastAt: at, freed: last.freed + freed, bytes: last.bytes + bytes } }
}

export const watcherSwitched = (state: State, on: boolean): State => ({ ...state, watcher: { ...state.watcher, on } })

export const watcherSession = (state: State, session: string | null): State => ({ ...state, watcher: { ...state.watcher, session } })

export const isWatchDue = (state: State, at: number): boolean =>
  state.watcher.on && (state.watcher.lastPassAt === null || at - state.watcher.lastPassAt >= WATCH_EVERY_MS)

export type Subject = { id: string; count: number; firstAt: string; lastAt: string }

export type GroupSeen = {
  key: string; machine: string; kind: string; message: string; count: number; detail: readonly string[]; firstAt: string; lastAt: string; recurring: boolean
  subjects: readonly Subject[]; moreSubjects: number
}

type Named = { subjects?: readonly Subject[]; moreSubjects?: number }

export const FIRST_PASS_REACH_MS = 2 * WATCH_EVERY_MS

export const groupKeyOf = (machine: string, key: string): string => `${machine}\n${key}`

export const watcherPassed = (state: State, at: number, listing: LogGroupListing): { state: State; fresh: readonly GroupSeen[] } => {
  const seen = new Set(state.watcher.seen)
  const since = state.watcher.lastPassAt ?? at - FIRST_PASS_REACH_MS
  const all = listing.hosts.flatMap((host) => host.groups.map((group): GroupSeen => {
    const named = group as LogGroup & Named
    return {
      key: groupKeyOf(host.machine, group.key), machine: host.machine, kind: group.kind, message: group.message, count: group.count, detail: group.detail,
      firstAt: group.firstAt, lastAt: group.lastAt, recurring: seen.has(groupKeyOf(host.machine, group.key)),
      subjects: named.subjects ?? [], moreSubjects: named.moreSubjects ?? 0,
    }
  }))
  const fresh = all.filter((group) => Date.parse(group.lastAt) > since)
  const filtered = all.reduce((sum, group) => sum + group.count, 0)
  return {
    state: { ...state, watcher: { ...state.watcher, seen: [...new Set([...seen, ...fresh.map((group) => group.key)])], lastPassAt: at, filtered, sent: state.watcher.sent + fresh.length } },
    fresh,
  }
}

export const failureKeyOf = (machine: string, stationId: string, detail: string): string => `${machine}\n${stationId}\n${detail.replace(/\d+/g, "#")}`

export const failuresHeard = (state: State, machines: readonly string[], failing: readonly string[]): { state: State; fresh: readonly string[] } => {
  const mailed = new Set(state.failuresMailed)
  const standing = state.failuresMailed.filter((key) => failing.includes(key) || !machines.some((machine) => key.startsWith(`${machine}\n`)))
  return { state: { ...state, failuresMailed: standing }, fresh: [...new Set(failing)].filter((key) => !mailed.has(key)) }
}

export const failureMailed = (state: State, key: string): State =>
  state.failuresMailed.includes(key) ? state : { ...state, failuresMailed: [...state.failuresMailed, key] }

const STATE = { name: "upkeep.json", version: 2 }

const { refused, record, text, textOrNull, instant, instantOrNull, list, texts, flag, oneOf } = decoderRefusing(`${STATE.name} does not hold Upkeep's state.`)

const PHASES: readonly Phase[] = ["reading", "asking", "waiting", "queued", "building", "installing", "done", "dismissed", "joined"]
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
  if (outcome.kind === "dismissed") return { kind: "dismissed", by: outcome.by === "you" ? "you" : "keeper", reason: text(outcome.reason) }
  if (outcome.kind === "joined") return { kind: "joined", into: text(outcome.into) }
  if (outcome.kind === "landed") return { kind: "landed", commit: text(outcome.commit), size: oneOf(outcome.size, SIZES) }
  return refused()
}

const decodeAsked = (value: unknown): Asked | null => {
  if (value === null) return null
  const asked = record(value)
  return { sessions: texts(asked.sessions), question: text(asked.question), at: instant(asked.at) }
}

const decodeStartFailure = (value: unknown): StartFailure | null => {
  if (value === null) return null
  const failure = record(value)
  return { at: instant(failure.at), message: text(failure.message) }
}

const decodeCase = (value: unknown): Case => {
  const held = record(value)
  return { id: text(held.id), origin: decodeOrigin(held.origin), title: text(held.title), phase: oneOf(held.phase, PHASES), builder: textOrNull(held.builder),
    spec: decodeSpec(held.spec), outcome: decodeOutcome(held.outcome), filings: instant(held.filings), told: texts(held.told), handed: flag(held.handed),
    question: textOrNull(held.question), boardAsk: held.boardAsk === undefined ? null : textOrNull(held.boardAsk), asked: decodeAsked(held.asked), queuedAt: instantOrNull(held.queuedAt), startFailure: decodeStartFailure(held.startFailure),
    stopped: held.stopped === undefined ? false : flag(held.stopped), revived: held.revived === undefined ? false : flag(held.revived) }
}

const V1_PHASES = ["speccing", "ready", "building", "installing", "done", "dismissed"] as const

const V1_PHASE: Readonly<Record<(typeof V1_PHASES)[number], Phase>> = {
  speccing: "reading", ready: "reading", building: "building", installing: "installing", done: "done", dismissed: "dismissed",
}

const decodeV1Case = (value: unknown): { held: Case; retired: string | null } => {
  const held = record(value)
  const phase = V1_PHASE[oneOf(held.phase, V1_PHASES)]
  const uplifter = textOrNull(held.uplifter)
  const keeps = phase === "building" || phase === "installing"
  return {
    held: { ...opened(text(held.id), decodeOrigin(held.origin), text(held.title), instant(held.filings)), phase, builder: keeps ? uplifter : null,
      spec: decodeSpec(held.spec), outcome: decodeOutcome(held.outcome), told: texts(held.told), handed: false },
    retired: keeps ? null : uplifter,
  }
}

const decodeCases = (version: unknown, value: unknown): { cases: readonly Case[]; retired: readonly string[] } => {
  if (version === STATE.version) return { cases: list(value).map(decodeCase), retired: [] }
  if (version !== 1) return refused()
  const decoded = list(value).map(decodeV1Case)
  return { cases: decoded.map((entry) => entry.held), retired: decoded.flatMap((entry) => entry.retired === null ? [] : [entry.retired]) }
}

const decodeState = (value: unknown): State => {
  const stored = record(value)
  const watcher = record(stored.watcher)
  const agents = record(stored.agents)
  const pickOf = (value: unknown): AgentPick => {
    const pick = record(value)
    const held = { program: text(pick.program), model: text(pick.model) }
    return held.program === RETIRED_DEFAULT_UPLIFTER.program && held.model === RETIRED_DEFAULT_UPLIFTER.model ? DEFAULT_AGENTS.uplifter : held
  }
  const { cases, retired } = decodeCases(stored.version, stored.cases)
  const sweepOf = (value: unknown): Sweep | null => {
    if (value === undefined || value === null) return null
    const sweep = record(value)
    return { at: instant(sweep.at), lastAt: instant(sweep.lastAt), freed: instant(sweep.freed), bytes: instant(sweep.bytes) }
  }
  return {
    agents: { uplifter: pickOf(agents.uplifter ?? list(agents.uplifters)[0]), watcher: pickOf(agents.watcher) },
    next: instant(stored.next),
    cases,
    keeper: stored.version === STATE.version ? textOrNull(stored.keeper) : null,
    retired: stored.version === STATE.version ? texts(stored.retired) : retired,
    watcher: { on: flag(watcher.on), session: textOrNull(watcher.session), seen: texts(watcher.seen), lastPassAt: instantOrNull(watcher.lastPassAt),
      filtered: instant(watcher.filtered), sent: instant(watcher.sent) },
    sweep: sweepOf(stored.sweep),
    failuresMailed: stored.failuresMailed === undefined ? [] : texts(stored.failuresMailed),
  }
}

const encodeState = (state: State): unknown => ({ version: STATE.version, next: state.next, cases: state.cases, keeper: state.keeper, retired: state.retired, watcher: state.watcher, agents: state.agents, sweep: state.sweep, failuresMailed: state.failuresMailed })

export const STATE_FILE: StoredFile<State> = { name: STATE.name, decode: decodeState, encode: encodeState, empty: EMPTY_STATE }
