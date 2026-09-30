// The old North records remain readable while Day moves to independent
// Goals. This idempotent migration preserves their revisions and explicitly
// attaches only blocks that previously inherited a project North.

import { createHash } from "node:crypto"

import type { BlockName } from "./block"
import type { Goal } from "./goal"
import type { Items } from "./lib/published-items"
import type { State } from "./memory"
import type { North } from "./north"
import { projectOf } from "./start"

export const legacyGoalId = (key: string): string => `legacy-${createHash("sha256").update(key).digest("hex")}`
const scopeKey = (north: North): string => `${north.scope.kind}:${north.scope.id}`
const idOf = (north: North): string => legacyGoalId(scopeKey(north))

const publishedRepository = (north: North, items: Items): string | undefined => {
  if (north.scope.kind === "repo") return north.scope.id
  if (north.scope.kind !== "project") return undefined
  const repository = items.items.find((item) => item.kind === "project" && item.id === north.scope.id)?.repository
  return repository === undefined || repository === "" ? undefined : repository
}

const fromNorth = (north: North, items: Items): Goal => {
  const repository = publishedRepository(north, items)
  return {
    id: idOf(north), line: north.line,
    ...(repository === undefined ? {} : { repository }),
    agreedAt: north.agreedAt, revision: north.revision,
    history: north.history.map((entry) => ({ ...entry })),
  }
}

/** Only a project North guided a block's Worker in the legacy brief. */
const inheritedId = (name: BlockName, norths: readonly North[], items: Items): string | undefined => {
  const project = projectOf(name, items)
  const north = norths.find((entry) => entry.scope.kind === "project" && entry.scope.id === project)
  return north === undefined ? undefined : idOf(north)
}

const goalsWithLegacyNorths = (state: State, items: Items): Goal[] => {
  let goals = state.goals
  for (const north of state.norths) {
    const id = idOf(north)
    const standing = goals.find((goal) => goal.id === id)
    const repository = publishedRepository(north, items)
    if (standing === undefined) goals = [...goals, fromNorth(north, items)]
    else if (standing.repository === undefined && repository !== undefined) goals = goals.map((goal) => goal.id === id ? { ...goal, repository } : goal)
  }
  return goals
}

const withInheritedGoals = <T extends { name: BlockName; goalId?: string }>(entries: T[], norths: readonly North[], items: Items): T[] => {
  let changed = false
  const attached = entries.map((entry) => {
    if (entry.goalId !== undefined) return entry
    const goalId = inheritedId(entry.name, norths, items)
    if (goalId === undefined) return entry
    changed = true
    return { ...entry, goalId }
  })
  return changed ? attached : entries
}

const startsWithInheritedGoals = (state: State, blocks: State["blocks"], later: State["later"]): State["starts"] => {
  const attached = new Map([...blocks, ...later].flatMap((entry) => entry.goalId === undefined ? [] : [[entry.id, entry.goalId] as const]))
  let changed = false
  const starts = state.starts.map((start) => {
    const goalId = attached.get(start.block)
    if (start.goalId !== undefined || goalId === undefined) return start
    changed = true
    return { ...start, goalId }
  })
  return changed ? starts : state.starts
}

export const migrateLegacyGoals = (state: State, items: Items): State => {
  if (state.norths.length === 0) return state
  const goals = goalsWithLegacyNorths(state, items)
  const blocks = withInheritedGoals(state.blocks, state.norths, items)
  const later = withInheritedGoals(state.later, state.norths, items)
  const starts = startsWithInheritedGoals(state, blocks, later)
  return goals === state.goals && blocks === state.blocks && later === state.later && starts === state.starts
    ? state : { ...state, goals, blocks, later, starts }
}
