// linear-filter.ts — the saved filter as Linear's filter object: `and: [team, or: [clause…]]`, each clause an `and` of the facets it names. Pure. Imports contract.

import type { AssigneeChoice, Clause, CycleChoice, Filter, Status } from "./contract"

export type LinearFilter = Record<string, unknown>
/** The team's states as the filter needs them: which of them read as each status. */
export type StateOfStatus = readonly { id: string; status: Status }[]

const ASSIGNEE_CLAUSE: Readonly<Record<Exclude<AssigneeChoice, { id: string }>, LinearFilter[]>> = {
  me: [{ assignee: { isMe: { eq: true } } }],
  unassigned: [{ assignee: { null: true } }],
  anyone: [],
}
const assigneeClause = (choice: AssigneeChoice): LinearFilter[] =>
  typeof choice === "string" ? ASSIGNEE_CLAUSE[choice] : [{ assignee: { id: { eq: choice.id } } }]

const CYCLE_CLAUSE: Readonly<Record<Exclude<CycleChoice, { number: number }>, LinearFilter[]>> = {
  current: [{ cycle: { isActive: { eq: true } } }],
  next: [{ cycle: { isNext: { eq: true } } }],
  previous: [{ cycle: { isPrevious: { eq: true } } }],
  any: [],
}
const cycleClause = (choice: CycleChoice): LinearFilter[] =>
  typeof choice === "string" ? CYCLE_CLAUSE[choice] : [{ cycle: { number: { eq: choice.number } } }]

const statusClause = (statuses: readonly Status[], states: StateOfStatus): LinearFilter[] =>
  statuses.length === 0 ? [] : [{ state: { id: { in: states.filter((state) => statuses.includes(state.status)).map((state) => state.id) } } }]

/** Projects are named, as the facets list them and the chips draw them. */
const projectClause = (projects: readonly string[]): LinearFilter[] => (projects.length === 0 ? [] : [{ project: { name: { in: [...projects] } } }])

/** The facets a clause names, each as Linear says it. */
export const facetsOf = (clause: Clause, states: StateOfStatus): LinearFilter[] => [
  ...assigneeClause(clause.assignee),
  ...cycleClause(clause.cycle),
  ...statusClause(clause.status, states),
  ...projectClause(clause.project),
]

const isUnconstrained = (facets: LinearFilter[]): boolean => facets.length === 0

/** The whole team narrowed by the filter: a clause naming nothing widens the union to the team, and no clause at all is the team. */
export const filterOf = (filter: Filter, team: string, states: StateOfStatus): LinearFilter => {
  const teamClause: LinearFilter = { team: { key: { eq: team } } }
  const clauses = filter.clauses.map((clause) => facetsOf(clause, states))
  if (clauses.length === 0 || clauses.some(isUnconstrained)) return { and: [teamClause] }
  return { and: [teamClause, { or: clauses.map((facets) => ({ and: facets })) }] }
}
