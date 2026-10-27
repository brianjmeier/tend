import type { Filter, FilterAdapter, FilterClause as KitClause, StoredFilter } from "./lib/filter-kit"
import { CHOICES, FACET_ICON, FACET_LABEL, FACET_WORD } from "./command-center"
import { FACETS, type Facet, type FilterClause, type FilterState } from "./presentation"
import type { Status } from "./sources/contract"

const UNCHOSEN = new Set(["anyone", "any"])

const ANY_WORD: Readonly<Record<Facet, string>> = { assignee: "Anyone", cycle: "Any", status: "Any", project: "Any" }

export const backlogFilter = (state: FilterState): FilterAdapter<never> => ({
  title: "Backlog filters",
  placeholder: "Choose a filter…",
  facets: FACETS.map((facet) => ({ id: facet, label: FACET_LABEL[facet], icon: FACET_ICON[facet], multi: facet === "status", any: ANY_WORD[facet] })),
  choices: (facet) => CHOICES[facet as Facet](state).filter((choice) => !UNCHOSEN.has(choice.value)),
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
  saved: state.saved === undefined ? null : filterOfClauses(state.saved),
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
