import { abandon, begin, complete, continueCredit, generationOf, mintedIds, revive, type Abandonment, type Assignment, type Ledger, type Location, type ObligationId } from "../rules-engine"
import type { ExecutionBinding, Memory, Outcome, Session } from "./memory"

export type Execution = { kind: "identity" } | { kind: "assignment"; assignment: Assignment }
export type ReportIdentity = { kind: "assigned"; assignmentId: string; phase: "initial" | "continuation" | "either" } | { kind: "missing" }
export type AccountingSelection = (Location & { ids: readonly ObligationId[] }) | { kind: "identity" } | null
export type Accounting<S, D, L extends string, C extends string, R> =
  | { kind: "identity" }
  | {
      kind: "obligations"
      assignment: (subject: S, lane: L, ledger: Ledger, use: "work" | "effect") => AccountingSelection
      reportIdentity: (report: R) => ReportIdentity
      outcome: (subject: S, outcome: Outcome<D, L, C>, assignment: Assignment) =>
        | { kind: "complete"; scope: string }
        | { kind: "retain"; phase: "ready" | "drafted" | "running" }
        | { kind: "reopen"; routes: readonly string[]; nextLane: L }
        | { kind: "redo" }
        | { kind: "none" }
    }

export type Staleness =
  | { why: "settled" }
  | { why: "replaced"; by: string }
  | { why: "closed" }
  | { why: "reopened" }
  | { why: "not-held" }

export type Admission =
  | { kind: "accepted"; assignment: Assignment | null }
  | { kind: "duplicate" }
  | { kind: "unknown" }
  | { kind: "stale"; assignmentId: string; staleness: Staleness }

const isRevivable = (assignment: Assignment, engine: Ledger, phase: ExecutionBinding["phase"] | null, scopeNow: string): boolean =>
  assignment.abandonedFor === "given-up" && phase === "running" && assignment.scope === scopeNow && assignment.generation === generationOf(engine, assignment.route)

export const admitReport = <D, L extends string, C extends string>(memory: Memory<D, L, C>, engine: Ledger, lane: L, session: Session, identity: ReportIdentity, scopeNow: string): Admission => {
  const binding = memory.bindings[lane]
  const held = memory.heldBindings[lane]
  if (identity.kind === "assigned") {
    const assignment = engine.assignments.find((one) => one.id === identity.assignmentId)
    if (assignment === undefined) return { kind: "unknown" }
    const current = binding !== undefined && binding.assignmentId === assignment.id && binding.sessionId === session.id
    const continuation = held?.assignmentId === assignment.id && held.sessionId === session.id
    const phase = current ? binding.phase : continuation ? held.phase : null
    const replacement = binding !== undefined && binding.sessionId === session.id && binding.assignmentId !== assignment.id ? binding.assignmentId : null
    const stale = (staleness: Staleness): Admission => ({ kind: "stale", assignmentId: assignment.id, staleness: replacement === null ? staleness : { why: "replaced", by: replacement } })
    if (assignment.status === "abandoned" && current && isRevivable(assignment, engine, phase, scopeNow)) return { kind: "accepted", assignment }
    if (assignment.status === "abandoned") return stale(phase === "completed" ? { why: "settled" } : { why: "closed" })
    if (assignment.status === "completed" && (phase === null || phase === "completed")) return { kind: "duplicate" }
    if (assignment.generation !== generationOf(engine, assignment.route)) return stale({ why: "reopened" })
    if (phase === null) return stale({ why: "closed" })
    if (phase === "completed") return stale({ why: "settled" })
    if (identity.phase === "initial" && phase !== "running") return { kind: "duplicate" }
    if (identity.phase === "continuation" && phase !== "ready" && phase !== "drafted") return stale({ why: "not-held" })
    return { kind: "accepted", assignment }
  }
  return { kind: "unknown" }
}

export const captureAssignment = (engine: Ledger, location: Location & { ids: readonly ObligationId[] }): { engine: Ledger; assignment: Assignment } => {
  const started = begin(engine, { ...location, ids: mintedIds(location.ids, String(engine.nextAssignment)) })
  return { engine: started.state, assignment: started.assignment }
}

export const bindExecution = <D, L extends string, C extends string>(memory: Memory<D, L, C>, lane: L, assignment: Assignment, session: Session, phase: ExecutionBinding["phase"] = "running"): Memory<D, L, C> =>
  ({ ...memory, bindings: { ...memory.bindings, [lane]: { sessionId: session.id, assignmentId: assignment.id, phase } }, lastAssignments: { ...memory.lastAssignments, [session.id]: { lane, assignmentId: assignment.id, head: assignment.scope } } })

export const abandonAssignment = (engine: Ledger, assignment: Assignment, abandonedFor: Abandonment): Ledger => abandon(engine, { route: assignment.route, assignmentId: assignment.id, abandonedFor })
export const reviveAssignment = (engine: Ledger, assignment: Assignment): Ledger => revive(engine, { route: assignment.route, assignmentId: assignment.id })
export const creditAssignment = (engine: Ledger, assignment: Assignment, scope: string): Ledger => complete(engine, { route: assignment.route, assignmentId: assignment.id, scope })
export const creditOrContinue = (engine: Ledger, assignment: Assignment, scope: string): Ledger =>
  assignment.status === "completed" ? continueCredit(engine, { route: assignment.route, assignmentId: assignment.id, scope }) : creditAssignment(engine, assignment, scope)
