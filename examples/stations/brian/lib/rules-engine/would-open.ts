import { pathsIntersect } from "./check"
import type { ObligationEvaluation, ObligationId, Standing } from "./ledger"

export type EvaluationDiff = {
  clearedChecks: string[]
  newBlockers: string[]
  newlyOwed: Standing[]
  noLongerOwed: Standing[]
  newlyAssigned: Standing[]
  newlySatisfied: Standing[]
}

const sameId = (left: ObligationId, right: ObligationId) => {
  if (typeof left === "string" || typeof right === "string") return left === right
  return left.mint === right.mint
}
const added = (before: readonly Standing[], after: readonly Standing[]) => after.filter((entry) => !before.some((old) => sameId(old.id, entry.id)))

export const diff = (before: ObligationEvaluation, after: ObligationEvaluation): EvaluationDiff => ({
  clearedChecks: after.checks.filter((check) => check.passed && before.checks.some((old) => old.name === check.name && !old.passed)).map((check) => check.name),
  newBlockers: after.checks.filter((check) => !check.passed && before.checks.some((old) => old.name === check.name && old.passed)).map((check) => check.name),
  newlyOwed: added(before.outstanding, after.outstanding),
  noLongerOwed: added(after.outstanding, before.outstanding),
  newlyAssigned: added(before.assigned, after.assigned),
  newlySatisfied: added(before.satisfied, after.satisfied),
})

export type Move<S> = { name: string; apply: (state: S) => S }
export type Opening = { moves: string[]; diff: EvaluationDiff }

export const wouldOpen = <S, E extends ObligationEvaluation>(state: S, moves: readonly Move<S>[], evaluate: (state: S) => E, starts: (evaluation: E) => boolean, failingReads: readonly string[], changedPaths: (before: S, after: S) => readonly string[]): Opening[] => {
  const before = evaluate(state)
  if (starts(before)) return []
  const relevant = moves.map((move) => ({ move, state: move.apply(state) })).filter((entry) =>
    failingReads.includes("") || changedPaths(state, entry.state).some((path) => failingReads.some((read) => pathsIntersect(read, path))),
  )
  const openings: Opening[] = []
  const held: typeof relevant = []
  for (const entry of relevant) {
    const after = evaluate(entry.state)
    if (starts(after)) openings.push({ moves: [entry.move.name], diff: diff(before, after) })
    else held.push(entry)
  }
  for (let left = 0; left < held.length; left += 1) {
    for (let right = left + 1; right < held.length; right += 1) {
      const first = held[left]!
      const second = held[right]!
      const after = evaluate(second.move.apply(first.state))
      if (starts(after)) openings.push({ moves: [first.move.name, second.move.name], diff: diff(before, after) })
    }
  }
  return openings
}
