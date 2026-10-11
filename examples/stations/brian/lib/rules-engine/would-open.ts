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

type Reached<S, E> = { state: S; moves: string[]; evaluation: E }

export const wouldOpen = <S, E extends ObligationEvaluation>(state: S, moves: readonly Move<S>[], evaluate: (state: S) => E, starts: (evaluation: E) => boolean, changedPaths: (before: S, after: S) => readonly string[], depth: number): Opening[] => {
  const start: Reached<S, E> = { state, moves: [], evaluation: evaluate(state) }
  if (starts(start.evaluation)) return []
  const openings: Opening[] = []
  const isCovered = (taken: readonly string[]) => openings.some((opening) => opening.moves.every((name) => taken.filter((move) => move === name).length >= opening.moves.filter((move) => move === name).length))
  let frontier = [start]
  for (let step = 0; step < depth; step += 1) {
    const next: Reached<S, E>[] = []
    for (const at of frontier) {
      for (const move of moves) {
        const taken = [...at.moves, move.name]
        if (!isCovered(taken)) {
          const after = move.apply(at.state)
          if (changedPaths(at.state, after).length > 0) {
            const reached = { state: after, moves: taken, evaluation: evaluate(after) }
            if (starts(reached.evaluation)) openings.push({ moves: taken, diff: diff(start.evaluation, reached.evaluation) })
            else next.push(reached)
          }
        }
      }
    }
    frontier = next
  }
  return openings
}
