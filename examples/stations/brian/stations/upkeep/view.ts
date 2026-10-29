import type { Report, ReportCall, ReportFiling, ReportListing } from "tend"

import type { KeptClone } from "./clones"
import type { Outage } from "./report-book"
import { goalTitle } from "./lib/text"
import { isOpen, type FixPhase } from "./fix-phase"
import type { FailingStation, Failure, Fix, FixBook } from "./fixes"
import { isClosed, joinedTo, pickId, reportOfCase, reportsOf, type AgentPick, type Case, type GroupSeen, type Outcome, type Phase, type Spec, type State } from "./memory"

export type Source = "agent" | "you" | "log watcher" | "station"
export type Fact = { k: string; v: string }
export type Said =
  | { kind: "report"; tried: string; happened: string; expected: string; evidence: readonly string[] }
  | { kind: "conversation" }

export type DrawnCase = {
  id: string
  title: string
  phase: Phase
  source: Source
  count: number
  meta: string
  byline: string
  session: string | null
  question: string | null
  said: Said
  facts: readonly Fact[]
  spec: Spec | null
  outcome: Outcome
}

export type Tier = { phase: Phase; label: string; cases: readonly DrawnCase[] }

export type DrawnWatcher = {
  on: boolean
  session: string | null
  lastPassAt: string | null
  filtered: number
  sent: number
  filed: number
  groups: readonly GroupSeen[]
}

export type DrawnPick = { id: string; label: string }

export type DrawnAgents = { uplifter: DrawnPick; watcher: DrawnPick; offered: readonly DrawnPick[] }

export type StationPhase = "failing" | FixPhase

export type DrawnStation = {
  key: string
  stationId: string
  machine: string
  title: string
  phase: StationPhase
  failure: Failure
  fix: string | null
  fixer: string | null
  meta: string
}

export type DrawnKeeper = { session: string | null; open: number }

export type DrawnSweep = { at: string; freed: number; bytes: number }

export type DrawnClones = { sweep: DrawnSweep | null; kept: readonly KeptClone[] }

export type DrawnUnread = { machine: string; since: string }

export type UpkeepDraw = { tiers: readonly Tier[]; stations: readonly DrawnStation[]; needs: number; keeper: DrawnKeeper; agents: DrawnAgents; watcher: DrawnWatcher; clones: DrawnClones; unread: readonly DrawnUnread[] }

export const TIER_ORDER: readonly Phase[] = ["asking", "waiting", "building", "queued", "reading", "installing", "done", "dismissed"]

export const NEEDS_YOU: readonly Phase[] = ["asking"]

export const TIER_LABEL: Readonly<Record<Phase, string>> = {
  asking: "Needs your answer",
  installing: "In the next install",
  waiting: "Asking the reporter",
  building: "Building",
  queued: "Queued for a builder",
  reading: "Keeper reading",
  done: "Done",
  dismissed: "Not a Tend problem",
  joined: "Joined",
}

const PROGRAM_WORD: Readonly<Record<string, string>> = { "claude-code": "Claude Code", pi: "Pi", codex: "Codex", opencode: "OpenCode" }

export const pickLabel = (pick: AgentPick): string => `${PROGRAM_WORD[pick.program] ?? pick.program} · ${pick.model}`

const drawnPick = (pick: AgentPick): DrawnPick => ({ id: pickId(pick), label: pickLabel(pick) })
const programWordOf = (program: string | null): string => program === null ? "a terminal" : PROGRAM_WORD[program] ?? program

const lastFailing = (calls: readonly ReportCall[]): ReportCall | null =>
  calls.filter((call) => (call.outcome === "refused" || call.outcome === "unknown") && call.answer !== null).at(-1) ?? null

const callWords = (call: ReportCall): string => call.input === null ? call.operation : `${call.operation} ${JSON.stringify(call.input)}`

const sourceOf = (filing: ReportFiling, watcher: string | null): Source => {
  if (filing.by === "station") return "station"
  return filing.session.id === watcher ? "log watcher" : "agent"
}

