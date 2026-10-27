import type { Filter, FilterAdapter, FilterChoice, FilterClause as KitClause, IconName, StoredFilter } from "tend/kit"

import { assigneeWord, capitalized, FACETS, projectWord, statusWordsOf, STATUS_WORD, type Facet, type FilterChoices, type FilterClause, type FilterState } from "./presentation"
import { STATUSES, type Status } from "./sources/contract"

const RELATIVES = ["current", "next", "previous"] as const

const FACET_WORD: Readonly<Record<Facet, (value: string | readonly Status[], choices: FilterChoices | undefined) => string>> = {
  assignee: (value, choices) => assigneeWord(String(value), choices),
  cycle: (value) => capitalized(String(value)),
  status: (value) => statusWordsOf(value as readonly Status[]),
  project: (value, choices) => projectWord(String(value), choices),
}

const cycleChoices = (filter: FilterState): FilterChoice[] => {
  const cycles = filter.choices?.cycles ?? []
  const numberOf = (relative: string) => cycles.find((cycle) => cycle.relative === relative)?.number
  return [
    ...RELATIVES.map((relative) => ({ value: relative, title: capitalized(relative), ...(numberOf(relative) === undefined ? {} : { subtitle: `Cycle ${numberOf(relative)}` }) })),
    ...cycles.map((cycle) => ({ value: String(cycle.number), title: String(cycle.number), subtitle: [cycle.starts, cycle.ends].filter((date) => date !== undefined).join(" → ") || "a cycle by number" })),
  ]
}

const CHOICES: Readonly<Record<Facet, (filter: FilterState) => FilterChoice[]>> = {
  assignee: (filter) => [
    { value: "me", title: "Me" },
    ...(filter.choices?.assignees ?? []).map((assignee) => ({ value: assignee.id, title: assigneeWord(assignee.name) })),
    { value: "unassigned", title: "Unassigned" },
  ],
  cycle: cycleChoices,
  status: () => STATUSES.map((status) => ({ value: status, title: STATUS_WORD[status] })),
  project: (filter) => (filter.choices?.projects ?? []).map((project) => ({ value: project.id, title: project.name })),
}

const FACET_ICON: Readonly<Record<Facet, IconName>> = { assignee: "users", cycle: "clock", status: "list", project: "package" }
const FACET_LABEL: Readonly<Record<Facet, string>> = { assignee: "Assignee", cycle: "Cycle", status: "Status", project: "Project" }

const ANY_WORD: Readonly<Record<Facet, string>> = { assignee: "Anyone", cycle: "Any", status: "Any", project: "Any" }

export const backlogFilter = (state: FilterState): FilterAdapter<never> => ({
  title: "Backlog filters",
  placeholder: "Choose a filter…",
  facets: FACETS.map((facet) => ({ id: facet, label: FACET_LABEL[facet], icon: FACET_ICON[facet], multi: facet === "status", any: ANY_WORD[facet] })),
  choices: (facet) => CHOICES[facet as Facet](state),
  word: (facet, value) => FACET_WORD[facet as Facet](facet === "status" ? [value as Status] : value, state.choices),
  options: [],
  clauses: "many",
  matching: { kind: "query" },
})

const kitClauseOf = (clause: FilterClause): KitClause => ({
  ...(clause.assignee === undefined ? {} : { assignee: [clause.assignee] }),
  ...(clause.cycle === undefined ? {} : { cycle: [clause.cycle] }),
  ...(clause.status === undefined ? {} : { status: clause.status }),
  ...(clause.project === undefined ? {} : { project: [clause.project] }),
})

const filterOfClauses = (clauses: readonly FilterClause[]): Filter => ({ clauses: clauses.map(kitClauseOf), text: "", options: {} })

export const storedOfDraw = (state: FilterState): StoredFilter => ({
  current: filterOfClauses(state.current),
  saved: null,
})

const single = (clause: KitClause, facet: Facet): string | undefined => clause[facet]?.[0]

export const drawnClausesOf = (filter: Filter): FilterClause[] =>
  filter.clauses.map((clause) => {
    const assignee = single(clause, "assignee")
    const cycle = single(clause, "cycle")
    const project = single(clause, "project")
    return {
      ...(assignee === undefined ? {} : { assignee }),
      ...(cycle === undefined ? {} : { cycle }),
      status: (clause.status ?? []) as Status[],
      ...(project === undefined ? {} : { project }),
    }
  })
