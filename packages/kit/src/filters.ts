import type { IconName } from "../../protocol/src/wire-vocabulary"
import type { CommandCenterItem, CommandCenterMode, CommandCenterSection } from "./view"

import type { Filter, FilterClause, StoredFilter } from "../../protocol/src/page-filters"

export type { Filter, FilterClause, StoredFilter }

export type PageFilterStore = {
  readonly read: (page: string) => Promise<StoredFilter | null>
  readonly write: (page: string, stored: StoredFilter) => Promise<void>
}

export type FilterFacet = {
  readonly id: string
  readonly label: string
  readonly icon: IconName
  readonly multi: boolean
  readonly any: string
}

export type FilterChoice = { readonly value: string; readonly title: string; readonly subtitle?: string }

export type FilterOption = {
  readonly id: string
  readonly label: string
  readonly icon: IconName
  readonly choices: readonly FilterChoice[]
  readonly initial: string
}

export type FilterMatching<Item> =
  | { readonly kind: "items"; readonly values: (item: Item, facet: string) => readonly string[]; readonly text: ((item: Item) => readonly string[]) | null }
  | { readonly kind: "query" }

export type FilterAdapter<Item> = {
  readonly title: string
  readonly placeholder: string
  readonly facets: readonly FilterFacet[]
  readonly choices: (facet: string) => readonly FilterChoice[]
  readonly word: (facet: string, value: string) => string
  readonly options: readonly FilterOption[]
  readonly clauses: "one" | "many"
  readonly matching: FilterMatching<Item>
}

export const EMPTY_FILTER: Filter = { clauses: [], text: "", options: {} }

export const EMPTY_STORED_FILTER: StoredFilter = { current: EMPTY_FILTER, saved: null }