const factsOf = (filing: ReportFiling, report: Report): Fact[] => {
  const build: Fact = { k: "Build", v: report.build }
  if (filing.by === "station") return [{ k: "Station", v: `${filing.stationId} · version ${filing.stationVersion ?? "unknown"}` }, build]
  const failing = lastFailing(filing.calls)
  const session = filing.session
  return [
    ...(failing === null ? [] : [{ k: "Action", v: callWords(failing) }, { k: "Answer", v: `${failing.outcome} · ${failing.answer}` }]),
    { k: "Session", v: `${session.callsign} · ${session.stationId} · ${report.machine}` },
    { k: "Agent", v: `${programWordOf(session.program)}${session.model === null ? "" : ` · ${session.model}`}` },
    { k: "Build", v: `${report.build} · station ${session.stationId} ${session.stationVersion ?? "unknown"}` },
  ]
}

const reporterWord = (filing: ReportFiling, source: Source, watcher: string): string => {
  if (source === "you") return "Reported by you"
  if (source === "log watcher") return `Filed by the log watcher (${watcher})`
  if (filing.by === "station") return `Filed by the ${filing.stationId} station`
  if (filing.by === "agent") return `Reported by ${filing.session.displayName} (${programWordOf(filing.session.program)})`
  return "Reported"
}

const joinedWord = (count: number): string => {
  if (count <= 1) return ""
  return ` · joined by ${count - 1} ${count === 2 ? "other" : "others"}`
}

const PHASE_META: Readonly<Record<Phase, string>> = {
  reading: "keeper reading",
  asking: "keeper asks you",
  waiting: "keeper asked the reporter",
  queued: "spec written · waiting for a builder",
  building: "builder building",
  installing: "landed · in the next install",
  done: "landed",
  dismissed: "not a Tend problem",
  joined: "joined",
}

const phaseMetaOf = (held: Case): string => {
  const outcome = held.outcome
  if (outcome.kind === "landed") return `${PHASE_META[held.phase]} in ${outcome.commit.slice(0, 9)}`
  if (held.phase === "building" && held.stopped) return "builder stopped mid-build · Upkeep woke it"
  if (held.phase === "queued" && held.startFailure !== null) return `no builder could start: ${held.startFailure.message}`
  return PHASE_META[held.phase]
}

const metaOf = (held: Case, origin: string): string => `${phaseMetaOf(held)} · ${origin}`

const sessionOf = (held: Case, keeper: string | null): string | null =>
  held.phase === "building" || held.phase === "installing" || held.phase === "done" ? held.builder : keeper

const originWordOf = (filing: ReportFiling | null, source: Source): string => {
  if (filing === null || source === "you") return "from you"
  if (source === "log watcher") return "from the log watcher"
  if (filing.by === "agent") return `from ${filing.session.displayName} in ${filing.session.stationId}`
  if (filing.by === "station") return `from the ${filing.stationId} station`
  return "from you"
}

const saidOf = (filing: ReportFiling | null): Said => {
  if (filing === null) return { kind: "conversation" }
  return { kind: "report", tried: filing.tried, happened: filing.happened, expected: filing.expected, evidence: filing.evidence }
}

const drawnCase = (state: State, held: Case, listing: ReportListing, watcherLabel: string): DrawnCase => {
  const report = reportOfCase(listing, held)
  const first = report?.filings[0] ?? null
  const source = first === null ? "you" : sourceOf(first, state.watcher.session)
  const count = [held, ...joinedTo(state, held.id)].reduce((sum, one) => sum + (reportOfCase(listing, one)?.count ?? 1), 0)
  return {
    id: held.id,
    title: held.title,
    phase: held.phase,
    source,
    count,
    meta: metaOf(held, originWordOf(first, source)),
    byline: first === null ? "Started by you" : `${reporterWord(first, source, watcherLabel)}${joinedWord(count)}`,
    session: sessionOf(held, state.keeper),
    question: held.question,
    said: saidOf(first),
    facts: factsOfCase(held, first, report),
    spec: held.spec,
    outcome: held.outcome,
  }
}

const factsOfCase = (held: Case, first: ReportFiling | null, report: Report | null): Fact[] => {
  if (first !== null && report !== null) return factsOf(first, report)
  if (held.origin.kind === "you" && held.origin.page !== null) return [{ k: "Page", v: held.origin.page }]
  return []
}

const filedBy = (listing: ReportListing, session: string | null): number =>
  session === null ? 0 : reportsOf(listing).filter((report) => report.filings.some((filing) => filing.by === "agent" && filing.session.id === session)).length

export const STATION_ORDER: readonly StationPhase[] = ["failing", "needs-you", "failed-again", "fixing", "waiting", "watching", "healthy", "let-go"]

export const STATION_NEEDS: readonly StationPhase[] = ["failing", "needs-you"]

