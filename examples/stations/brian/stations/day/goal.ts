// goal.ts — an independent named Goal. Its id, not a project or repository,
// owns its revision history. Blocks may point to one Goal by id; any number
// may point to the same one. A repository is optional station, never identity.

import { titleOf } from "./block"
import { boundedLine, isRecord, isTimestamp } from "./lib/decode"
import { lineOf, refersTo } from "./log"
import type { State } from "./memory"
import { writtenOf, type Instant } from "./time"
import { acted, LATER_UNTOUCHED } from "./undo"

export type GoalLine = { line: string; at: Instant; proposedBy?: string }
export type Goal = { id: string; line: string; repository?: string; agreedAt: Instant; revision: number; history: GoalLine[] }

const MAX_LINE = 200
const STORE = "day.json"

export const goalOf = (goals: readonly Goal[], id: string): Goal | null => goals.find((goal) => goal.id === id) ?? null

const readLine = (line: string): string => {
  if (!boundedLine(line, MAX_LINE)) throw new Error(`A Goal is one line of at most ${MAX_LINE} characters, with nothing around it.`)
  return line
}

export const createGoal = (goals: readonly Goal[], input: { id: string; line: string; repository?: string; at: Instant; proposedBy?: string }): Goal[] => {
  if (!boundedLine(input.id, MAX_LINE)) throw new Error("A Goal id is one nonempty line of at most 200 characters.")
  if (goalOf(goals, input.id) !== null) throw new Error(`Goal ${input.id} already exists.`)
  const line = readLine(input.line)
  if (input.repository !== undefined && !boundedLine(input.repository, MAX_LINE)) throw new Error("A Goal repository is one nonempty line of at most 200 characters.")
  const history: GoalLine[] = [{ line, at: input.at, ...(input.proposedBy === undefined ? {} : { proposedBy: input.proposedBy }) }]
  return [...goals, { id: input.id, line, ...(input.repository === undefined ? {} : { repository: input.repository }), agreedAt: input.at, revision: 1, history }]
}

export const reviseGoal = (goals: readonly Goal[], id: string, written: string, at: Instant, proposedBy?: string): Goal[] => {
  const standing = goalOf(goals, id)
  if (standing === null) throw new Error(`There is no Goal ${id} to revise.`)
  const line = readLine(written)
  if (line === standing.line) return [...goals]
  const revised: Goal = {
    ...standing, line, agreedAt: at, revision: standing.revision + 1,
    history: [...standing.history, { line, at, ...(proposedBy === undefined ? {} : { proposedBy }) }],
  }
  return goals.map((goal) => goal.id === id ? revised : goal)
}

/** Attach exactly one Goal to a block, or remove the attachment; one Day Undo step. */
export const attachGoal = (state: State, blockId: string, goalId: string | null, at: Instant): State => {
  const block = state.blocks.find((entry) => entry.id === blockId)
  if (block === undefined) throw new Error(`There is no block ${blockId} in the day.`)
  if (goalId !== null && goalOf(state.goals, goalId) === null) throw new Error(`There is no Goal ${goalId} to attach.`)
  if ((block.goalId ?? null) === goalId) return state
  const { goalId: _old, ...rest } = block
  const attached = { ...rest, ...(goalId === null ? {} : { goalId }) }
  const words = goalId === null ? `Goal removed from ${titleOf(block.name)}` : `Goal attached to ${titleOf(block.name)}`
  const next = { ...state, blocks: state.blocks.map((entry) => entry.id === blockId ? attached : entry), log: [...state.log, lineOf(at, words, refersTo(blockId))] }
  return acted(state, next, { what: words, before: [block], after: [attached], later: LATER_UNTOUCHED }, at)
}

export const encodeGoal = (goal: Goal) => ({
  id: goal.id, line: goal.line, ...(goal.repository === undefined ? {} : { repository: goal.repository }),
  agreedAt: writtenOf(goal.agreedAt), revision: goal.revision,
  history: goal.history.map((entry) => ({ line: entry.line, at: writtenOf(entry.at), ...(entry.proposedBy === undefined ? {} : { proposedBy: entry.proposedBy }) })),
})

const isHistoryLine = (value: unknown): value is { line: string; at: string; proposedBy?: string } =>
  isRecord(value) && boundedLine(value.line, MAX_LINE) && isTimestamp(value.at) && (value.proposedBy === undefined || boundedLine(value.proposedBy, MAX_LINE))

const isWrittenGoal = (value: unknown): value is ReturnType<typeof encodeGoal> =>
  isRecord(value) && boundedLine(value.id, MAX_LINE) && boundedLine(value.line, MAX_LINE) &&
  (value.repository === undefined || boundedLine(value.repository, MAX_LINE)) && isTimestamp(value.agreedAt) &&
  typeof value.revision === "number" && Number.isSafeInteger(value.revision) && value.revision > 0 &&
  Array.isArray(value.history) && value.history.every(isHistoryLine) && value.history.length === value.revision &&
  value.history.at(-1)?.line === value.line && value.history.at(-1)?.at === value.agreedAt

export const decodeGoal = (value: unknown): Goal => {
  if (!isWrittenGoal(value)) throw new Error(`A Goal in ${STORE} is not one: an id, one line, and a matching revision history of UTC instants.`)
  return {
    id: value.id, line: value.line, ...(value.repository === undefined ? {} : { repository: value.repository }),
    agreedAt: Date.parse(value.agreedAt), revision: value.revision,
    history: value.history.map((entry) => ({ line: entry.line, at: Date.parse(entry.at), ...(entry.proposedBy === undefined ? {} : { proposedBy: entry.proposedBy }) })),
  }
}