export const searchText = (value: string): string =>
  value.normalize("NFKD").replace(/\p{Diacritic}/gu, "").replace(/[@#]/g, "").toLowerCase()

export const searchTerms = (query: string): readonly string[] => searchText(query).trim().split(/\s+/).filter(Boolean)

const termsMatch = (text: string, terms: readonly string[]): boolean => {
  const folded = searchText(text)
  return terms.every((term) => folded.includes(term))
}

const filledClauses = (filter: Filter): FilterClause[] =>
  filter.clauses
    .map((clause) => Object.fromEntries(Object.entries(clause).filter(([, values]) => values.length > 0)))
    .filter((clause) => Object.keys(clause).length > 0)

const optionOf = (filter: Filter, option: FilterOption): string => {
  const held = filter.options[option.id]
  return option.choices.some((choice) => choice.value === held) ? held! : option.initial
}

export const filterOption = <Item>(adapter: FilterAdapter<Item>, filter: Filter, id: string): string => {
  const option = adapter.options.find((candidate) => candidate.id === id)
  if (option === undefined) throw new Error(`The filter has no option "${id}".`)
  return optionOf(filter, option)
}

const normalized = <Item>(adapter: FilterAdapter<Item>, filter: Filter): string =>
  JSON.stringify({
    clauses: filledClauses(filter).map((clause) => Object.fromEntries(Object.entries(clause).sort(([left], [right]) => left.localeCompare(right)).map(([facet, values]) => [facet, [...values].sort()]))),
    text: filter.text.trim(),
    options: adapter.options.map((option) => optionOf(filter, option)),
  })

export const sameFilter = <Item>(adapter: FilterAdapter<Item>, left: Filter, right: Filter): boolean =>
  normalized(adapter, left) === normalized(adapter, right)

export const isFiltering = <Item>(adapter: FilterAdapter<Item>, filter: Filter): boolean =>
  !sameFilter(adapter, filter, EMPTY_FILTER)

export const isDefaultFilter = <Item>(adapter: FilterAdapter<Item>, stored: StoredFilter): boolean =>
  sameFilter(adapter, stored.current, stored.saved ?? EMPTY_FILTER)

export const narrowsItems = (filter: Filter): boolean =>
  filledClauses(filter).length > 0 || filter.text.trim() !== ""

export const matchFilter = <Item>(adapter: FilterAdapter<Item>, filter: Filter, item: Item): boolean => {
  const { matching } = adapter
  if (matching.kind === "query") throw new Error(`${adapter.title} filters through its query, not item by item.`)
  const clauses = filledClauses(filter)
  const facetsHold = clauses.length === 0 || clauses.some((clause) =>
    Object.entries(clause).every(([facet, values]) => {
      const held = new Set(matching.values(item, facet).map(searchText))
      return values.some((value) => held.has(searchText(value)))
    }))
  if (!facetsHold) return false
  const terms = searchTerms(filter.text)
  if (terms.length === 0) return true
  const fields = (matching.text?.(item) ?? []).map(searchText)
  return terms.every((term) => fields.some((field) => field.includes(term)))
}

const valuesOf = (clause: FilterClause | undefined, facet: string): readonly string[] => clause?.[facet] ?? []

const wordsOf = <Item>(adapter: FilterAdapter<Item>, facet: FilterFacet, values: readonly string[]): string =>
  values.length === 0 ? facet.any : values.map((value) => adapter.word(facet.id, value)).join(", ")

export type FilterWord = { readonly clause: number; readonly text: string }

export const filterWords = <Item>(adapter: FilterAdapter<Item>, filter: Filter): readonly FilterWord[] => [
  ...filledClauses(filter).flatMap((clause, at) => adapter.facets.flatMap((facet) => {
    const values = valuesOf(clause, facet.id)
    return values.length === 0 ? [] : [{ clause: at, text: `${facet.label} · ${wordsOf(adapter, facet, values)}` }]
  })),
  ...(filter.text.trim() === "" ? [] : [{ clause: -1, text: `Search · ${filter.text.trim()}` }]),
  ...adapter.options.flatMap((option) => {
    const value = optionOf(filter, option)
    const choice = option.choices.find((held) => held.value === value)!
    return value === option.initial ? [] : [{ clause: -1, text: `${option.label} · ${choice.title}` }]
  }),
]

export const filterCount = <Item>(adapter: FilterAdapter<Item>, filter: Filter): number => filterWords(adapter, filter).length

const withValue = (clause: FilterClause, facet: FilterFacet, value: string): FilterClause => {
  const held = valuesOf(clause, facet.id)
  const next = facet.multi
    ? held.includes(value) ? held.filter((kept) => kept !== value) : [...held, value]
    : held.includes(value) ? [] : [value]
  return { ...clause, [facet.id]: next }
}

const clausesOf = (filter: Filter): readonly FilterClause[] => (filter.clauses.length === 0 ? [{}] : filter.clauses)

const BACK_TITLE = "Back to filters"

export function filterCommandCenter<Item>(adapter: FilterAdapter<Item>, stored: StoredFilter, onChange: (next: StoredFilter) => void, query?: string): CommandCenterMode {
  return modesOf(adapter, onChange)(stored).main(query)
}

const modesOf = <Item>(adapter: FilterAdapter<Item>, onChange: (next: StoredFilter) => void) => {
  const build = (stored: StoredFilter) => {
    const { current } = stored
    const clauses = clausesOf(current)
    const changed = (filter: Filter): StoredFilter => {
      const next = { ...stored, current: filter }
      onChange(next)
      return next
    }
    const back = (parentQuery: string): CommandCenterItem => ({
      id: "filters:back", title: BACK_TITLE, subtitle: "Choices apply immediately", icon: "chevron_l",
      onSelect: () => main(parentQuery),
    })

    const choose = (at: number, facet: FilterFacet, value: string): StoredFilter =>
      changed({ ...current, clauses: clauses.map((clause, index) => (index === at ? withValue(clause, facet, value) : clause)) })

    const valueRows = (at: number, facet: FilterFacet, terms: readonly string[], after: (next: StoredFilter) => CommandCenterMode): CommandCenterItem[] => {
      const held = valuesOf(clauses[at], facet.id)
      const anyRow: CommandCenterItem[] = facet.multi ? [] : [{
        id: `${at}:${facet.id}:`, title: facet.any, icon: facet.icon, checked: held.length === 0,
        onSelect: () => after(changed({ ...current, clauses: clauses.map((clause, index) => (index === at ? { ...clause, [facet.id]: [] } : clause)) })),
      }]
      const rows = adapter.choices(facet.id).map((choice): CommandCenterItem => ({
        id: `${at}:${facet.id}:${choice.value}`, title: choice.title, ...(choice.subtitle === undefined ? {} : { subtitle: choice.subtitle }), icon: facet.icon,
        checked: held.includes(choice.value),
        onSelect: () => after(choose(at, facet, choice.value)),
      }))
      return [...anyRow, ...rows]
        .filter((row) => terms.length === 0 || termsMatch(`${row.title} ${row.subtitle ?? ""}`, terms))
        .sort((left, right) => Number(right.checked === true) - Number(left.checked === true))
    }

    const facetMode = (at: number, facet: FilterFacet, parentQuery: string): CommandCenterMode => ({
      title: clauses.length === 1 ? `Filter by ${facet.label.toLowerCase()}` : `Filter by ${facet.label.toLowerCase()} · clause ${at + 1}`,
      placeholder: `${facet.label}…`,
      search: (text) => [
        { label: "Navigation", rows: [back(parentQuery)] },
        { label: facet.label, rows: valueRows(at, facet, searchTerms(text), (next) => (facet.multi ? build(next).facetMode(at, facet, parentQuery) : build(next).main())) },
      ],
    })

    const facetRows = (at: number, terms: readonly string[], text: string): CommandCenterItem[] =>
      adapter.facets.filter((facet) => terms.length === 0 || termsMatch(facet.label, terms)).map((facet) => ({
        id: `${at}:filter:${facet.id}`, title: facet.label, subtitle: wordsOf(adapter, facet, valuesOf(clauses[at], facet.id)), icon: facet.icon,
        onSelect: () => facetMode(at, facet, text),
      }))

    const orRows = (terms: readonly string[]): CommandCenterItem[] => {
      if (adapter.clauses === "one") return []
      const last = clauses[clauses.length - 1]!
      const row: CommandCenterItem = {
        id: "filters:or", title: "Add an “or” clause", subtitle: "Show what matches either", icon: "plus",
        disabled: Object.values(last).every((values) => values.length === 0),
        onSelect: () => build(changed({ ...current, clauses: [...clauses, {}] })).main(),
      }
      return terms.length === 0 || termsMatch(`${row.title} or`, terms) ? [row] : []
    }

    const clauseSections = (terms: readonly string[], text: string): CommandCenterSection[] => {
      const [word, ...rest] = terms
      const facet = adapter.facets.find((candidate) => searchText(candidate.id) === word || searchText(candidate.label) === word)
      const sections = clauses.map((_, at) => ({
        label: at === 0 ? "Filters" : "or",
        rows: facet === undefined ? facetRows(at, terms, text) : valueRows(at, facet, rest, (next) => build(next).main()),
      }))
      const last = sections[sections.length - 1]!
      return [...sections.slice(0, -1), { ...last, rows: [...last.rows, ...orRows(terms)] }]
    }

    const matchRows = (terms: readonly string[]): CommandCenterItem[] => {
      if (terms.length === 0) return []
      return adapter.facets.flatMap((facet) => adapter.choices(facet.id)
        .filter((choice) => termsMatch(`${choice.title} ${choice.subtitle ?? ""}`, terms))
        .map((choice) => ({
          id: `match:${facet.id}:${choice.value}`, title: choice.title, subtitle: choice.subtitle === undefined ? facet.label : `${facet.label} · ${choice.subtitle}`, icon: facet.icon,
          checked: valuesOf(clauses[0], facet.id).includes(choice.value),
          onSelect: () => build(choose(0, facet, choice.value)).main(),
        })))
        .slice(0, 24)
    }

    const textRows = (text: string): CommandCenterItem[] => {
      if (adapter.matching.kind === "query" || adapter.matching.text === null) return []
      const words = text.trim()
      return [
        ...(words === "" ? [] : [{ id: "filters:text", title: `Filter by “${words}”`, subtitle: "Search every detail", icon: "search" as const, onSelect: () => { changed({ ...current, text: words }) } }]),
        ...(current.text.trim() === "" ? [] : [{ id: "filters:text:clear", title: "Clear search", subtitle: `“${current.text.trim()}”`, icon: "x" as const, onSelect: () => build(changed({ ...current, text: "" })).main() }]),
      ]
    }

    const optionMode = (option: FilterOption, parentQuery: string): CommandCenterMode => ({
      title: option.label,
      placeholder: `${option.label}…`,
      search: (text) => [
        { label: "Navigation", rows: [back(parentQuery)] },
        { label: option.label, rows: option.choices.filter((choice) => termsMatch(`${choice.title} ${choice.subtitle ?? ""}`, searchTerms(text))).map((choice) => ({
          id: `option:${option.id}:${choice.value}`, title: choice.title, icon: option.icon,
          checked: optionOf(current, option) === choice.value,
          onSelect: () => build(changed({ ...current, options: { ...current.options, [option.id]: choice.value } })).main(),
        })) },
      ],
    })

    const optionRows = (terms: readonly string[], text: string): CommandCenterItem[] =>
      adapter.options.filter((option) => terms.length === 0 || termsMatch(option.label, terms)).map((option) => ({
        id: `option:${option.id}`, title: option.label, subtitle: option.choices.find((choice) => choice.value === optionOf(current, option))!.title, icon: option.icon,
        onSelect: () => optionMode(option, text),
      }))

    const settingRows = (terms: readonly string[]): CommandCenterItem[] => {
      const isDefault = isDefaultFilter(adapter, stored)
      const empty = !isFiltering(adapter, current)
      const rows: CommandCenterItem[] = [
        { id: "filters:clear", title: "Clear filters", subtitle: empty ? "Nothing to clear" : `All ${adapter.title.toLowerCase()}`, icon: "x", disabled: empty, onSelect: () => build(changed(EMPTY_FILTER)).main() },
        { id: "filters:save", title: "Save as default", subtitle: isDefault ? "This is the default" : "Open on this filter", icon: "check", disabled: isDefault, onSelect: () => { const next = { current, saved: current }; onChange(next); return build(next).main() } },
        { id: "filters:reset", title: "Reset filters", subtitle: "Back to the saved default", icon: "refresh", disabled: isDefault, onSelect: () => build(changed(stored.saved ?? EMPTY_FILTER)).main() },
      ]
      return rows.filter((row) => terms.length === 0 || termsMatch(row.title, terms))
    }

    const main = (query?: string): CommandCenterMode => ({
      title: adapter.title,
      placeholder: adapter.placeholder,
      ...(query === undefined ? {} : { query }),
      search: (text) => {
        const terms = searchTerms(text)
        const sections: CommandCenterSection[] = [
          { label: "Search", rows: textRows(text) },
          ...clauseSections(terms, text),
          { label: "Matches", rows: matchRows(terms) },
          { label: "View", rows: optionRows(terms, text) },
          { label: "Filter settings", rows: settingRows(terms) },
        ]
        return sections.filter((section) => section.rows.length > 0)
      },
    })

    return { main, facetMode }
  }
  return build
}
