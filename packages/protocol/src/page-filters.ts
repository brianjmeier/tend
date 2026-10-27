export type FilterClause = Readonly<Record<string, readonly string[]>>

export type Filter = {
  readonly clauses: readonly FilterClause[]
  readonly text: string
  readonly options: Readonly<Record<string, string>>
}

export type StoredFilter = { readonly current: Filter; readonly saved: Filter | null }

export const PAGE_FILTER_BOUNDS = Object.freeze({
  page: 200,
  clauses: 16,
  facets: 16,
  values: 256,
  value: 400,
  text: 1000,
  options: 16,
})

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

const exactKeys = (value: Record<string, unknown>, keys: readonly string[]): boolean =>
  Object.keys(value).length === keys.length && keys.every((key) => Object.hasOwn(value, key))

const boundedString = (value: unknown, at: number): value is string => typeof value === "string" && value.length <= at

const ownName = (name: string): boolean => name.length > 0 && name.length <= PAGE_FILTER_BOUNDS.value && name !== "__proto__"

export const decodePageName = (value: unknown, refuse: (detail: string) => never): string =>
  typeof value === "string" && value.length > 0 && value.length <= PAGE_FILTER_BOUNDS.page
    ? value
    : refuse(`A page filter names its page in 1 to ${PAGE_FILTER_BOUNDS.page} characters.`)

const decodeClause = (value: unknown, where: string, refuse: (detail: string) => never): FilterClause => {
  if (!isRecord(value)) return refuse(`${where} is not a clause of facets.`)
  const entries = Object.entries(value)
  if (entries.length > PAGE_FILTER_BOUNDS.facets) return refuse(`${where} names more than ${PAGE_FILTER_BOUNDS.facets} facets.`)
  return Object.fromEntries(entries.map(([facet, values]) => {
    if (!ownName(facet)) return refuse(`${where} names a facet Tend cannot keep.`)
    if (!Array.isArray(values) || values.length > PAGE_FILTER_BOUNDS.values || !values.every((held) => boundedString(held, PAGE_FILTER_BOUNDS.value))) {
      return refuse(`${where}.${facet} is not a list of at most ${PAGE_FILTER_BOUNDS.values} values.`)
    }
    return [facet, [...values] as string[]]
  }))
}

export const decodeFilter = (value: unknown, where: string, refuse: (detail: string) => never): Filter => {
  if (!isRecord(value) || !exactKeys(value, ["clauses", "text", "options"])) return refuse(`${where} is not a filter of clauses, text and options.`)
  const { clauses, text, options } = value
  if (!Array.isArray(clauses) || clauses.length > PAGE_FILTER_BOUNDS.clauses) return refuse(`${where}.clauses is not a list of at most ${PAGE_FILTER_BOUNDS.clauses} clauses.`)
  if (!boundedString(text, PAGE_FILTER_BOUNDS.text)) return refuse(`${where}.text is not words of at most ${PAGE_FILTER_BOUNDS.text} characters.`)
  if (!isRecord(options) || Object.keys(options).length > PAGE_FILTER_BOUNDS.options) return refuse(`${where}.options is not at most ${PAGE_FILTER_BOUNDS.options} named choices.`)
  const choices = Object.entries(options).map(([name, choice]) => {
    if (!ownName(name) || !boundedString(choice, PAGE_FILTER_BOUNDS.value)) return refuse(`${where}.options.${name} is not a choice Tend can keep.`)
    return [name, choice] as const
  })
  return {
    clauses: clauses.map((clause, at) => decodeClause(clause, `${where}.clauses[${at}]`, refuse)),
    text,
    options: Object.fromEntries(choices),
  }
}

export const decodeStoredFilter = (value: unknown, where: string, refuse: (detail: string) => never): StoredFilter => {
  if (!isRecord(value) || !exactKeys(value, ["current", "saved"])) return refuse(`${where} is not a filter with its saved default.`)
  return {
    current: decodeFilter(value.current, `${where}.current`, refuse),
    saved: value.saved === null ? null : decodeFilter(value.saved, `${where}.saved`, refuse),
  }
}

const refuseAnswer = (detail: string): never => {
  throw new Error(`The daemon's saved filter does not read: ${detail}`)
}

export const decodePageFilterAnswer = (value: unknown): StoredFilter | null => {
  if (!isRecord(value) || !exactKeys(value, ["stored"])) return refuseAnswer("it answered something other than {stored}.")
  return value.stored === null ? null : decodeStoredFilter(value.stored, "stored", refuseAnswer)
}