const CLOSED_KEPT = 5

const landingMeta = (fix: Fix): string[] => {
  const landing = fix.landings.at(-1)
  if (landing === undefined) return []
  const recorded = landing.recorded.kind === "pushed" ? `pushed ${landing.recorded.commit.slice(0, 9)}` : `not pushed: ${landing.recorded.reason}`
  return [`landed ${landing.sourceDigest.slice(0, 9)}`, recorded]
}

const shownPhase = (fix: Fix): StationPhase => fix.phase === "fixing" && fix.fixer === null ? "failing" : fix.phase

const fixRow = (fix: Fix): DrawnStation => ({
  key: fix.id,
  stationId: fix.stationId,
  machine: fix.machine,
  title: fix.title,
  phase: shownPhase(fix),
  failure: fix.failure,
  fix: fix.id,
  fixer: fix.fixer,
  meta: [fix.id, fix.machine, ...(fix.reason === null ? [goalTitle(fix.failure.detail)] : [fix.reason]), ...landingMeta(fix)].join(" · "),
})

const failingRow = (failing: FailingStation): DrawnStation => ({
  key: `${failing.machine}/${failing.station.stationId}`,
  stationId: failing.station.stationId,
  machine: failing.machine,
  title: failing.station.title,
  phase: "failing",
  failure: failing.failure,
  fix: null,
  fixer: null,
  meta: [failing.machine, goalTitle(failing.failure.detail)].join(" · "),
})

export const stationRowsOf = (book: FixBook, failing: readonly FailingStation[]): readonly DrawnStation[] => {
  const open = book.fixes.filter(isOpen)
  const unfixed = failing.filter((candidate) => !open.some((fix) => fix.stationId === candidate.station.stationId && fix.machine === candidate.machine))
  const closed = book.fixes.filter((fix) => !isOpen(fix)).slice(-CLOSED_KEPT)
  const rows = [...unfixed.map(failingRow), ...[...open, ...closed].reverse().map(fixRow)]
  return STATION_ORDER.flatMap((phase) => rows.filter((row) => row.phase === phase))
}

const shownOf = (phase: Phase, cases: readonly DrawnCase[]): readonly DrawnCase[] => {
  const all = cases.filter((drawn) => drawn.phase === phase).reverse()
  return isClosed(phase) ? all.slice(0, CLOSED_KEPT) : all
}

export const drawOf = (state: State, listing: ReportListing, groups: readonly GroupSeen[], offered: readonly AgentPick[], stations: readonly DrawnStation[], kept: readonly KeptClone[], unread: readonly Outage[]): UpkeepDraw => {
  const cases = state.cases.map((held) => drawnCase(state, held, listing, pickLabel(state.agents.watcher)))
  const tiers = TIER_ORDER
    .map((phase) => ({ phase, label: TIER_LABEL[phase], cases: shownOf(phase, cases) }))
    .filter((tier) => tier.cases.length > 0)
  return {
    tiers,
    stations,
    needs: cases.filter((drawn) => NEEDS_YOU.includes(drawn.phase)).length + stations.filter((row) => STATION_NEEDS.includes(row.phase)).length,
    keeper: { session: state.keeper, open: state.cases.filter((held) => !isClosed(held.phase)).length },
    agents: { uplifter: drawnPick(state.agents.uplifter), watcher: drawnPick(state.agents.watcher), offered: offered.map(drawnPick) },
    watcher: {
      on: state.watcher.on,
      session: state.watcher.session,
      lastPassAt: state.watcher.lastPassAt === null ? null : new Date(state.watcher.lastPassAt).toISOString(),
      filtered: state.watcher.filtered,
      sent: state.watcher.sent,
      filed: filedBy(listing, state.watcher.session),
      groups,
    },
    clones: {
      sweep: state.sweep === null ? null : { at: new Date(state.sweep.at).toISOString(), freed: state.sweep.freed, bytes: state.sweep.bytes },
      kept,
    },
    unread: unread.map((outage) => ({ machine: outage.machine, since: new Date(outage.since).toISOString() })),
  }
}

export const caseOfSession = (draw: UpkeepDraw, session: string): DrawnCase | null =>
  session === draw.keeper.session ? null : draw.tiers.flatMap((tier) => tier.cases).find((drawn) => drawn.session === session) ?? null

export const stationOfSession = (draw: UpkeepDraw, session: string): DrawnStation | null =>
  draw.stations.find((row) => row.fixer === session) ?? null
