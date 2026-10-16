
import type { AssigneeChoice, Clause, CycleChoice, Filter, ProjectChoice, Status } from "./contract"

export type LinearFilter = Record<string, unknown>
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

const isNamed = (choice: ProjectChoice): choice is string => typeof choice === "string"

const projectClause = (projects: readonly ProjectChoice[]): LinearFilter[] => {
  const names = projects.filter(isNamed)
  const ids = projects.flatMap((choice) => (isNamed(choice) ? [] : [choice.id]))
  const asked: LinearFilter[] = [...(names.length === 0 ? [] : [{ project: { name: { in: names } } }]), ...(ids.length === 0 ? [] : [{ project: { id: { in: ids } } }])]
  return asked.length < 2 ? asked : [{ or: asked }]
}

const facetsOf = (clause: Clause, states: StateOfStatus): LinearFilter[] => [
  ...assigneeClause(clause.assignee),
  ...cycleClause(clause.cycle),
  ...statusClause(clause.status, states),
  ...projectClause(clause.project),
]

const isUnconstrained = (facets: LinearFilter[]): boolean => facets.length === 0

export const filterOf = (filter: Filter, team: string, states: StateOfStatus): LinearFilter => {
  const teamClause: LinearFilter = { team: { key: { eq: team } } }
  const clauses = filter.clauses.map((clause) => facetsOf(clause, states))
  if (clauses.length === 0 || clauses.some(isUnconstrained)) return { and: [teamClause] }
  return { and: [teamClause, { or: clauses.map((facets) => ({ and: facets })) }] }
}
