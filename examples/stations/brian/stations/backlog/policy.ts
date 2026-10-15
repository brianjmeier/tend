import { evaluateObligations, generationOf, minted, obligations, type Ledger, type Location, type ObligationEvaluation, type ObligationId } from "./lib/rules-engine"
import type { AccountingSelection, ReportIdentity } from "./lib/lanes/bridge"
import { specLane, startLane } from "./lanes"
import { hasBuildFailedHere, isSpeccedOnSource } from "./rules"
import { pressSkip } from "./lib/lanes/lane"
import type { Facts, LaneName, Report, Subject } from "./memory"

export type WorkLane = "spec" | "start"

export const reportIdentityOf = (report: Report): ReportIdentity =>
  report.assignmentId === undefined ? { kind: "missing" } : { kind: "assigned", assignmentId: report.assignmentId, phase: report.kind === "ready" || (report.kind === "spec" && !report.land) ? "initial" : "either" }

type StartFacts = { subject: Subject; spec: ObligationEvaluation; id: ObligationId }
const specAssignmentIds = (f: StartFacts) => f.spec.assigned.flatMap((standing) => standing.assignmentIds)
const START_OWED = obligations<StartFacts>([
  { name: "builder", when: () => true, owed: (f) => [{ id: f.id, reason: "Start builder" }] },
  { name: "rebuild", when: (f) => hasBuildFailedHere(f.subject), owed: (f) => [{ id: `start:${f.subject.ticket.id}:rebuild:${f.subject.memory.failedCount}`, reason: "the builder failed; build again" }] },
], [{
  name: "specNotOwed",
  holds: (f) => f.spec.outstanding.length === 0 && f.spec.assigned.length === 0,
  skip: pressSkip((f: StartFacts) => f.subject),
  reason: () => "no spec",
}], specAssignmentIds)

const laneOf = (name: WorkLane) => name === "spec" ? specLane : startLane
export const routeOf = (subject: Subject, lane: WorkLane) => `backlog:${lane}:${subject.ticket.id}`
const locationOf = (subject: Subject, lane: WorkLane) => ({ route: routeOf(subject, lane), scope: subject.ticket.id })

export const evaluateWork = (subject: Subject, lane: WorkLane, ledger: Ledger, me: string): ObligationEvaluation => {
  const location = locationOf(subject, lane)
  const generation = generationOf(ledger, location.route)
  const base = `${lane}:${subject.ticket.id}`
  const isSpecOnTicket = lane === "spec" && generation === 0 && isSpeccedOnSource(subject) && !ledger.assignments.some((assignment) => assignment.route === location.route && assignment.ids.includes(base))
  return evaluateObligations({
    checks: laneOf(lane).rules,
    obligations: (facts: Subject) => {
      if (isSpecOnTicket) return { owed: [], suspended: null }
      const manualRestart = lane === "start" && facts.memory.pressed && facts.memory.pressedFor === "start" && facts.memory.pending === "start" && ledger.receipts.some((receipt) => receipt.route === location.route && receipt.generation === generation && receipt.scope === location.scope && receipt.id === base)
      const id: ObligationId = manualRestart ? minted(`${base}:manual:`) : base
      if (lane === "start") return START_OWED({ subject: facts, spec: evaluateWork(facts, "spec", ledger, me), id })
      return { owed: [{ id, reason: "Spec ticket" }], suspended: null }
    },
  }, subject, me, ledger, location)
}

export const factsOf = (subject: Subject, ledger: Ledger, me: string): Facts => {
  const spec = evaluateWork(subject, "spec", ledger, me)
  return { ...subject, isSpecced: spec.outstanding.length === 0 && spec.assigned.length === 0 }
}

export function assignmentFor(subject: Subject, lane: WorkLane, ledger: Ledger, me: string): (Location & { ids: readonly ObligationId[] }) | null
export function assignmentFor(subject: Subject, lane: LaneName, ledger: Ledger, me: string): AccountingSelection
export function assignmentFor(subject: Subject, lane: LaneName, ledger: Ledger, me: string): AccountingSelection {
  if (lane === "cleanup") return { kind: "identity" }
  const evaluated = evaluateWork(subject, lane, ledger, me)
  return evaluated.outstanding.length === 0 ? null : { route: evaluated.route, scope: evaluated.scope, ids: evaluated.outstanding.map((item) => item.id) }
}
