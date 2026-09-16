// view.ts — what the page is drawn from: every run newest first, each with its state (working · reported · gone), its findings as rows (each with the url the ledger gave its subject and the session discussing it, when either stands), its proposed edits as cards with what a person discarded, the facts the worker kept. Imports memory (types, the finding id). Nothing here reaches node: safe in a view bundle.

import { findingIdOf, type Edit, type Fact, type Finding, type Report, type Run, type Severity, type State } from "./memory"

export type RunState = "working" | "reported" | "gone"

/** Where the finding's discussion stands: its turn under way, at rest on the board, or off it. */
export type DiscussionState = "working" | "returned" | "gone"
export type DrawnDiscussion = { id: string; state: DiscussionState }

export type DrawnFinding = Finding & { id: string; url?: string; discussion: DrawnDiscussion | null }
export type DrawnEdit = Edit & { id: string; index: number; isDiscarded: boolean }
export type DrawnRun = { id: string; at: string; session: string; state: RunState; findings: DrawnFinding[]; edits: DrawnEdit[]; facts: Fact[] }

export type RetrospectiveDraw = { runs: DrawnRun[]; window: { from: string; to: string } }

export type SessionGlance = { id: string; alive: boolean; isWorking: boolean }

const stateOf = (run: Run, sessions: readonly SessionGlance[]): RunState => {
  if (run.report !== null) return "reported"
  return sessions.some((session) => session.id === run.session && session.alive) ? "working" : "gone"
}

/** Off the board is gone; on it, at rest or between turns, returned; its turn under way, working. */
const discussionOf = (id: string | undefined, sessions: readonly SessionGlance[]): DrawnDiscussion | null => {
  if (id === undefined) return null
  const glance = sessions.find((session) => session.id === id)
  if (glance === undefined) return { id, state: "gone" }
  return { id, state: glance.isWorking ? "working" : "returned" }
}

/** A run still without its report draws as one that found nothing. */
const NOTHING_YET: Report = { findings: [], edits: [], facts: [] }

const drawnFinding = (run: Run, finding: Finding, index: number, sessions: readonly SessionGlance[]): DrawnFinding => {
  const url = run.subjects[finding.subject]
  return {
    ...finding,
    id: findingIdOf(run.id, index),
    ...(url === undefined ? {} : { url }),
    discussion: discussionOf(run.discussions[String(index)], sessions),
  }
}

const drawnRun = (run: Run, sessions: readonly SessionGlance[]): DrawnRun => {
  const report = run.report ?? NOTHING_YET
  return {
    id: run.id,
    at: new Date(run.at).toISOString(),
    session: run.session,
    state: stateOf(run, sessions),
    findings: report.findings.map((finding, index) => drawnFinding(run, finding, index, sessions)),
    edits: report.edits.map((edit, index) => ({ ...edit, id: `${run.id}:e${index}`, index, isDiscarded: run.discarded.includes(index) })),
    facts: report.facts,
  }
}

export const drawOf = (state: State, sessions: readonly SessionGlance[], window: { from: number; to: number }): RetrospectiveDraw => ({
  runs: [...state.runs].sort((a, b) => b.at - a.at).map((run) => drawnRun(run, sessions)),
  window: { from: new Date(window.from).toISOString(), to: new Date(window.to).toISOString() },
})

/** The findings' order on the plate: the worst first, then by question. */
const SEVERITY_RANK: Readonly<Record<Severity, number>> = { high: 0, medium: 1, low: 2 }
export const findingOrder = (a: DrawnFinding, b: DrawnFinding): number => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity] || a.question - b.question

/** The run the page opens on: the newest. */
export const latestRun = (draw: RetrospectiveDraw): DrawnRun | null => draw.runs[0] ?? null

/** The finding a desk key names, with its run — or null when no run drew it. */
export const stagedFindingOf = (draw: RetrospectiveDraw, key: string): { run: DrawnRun; finding: DrawnFinding } | null => {
  for (const run of draw.runs) {
    const finding = run.findings.find((candidate) => candidate.id === key)
    if (finding !== undefined) return { run, finding }
  }
  return null
}
