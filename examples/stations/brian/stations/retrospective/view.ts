
import { opt } from "./lib/decode"
import type { Retrospects } from "./lib/friction"
import { discussionOf, editIdOf, findingIdOf, reportedOf, type Edit, type Fact, type Finding, type Improvement, type Run, type Severity, type State } from "./memory"

export type RunState = "working" | "reported" | "gone"

export type DiscussionState = "working" | "returned" | "gone"
export type DrawnDiscussion = { id: string; state: DiscussionState }

export type DrawnFinding = Finding & { id: string; url?: string; discussion: DrawnDiscussion | null }
export type DrawnEdit = Edit & { id: string; index: number; isDiscarded: boolean }
export type DrawnFriction = { station: string; title: string; why: string; records: number; improvements: Improvement[] }
export type DrawnRun = { id: string; at: string; session: string; state: RunState; findings: DrawnFinding[]; edits: DrawnEdit[]; facts: Fact[]; friction?: DrawnFriction }

export type RetrospectiveDraw = { runs: DrawnRun[]; window: { from: string; to: string } }

export type SessionGlance = { id: string; alive: boolean; isWorking: boolean }

const stateOf = (run: Run, sessions: readonly SessionGlance[]): RunState => {
  if (run.report !== null) return "reported"
  return sessions.some((session) => session.id === run.session && session.alive) ? "working" : "gone"
}

const drawnDiscussion = (id: string | null, sessions: readonly SessionGlance[]): DrawnDiscussion | null => {
  if (id === null) return null
  const glance = sessions.find((session) => session.id === id)
  if (glance === undefined) return { id, state: "gone" }
  return { id, state: glance.isWorking ? "working" : "returned" }
}

const drawnFinding = (run: Run, finding: Finding, index: number, sessions: readonly SessionGlance[]): DrawnFinding => ({
  ...finding,
  id: findingIdOf(run.id, index),
  ...opt("url", run.subjects[finding.subject]),
  discussion: drawnDiscussion(discussionOf(run, index), sessions),
})

const drawnRun = (run: Run, sessions: readonly SessionGlance[]): DrawnRun => {
  const report = reportedOf(run)
  return {
    id: run.id,
    at: new Date(run.at).toISOString(),
    session: run.session,
    state: stateOf(run, sessions),
    findings: report.findings.map((finding, index) => drawnFinding(run, finding, index, sessions)),
    edits: report.edits.map((edit, index) => ({ ...edit, id: editIdOf(run.id, index), index, isDiscarded: run.discarded.includes(index) })),
    facts: report.facts,
    ...(run.scope === null ? {} : { friction: { station: run.scope.station, title: run.scope.title, why: run.scope.why, records: run.scope.records.length, improvements: run.improvements } }),
  }
}

const standingRuns = (state: State): Run[] => state.runs.filter((run) => !run.isArchived)

export const retrospectsOf = (state: State, sessions: readonly SessionGlance[], at: number): Retrospects => ({
  publishedAt: at,
  runs: standingRuns(state).flatMap((run) => (run.scope === null ? [] : [{
    requestId: run.scope.requestId, run: run.id, station: run.scope.station, session: run.session, state: stateOf(run, sessions),
    findings: reportedOf(run).findings.map((finding, index) => ({ id: findingIdOf(run.id, index), severity: finding.severity, subject: finding.subject, what: finding.what })),
    improvements: run.improvements.map((improvement) => ({ askId: improvement.askId, stationId: improvement.stationId, subject: improvement.subject })),
  }])),
})

export const drawOf = (state: State, sessions: readonly SessionGlance[], window: { from: number; to: number }): RetrospectiveDraw => ({
  runs: standingRuns(state).map((run) => drawnRun(run, sessions)),
  window: { from: new Date(window.from).toISOString(), to: new Date(window.to).toISOString() },
})

const SEVERITY_RANK: Readonly<Record<Severity, number>> = { high: 0, medium: 1, low: 2 }
export const findingOrder = (a: DrawnFinding, b: DrawnFinding): number => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity] || a.question - b.question

export const latestRun = (draw: RetrospectiveDraw): DrawnRun | null => draw.runs[0] ?? null

export const stagedFindingOf = (draw: RetrospectiveDraw, key: string): { run: DrawnRun; finding: DrawnFinding } | null => {
  for (const run of draw.runs) {
    const finding = run.findings.find((candidate) => candidate.id === key)
    if (finding !== undefined) return { run, finding }
  }
  return null
}
