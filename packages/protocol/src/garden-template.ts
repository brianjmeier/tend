import { byCloseness, closest } from "./answer"
import { declaredIn, isRecord } from "./decode"
import { ComponentId } from "./ids"

export const GRID_COLUMNS = 12
export const GRID_ROWS = 100
export const PROPOSALS_PER_BOARD = 24
const REGIONS_PER_TEMPLATE = 48
const REGION_ID_LENGTH = 64
const TITLE_LENGTH = 120
const SOURCE_NAME_LENGTH = 128
const PARAMS_PER_SOURCE = 8
const PARAM_LENGTH = 256

export const SHAPES = ["tendy", "asks", "tendies", "list", "running", "drawing", "conversation", "canvas", "holds", "graph"] as const

export type Shape = (typeof SHAPES)[number]

type SourceEntry = { readonly shape: Shape; readonly params: readonly string[] }

export type SourceCatalogue = Readonly<Record<string, SourceEntry>>

export const COMPONENTS = {
  "tendy-header": "tendy",
  "needs-you": "asks",
  tendies: "tendies",
  "tendies-started": "tendies",
  gardens: "tendies",
  "bound-list": "list",
  "bound-columns": "list",
  "always-running": "running",
  drawn: "drawing",
  conversation: "conversation",
  canvas: "canvas",
  holds: "holds",
  "bound-graph": "graph",
} as const satisfies Record<string, Shape>

export type ComponentName = keyof typeof COMPONENTS

export const isComponent = (name: string): name is ComponentName => Object.hasOwn(COMPONENTS, name)

const PLAIN_NAMES: Readonly<Record<ComponentName, string>> = {
  "tendy-header": "Header",
  "needs-you": "Needs you",
  tendies: "Tendies",
  "tendies-started": "Tendies started here",
  gardens: "Gardens",
  "bound-list": "List",
  "bound-columns": "Columns",
  "always-running": "Always running",
  drawn: "Drawing",
  conversation: "Talk",
  canvas: "Page",
  holds: "Held here",
  "bound-graph": "Graph",
}

const declaredWords = (component: string): string => {
  const name = component.slice(component.indexOf(".") + 1).replaceAll("-", " ")
  return `${name.slice(0, 1).toUpperCase()}${name.slice(1)}`
}

export const regionWords = (region: Region): string => {
  const title = region.title?.trim() ?? ""
  if (title !== "") return title
  return isComponent(region.component) ? PLAIN_NAMES[region.component] : declaredWords(region.component)
}

export const shapeOfComponent = (name: string): Shape | null => (isComponent(name) ? COMPONENTS[name] : null)

export type GridArea = { readonly column: number; readonly row: number; readonly columns: number; readonly rows: number }

export type Params = Readonly<Record<string, string>>

export type SourceBinding = { readonly name: string; readonly params: Params }

export type BoundRegion = {
  readonly id: string
  readonly title: string | null
  readonly area: GridArea
  readonly component: string
  readonly source: SourceBinding
}

type ShowsDeclared = { readonly id: string; readonly title: string | null; readonly area: GridArea; readonly component: ComponentId }

export type DeclaredRegion = ShowsDeclared | (ShowsDeclared & { readonly params: Params })

export const givenIn = (region: DeclaredRegion): Params => ("params" in region ? region.params : {})

export type Region = BoundRegion | DeclaredRegion

export const bindsSource = (region: Region): region is BoundRegion => Object.hasOwn(region, "source")

export type DeclaredComponent = { readonly params: readonly string[]; readonly regions: readonly Region[] }

export type ComponentCatalogue = Readonly<Record<string, DeclaredComponent>>

export type Catalogue = { readonly sources: SourceCatalogue; readonly components: ComponentCatalogue }

export const COMPONENT_DEPTH = 3

export const declaredComponentOf = (catalogue: Catalogue, id: ComponentId): DeclaredComponent | null => declaredIn(catalogue.components, id)

const TAKES = /^\{([^{}]+)\}$/

const takenParam = (value: string): string | null => TAKES.exec(value)?.[1] ?? null

export const givenTo = (written: Params, given: Params): Params =>
  Object.fromEntries(
    Object.keys(written).map((param) => {
      const taken = takenParam(written[param]!)
      return [param, taken !== null && Object.hasOwn(given, taken) ? given[taken]! : written[param]!]
    }),
  )

const writtenIn = (region: Region): Params => (bindsSource(region) ? region.source.params : givenIn(region))

const takenOutside = (region: Region, takes: readonly string[]): string | null =>
  Object.values(writtenIn(region)).map(takenParam).find((taken) => taken !== null && !takes.includes(taken)) ?? null

const strayParamWords = (id: ComponentId, component: DeclaredComponent): string | null => {
  const stray = component.regions.map((region) => ({ region, taken: takenOutside(region, component.params) })).find((one) => one.taken !== null)
  if (stray === undefined) return null
  const declares = component.params.length === 0 ? "none" : `only ${component.params.join(", ")}`
  return `the component ${id}'s region "${stray.region.id}" takes the parameter ${stray.taken} with "{${stray.taken}}", and ${id} declares ${declares}`
}

export const paramsRefusal = (params: readonly string[]): string | null => {
  if (params.length > PARAMS_PER_SOURCE) return `takes at most ${PARAMS_PER_SOURCE} parameters, not ${params.length}: remove some`
  const long = params.find((param) => param.length > PARAM_LENGTH)
  if (long !== undefined) return `names a parameter in at most ${PARAM_LENGTH} characters, not ${long.length}: use a shorter one`
  const unworded = params.find((param) => param === "" || /[{}]/.test(param))
  if (unworded !== undefined) return `names a parameter with ${JSON.stringify(unworded)}, and a parameter is a word with no braces`
  const twice = params.find((param, index) => params.indexOf(param) !== index)
  return twice === undefined ? null : `names the parameter ${JSON.stringify(twice)} twice`
}

const SORTS: Readonly<Record<string, string>> = { string: "a string", bigint: "a number", boolean: "true or false", undefined: "nothing", function: "a function", symbol: "a symbol" }

const sortOf = (value: unknown): string => {
  if (value === null) return "null"
  if (value === "") return "empty words"
  if (typeof value === "number") return String(value)
  if (Array.isArray(value)) return "a list"
  return isRecord(value) ? "a record" : (SORTS[typeof value] ?? typeof value)
}

const writtenAs = (field: string, shape: string, value: unknown): string => `${field} is written as ${shape}, not ${sortOf(value)}`

const isWords = (value: unknown): value is string => typeof value === "string" && value !== ""

const PARAMS_SHAPE = 'a record of words, as { name: "value" }'

const writtenParams = (field: string, params: unknown): string | null => {
  if (!isRecord(params)) return writtenAs(field, PARAMS_SHAPE, params)
  const odd = Object.keys(params).find((key) => typeof params[key] !== "string")
  return odd === undefined ? null : writtenAs(`the value of "${odd}" in ${field}`, "words", params[odd])
}

const writtenArea = (area: unknown): readonly string[] => {
  if (!isRecord(area)) return [writtenAs("its area", "a record of column, row, columns and rows", area)]
  return AREA_KEYS.filter((key) => typeof area[key] !== "number").map((key) => writtenAs(`its area's ${key}`, "a number", area[key]))
}

const writtenSource = (source: unknown): string | null => {
  if (!isRecord(source)) return writtenAs("its source", 'a record of name and params, as { name: "toolkit.source", params: {} }', source)
  if (!isWords(source.name)) return writtenAs("its source's name", "the name of a source", source.name)
  return writtenParams("its source's params", source.params)
}

const writtenBinding = (region: Record<string, unknown>): string | null => {
  const declared = declaredIdOf(region.component)
  if (declared === null) return writtenSource(region.source)
  if (Object.hasOwn(region, "source")) return `${declared} is a component a toolkit declares, and its regions bind their own sources: give it no source`
  return Object.hasOwn(region, "params") ? writtenParams("its params", region.params) : null
}

export const writtenRegionFaults = (region: unknown): readonly string[] => {
  if (!isRecord(region)) return [writtenAs("it", "a record of id, title, area, component, and a source or params", region)]
  return kept([
    isWords(region.id) ? null : writtenAs("its id", "words", region.id),
    typeof region.title === "string" || region.title === null ? null : writtenAs("its title", "words or null", region.title),
    isWords(region.component) ? null : writtenAs("its component", "the name of a component", region.component),
    ...writtenArea(region.area),
    writtenBinding(region),
  ])
}

export const paramWords = (named: string, takes: readonly string[], given: Readonly<Record<string, unknown>>): readonly string[] => {
  const missing = takes.filter((param) => typeof given[param] !== "string" || given[param] === "")
  const unknown = Object.keys(given).filter((param) => !takes.includes(param))
  const needs = takes.length === 0 ? `${named} takes no parameters.` : `${named} needs ${takes.join(", ")}.`
  return kept([missing.length === 0 ? null : `${needs} Missing: ${missing.join(", ")}.`, unknown.length === 0 ? null : `${needs} Not taken: ${unknown.join(", ")}.`])
}

export const undeclaredWords = (id: string, declared: Iterable<string>): string => `no loaded toolkit declares the component ${JSON.stringify(id)}: the closest are ${closest(id, declared).join(", ")}`

const NAMED_AT_MOST = 12

const declaredList = (named: readonly string[]): string => {
  const listed = named.slice(0, NAMED_AT_MOST).join(", ")
  return named.length > NAMED_AT_MOST ? `${listed}, and ${named.length - NAMED_AT_MOST} more` : listed
}

const unknownComponentWords = (id: string, declared: readonly string[]): string => {
  if (declared.length === 0) return `no loaded toolkit declares the component ${JSON.stringify(id)}, nor any other`
  return `no loaded toolkit declares the component ${JSON.stringify(id)}: the components declared are ${declaredList(byCloseness(id, declared))}`
}

export const goneWords = (id: ComponentId): string => `${id} is declared by no toolkit loaded now: its toolkit is gone, or the folder that holds it was refused`

export const REGIONS_PER_COMPONENT = 48

export const REGIONS_PER_BOARD = 96

export type Expansion =
  | { readonly kind: "expands"; readonly regions: number; readonly deepest: readonly ComponentId[] }
  | { readonly kind: "shows itself"; readonly chain: readonly ComponentId[] }

type Expanded = Extract<Expansion, { readonly kind: "expands" }>

type Walked = Map<ComponentId, Expanded>

const joined = (sum: Expanded, id: ComponentId, inner: Expansion): Expansion => {
  if (inner.kind === "shows itself") return inner
  const deepest = inner.deepest.length + 1 > sum.deepest.length ? [id, ...inner.deepest] : sum.deepest
  return { kind: "expands", regions: sum.regions + 1 + inner.regions, deepest }
}

const expansionFrom = (components: ComponentCatalogue, path: readonly ComponentId[], walked: Walked): Expansion => {
  const id = path.at(-1)!
  const known = walked.get(id)
  if (known !== undefined) return known
  const found = (declaredIn(components, id)?.regions ?? []).reduce<Expansion>((sum, region) => {
    if (sum.kind === "shows itself") return sum
    if (bindsSource(region)) return { ...sum, regions: sum.regions + 1 }
    if (path.includes(region.component)) return { kind: "shows itself", chain: [...path, region.component] }
    return joined(sum, id, expansionFrom(components, [...path, region.component], walked))
  }, { kind: "expands", regions: 0, deepest: [id] })
  if (found.kind === "expands") walked.set(id, found)
  return found
}

export const expansionOf = (components: ComponentCatalogue, id: ComponentId): Expansion => expansionFrom(components, [id], new Map())

const nestingWords = (expansion: Expansion): string | null => {
  if (expansion.kind === "shows itself") return `the component ${expansion.chain[0]} shows itself: ${expansion.chain.join(" shows ")}`
  if (expansion.deepest.length <= COMPONENT_DEPTH) return null
  return `the component ${expansion.deepest[0]} nests ${expansion.deepest.length} components deep: ${expansion.deepest.join(" shows ")}, and a component shows others at most ${COMPONENT_DEPTH} deep, counting itself`
}

export const componentRefusal = (components: ComponentCatalogue, id: ComponentId): string | null => {
  const expansion = expansionOf(components, id)
  const nesting = nestingWords(expansion)
  if (nesting !== null || expansion.kind !== "expands") return nesting
  const component = declaredIn(components, id)
  const stray = component === null ? null : strayParamWords(id, component)
  if (stray !== null || expansion.regions <= REGIONS_PER_COMPONENT) return stray
  return `the component ${id} draws ${expansion.regions} regions, counting those inside the components it shows, and a component draws at most ${REGIONS_PER_COMPONENT}`
}

export type PlacedRegion = { readonly region: Region; readonly why: string | null }

export type ExpandedBoard = { readonly count: number; readonly regions: readonly PlacedRegion[] }

export const inReadingOrder = (regions: readonly Region[]): readonly Region[] => [...regions].sort((left, right) => left.area.row - right.area.row || left.area.column - right.area.column)

const costOf = (expansion: Expansion): number => (expansion.kind === "expands" ? 1 + expansion.regions : 1)

const expansionIn = (region: Region, components: ComponentCatalogue, walked: Walked): Expansion =>
  bindsSource(region) ? { kind: "expands", regions: 0, deepest: [] } : expansionFrom(components, [region.component], walked)

type Budget = { readonly count: number; readonly drawn: number; readonly regions: readonly PlacedRegion[] }

const placedIn = (budget: Budget, region: Region, expansion: Expansion): Budget => {
  const cost = costOf(expansion)
  const count = budget.count + cost
  const nesting = nestingWords(expansion)
  if (nesting !== null) return { count, drawn: budget.drawn, regions: [...budget.regions, { region, why: `${nesting}.` }] }
  const reached = budget.drawn + cost
  if (reached > REGIONS_PER_BOARD) {
    const why = `the board draws ${reached} regions by this one, counting those inside the components it shows, and a board draws at most ${REGIONS_PER_BOARD}.`
    return { count, drawn: budget.drawn, regions: [...budget.regions, { region, why }] }
  }
  return { count, drawn: reached, regions: [...budget.regions, { region, why: null }] }
}

export const expandedBoard = (regions: readonly Region[], components: ComponentCatalogue): ExpandedBoard => {
  const walked: Walked = new Map()
  const budget = inReadingOrder(regions).reduce<Budget>((sum, region) => placedIn(sum, region, expansionIn(region, components, walked)), { count: 0, drawn: 0, regions: [] })
  return { count: budget.count, regions: budget.regions }
}

export type Template = { readonly id: string; readonly regions: readonly Region[] }

export type Refused = { readonly kind: "refused"; readonly reasons: readonly string[] }
export type Parsed = { readonly kind: "template"; readonly template: Template } | Refused

export const TEMPLATE_KEYS = ["id", "regions"]
export const REGION_KEYS = ["id", "title", "area", "component", "source"]
export const DECLARED_REGION_KEYS = ["id", "title", "area", "component", "params"]
export const AREA_KEYS = ["column", "row", "columns", "rows"]
export const SOURCE_KEYS = ["name", "params"]

const names = (record: object): string => Object.keys(record).sort().join(", ")
const isWhole = (value: unknown, least: number, most: number): value is number =>
  typeof value === "number" && Number.isInteger(value) && value >= least && value <= most
const kept = (reasons: readonly (string | null)[]): string[] => reasons.filter((reason): reason is string => reason !== null)
const strangers = (record: Record<string, unknown>, allowed: readonly string[], say: (key: string) => string): string[] =>
  Object.keys(record).filter((key) => !allowed.includes(key)).map(say)

export const sourceKey = (source: SourceBinding): string =>
  JSON.stringify([source.name, Object.keys(source.params).sort().map((param) => [param, source.params[param]])])

const areaReasons = (where: string, area: unknown): string[] => {
  if (!isRecord(area)) return [`${where}: area must say column, row, columns and rows.`]
  const column = isWhole(area.column, 1, GRID_COLUMNS)
  const columns = isWhole(area.columns, 1, GRID_COLUMNS)
  const room = column ? GRID_COLUMNS - (area.column as number) + 1 : GRID_COLUMNS
  const row = isWhole(area.row, 1, GRID_ROWS)
  const rows = isWhole(area.rows, 1, GRID_ROWS)
  const below = row ? GRID_ROWS - (area.row as number) + 1 : GRID_ROWS
  return kept([
    ...strangers(area, AREA_KEYS, (key) => `${where}: the area has "${key}", which it does not take. It takes: ${AREA_KEYS.join(", ")}.`),
    column ? null : `${where}: column must be a whole number from 1 to ${GRID_COLUMNS}.`,
    row ? null : `${where}: row must be a whole number from 1 to ${GRID_ROWS}.`,
    columns ? null : `${where}: columns must be a whole number from 1 to ${GRID_COLUMNS}.`,
    rows ? null : `${where}: rows must be a whole number from 1 to ${GRID_ROWS}.`,
    column && columns && (area.columns as number) > room ? `${where}: from column ${area.column} it may take 1 to ${room} columns, not ${area.columns}.` : null,
    row && rows && (area.rows as number) > below ? `${where}: from row ${area.row} it may take 1 to ${below} rows, not ${area.rows}.` : null,
  ])
}

const fitReasons = (where: string, component: string, name: string, catalogue: SourceCatalogue): string[] => {
  if (!isComponent(component)) return []
  const fits = Object.keys(catalogue).filter((source) => catalogue[source]!.shape === COMPONENTS[component])
  return fits.includes(name) ? [] : [`${where}: ${component} cannot show ${name}. Sources it can show: ${fits.join(", ")}.`]
}

const notSourceReason = (where: string, name: string, catalogue: SourceCatalogue): string => `${where}: "${name}" is not a source. The sources are: ${names(catalogue)}.`

const innerSourceReasons = (where: string, id: ComponentId, catalogue: Catalogue, path: readonly ComponentId[]): string[] =>
  (declaredComponentOf(catalogue, id)?.regions ?? []).flatMap((region) => {
    const inner = `${where}: ${id}'s region "${region.id}"`
    if (!bindsSource(region)) return path.includes(region.component) ? [] : innerSourceReasons(inner, region.component, catalogue, [...path, region.component])
    return Object.hasOwn(catalogue.sources, region.source.name) ? [] : [notSourceReason(inner, region.source.name, catalogue.sources)]
  })

export type TemplateOf = "board" | "component"

const passedOnReasons = (where: string, named: string, params: Params, of: TemplateOf): string[] => {
  if (of === "component") return []
  const passed = Object.keys(params).filter((param) => takenParam(params[param]!) !== null)
  return passed.map((param) => `${where}: ${named} is given ${JSON.stringify(params[param])} for ${param}, and only a component passes a parameter on: give it the value itself.`)
}

const sourceReasons = (where: string, component: string, source: SourceBinding, catalogue: SourceCatalogue, of: TemplateOf): string[] => {
  const extra = strangers(source, SOURCE_KEYS, (key) => `${where}: the source has "${key}", which it does not take. It takes: ${SOURCE_KEYS.join(", ")}.`)
  const entry = catalogue[source.name]
  if (entry === undefined || !Object.hasOwn(catalogue, source.name)) return [...extra, notSourceReason(where, source.name, catalogue)]
  const fit = fitReasons(where, component, source.name, catalogue)
  return [...extra, ...fit, ...paramWords(source.name, entry.params, source.params).map((words) => `${where}: ${words}`), ...passedOnReasons(where, source.name, source.params, of)]
}

const tooLong = (what: string, value: unknown, most: number): string | null =>
  typeof value === "string" && value.length > most ? `${what} is at most ${most} characters, not ${value.length}. Use a shorter one.` : null

const paramSizeReasons = (where: string, taker: string, params: Record<string, unknown>): string[] => {
  const keys = Object.keys(params)
  if (keys.length > PARAMS_PER_SOURCE) return [`${where}: ${taker} takes at most ${PARAMS_PER_SOURCE} parameters, not ${keys.length}. Remove some.`]
  return kept(keys.flatMap((key) => {
    const name = tooLong(`${where}: a parameter's name`, key, PARAM_LENGTH)
    return name === null ? [tooLong(`${where}: the value of "${key}"`, params[key], PARAM_LENGTH)] : [name]
  }))
}

const sizeReasons = (where: string, input: Record<string, unknown>): string[] => {
  const source = isRecord(input.source) ? input.source : {}
  return kept([
    tooLong(`${where}: a title`, input.title, TITLE_LENGTH),
    tooLong(`${where}: a source's name`, source.name, SOURCE_NAME_LENGTH),
    ...(isRecord(source.params) ? paramSizeReasons(where, "a source", source.params) : []),
    ...(isRecord(input.params) ? paramSizeReasons(where, "a component", input.params) : []),
  ])
}

const regionsReason = (count: number): string | null =>
  count > REGIONS_PER_TEMPLATE ? `A template holds at most ${REGIONS_PER_TEMPLATE} regions, not ${count}. Remove one first.` : null

const givenReasons = (where: string, input: Record<string, unknown>, id: ComponentId, component: DeclaredComponent | null, of: TemplateOf): readonly string[] => {
  if (component === null) return []
  const given = (isRecord(input.params) ? input.params : {}) as Params
  return [...paramWords(id, component.params, given).map((words) => `${where}: ${words}`), ...passedOnReasons(where, id, given, of)]
}

const declaredReasons = (where: string, input: Record<string, unknown>, id: ComponentId, catalogue: Catalogue, of: TemplateOf): string[] =>
  kept([
    ...strangers(input, DECLARED_REGION_KEYS, (key) => `${where} has "${key}", which a region showing a declared component does not take. It takes: ${DECLARED_REGION_KEYS.join(", ")}.`),
    declaredComponentOf(catalogue, id) === null ? `${where}: ${unknownComponentWords(id, Object.keys(catalogue.components))}.` : null,
    ...givenReasons(where, input, id, declaredComponentOf(catalogue, id), of),
    ...areaReasons(where, input.area),
    ...innerSourceReasons(where, id, catalogue, [id]),
  ])

const declaredIdOf = (component: unknown): ComponentId | null => {
  if (typeof component !== "string") return null
  const parsed = ComponentId.parse(component)
  return parsed.kind === "id" ? parsed.id : null
}

const regionWhere = (input: unknown, index: number): string => (isRecord(input) && isWords(input.id) ? `Region "${input.id}"` : `Region ${index + 1}`)

const regionReasons = (written: unknown, index: number, catalogue: Catalogue, of: TemplateOf): string[] => {
  const faults = writtenRegionFaults(written)
  if (faults.length > 0) return faults.map((fault) => `${regionWhere(written, index)}: ${fault}.`)
  const input = written as Record<string, unknown> & { readonly id: string }
  const longId = tooLong(`Region ${index + 1}: an id`, input.id, REGION_ID_LENGTH)
  if (longId !== null) return [longId]
  const where = `Region "${input.id}"`
  const sizes = sizeReasons(where, input)
  if (sizes.length > 0) return sizes
  const declared = declaredIdOf(input.component)
  if (declared !== null) return declaredReasons(where, input, declared, catalogue, of)
  const component = input.component as string
  return kept([
    ...strangers(input, REGION_KEYS, (key) => `${where} has "${key}", which a region does not take. It takes: ${REGION_KEYS.join(", ")}.`),
    isComponent(component) ? null : `${where}: "${component}" is not a component. The components are: ${names(COMPONENTS)}.`,
    ...areaReasons(where, input.area),
    ...sourceReasons(where, component, input.source as SourceBinding, catalogue.sources, of),
  ])
}

export const covers = (a: GridArea, b: GridArea): boolean =>
  a.column < b.column + b.columns && b.column < a.column + a.columns && a.row < b.row + b.rows && b.row < a.row + a.rows

const overlapReasons = (regions: readonly Region[]): string[] =>
  regions.flatMap((first, index) =>
    regions.slice(index + 1).filter((second) => covers(first.area, second.area)).map((second) => `Regions "${first.id}" and "${second.id}" overlap.`),
  )

const shown = (placed: Omit<ShowsDeclared, "component">, component: ComponentId, takes: readonly string[], given: Record<string, unknown>): DeclaredRegion =>
  takes.length === 0 ? { ...placed, component } : { ...placed, component, params: Object.fromEntries(takes.map((param) => [param, given[param] as string])) }

const regionOf = (input: Record<string, unknown>, catalogue: Catalogue): Region => {
  const area = input.area as GridArea
  const placed = { id: input.id as string, title: input.title as string | null, area: { column: area.column, row: area.row, columns: area.columns, rows: area.rows } }
  const declared = declaredIdOf(input.component)
  if (declared !== null) return shown(placed, declared, declaredComponentOf(catalogue, declared)!.params, isRecord(input.params) ? input.params : {})
  const source = input.source as SourceBinding
  return { ...placed, component: input.component as string, source: { name: source.name, params: Object.fromEntries(catalogue.sources[source.name]!.params.map((param) => [param, source.params[param]!])) } }
}

const placedWords = (region: Region): string => `"${region.id}" (column ${region.area.column}, row ${region.area.row}, columns ${region.area.columns}, rows ${region.area.rows})`

const layoutWords = (regions: readonly Region[]): string => `The regions are: ${regions.map(placedWords).join(", ")}.`

const missingRegion = (template: Template, id: string): Refused => ({
  kind: "refused",
  reasons: [`There is no region "${id}". ${layoutWords(template.regions)}`],
})

const laidOut = (template: Template): Parsed => {
  const reasons = kept([
    regionsReason(template.regions.length),
    ...template.regions.flatMap((region) => areaReasons(`Region "${region.id}"`, region.area)),
  ])
  if (reasons.length > 0) return { kind: "refused", reasons }
  const overlaps = overlapReasons(template.regions)
  if (overlaps.length > 0) return { kind: "refused", reasons: overlaps }
  return { kind: "template", template }
}

const placedReasons = (template: Template, region: Region): string[] => {
  const twice = template.regions.some((each) => each.id === region.id) ? [`Two regions are called "${region.id}".`] : []
  if (areaReasons(`Region "${region.id}"`, region.area).length > 0) return twice
  const overlaps = template.regions.filter((each) => each.id !== region.id && covers(each.area, region.area)).map((each) => `Regions "${each.id}" and "${region.id}" overlap.`)
  return overlaps.length === 0 ? twice : [...twice, ...overlaps, layoutWords(template.regions)]
}

export const addRegion = (template: Template, region: Region, catalogue: Catalogue): Parsed => {
  const index = template.regions.length
  const crowded = regionsReason(index + 1)
  if (crowded !== null) return { kind: "refused", reasons: [crowded] }
  const reasons = [...regionReasons(region, index, catalogue, "board"), ...placedReasons(template, region)]
  if (reasons.length > 0) return { kind: "refused", reasons }
  const added = regionOf(region as unknown as Record<string, unknown>, catalogue)
  const regions = [...template.regions, added]
  const count = expandedBoard(regions, catalogue.components).count
  if (count > REGIONS_PER_BOARD) return { kind: "refused", reasons: [`A board draws at most ${REGIONS_PER_BOARD} regions, counting those inside the components it shows, not ${count}. Remove one first.`] }
  return laidOut({ ...template, regions })
}

const twiceNamed = (regions: readonly Region[]): string[] => {
  const ids = regions.map((region) => region.id)
  return [...new Set(ids.filter((id, index) => ids.indexOf(id) !== index))].map((id) => `Two regions are called "${id}".`)
}

export const parseTemplate = (template: Template, catalogue: Catalogue, of: TemplateOf): Parsed => {
  const input = template as unknown as Record<string, unknown>
  const regions: readonly unknown[] = Array.isArray(input.regions) ? input.regions : []
  const reasons = kept([
    ...strangers(input, TEMPLATE_KEYS, (key) => `The template has "${key}", which it does not take. It takes: ${TEMPLATE_KEYS.join(", ")}.`),
    typeof input.id === "string" && input.id !== "" ? null : "A template needs an id.",
    Array.isArray(input.regions) ? null : "A template's regions must be a list.",
    regionsReason(regions.length),
    ...regions.flatMap((region, index) => regionReasons(region, index, catalogue, of)),
  ])
  if (reasons.length > 0) return { kind: "refused", reasons }
  const read = regions.map((region) => regionOf(region as Record<string, unknown>, catalogue))
  const twice = twiceNamed(read)
  if (twice.length > 0) return { kind: "refused", reasons: twice }
  return laidOut({ id: template.id, regions: read })
}

const lowered = (area: GridArea, settled: readonly GridArea[]): GridArea => {
  const hit = settled.filter((one) => covers(one, area))
  return hit.length === 0 ? area : lowered({ ...area, row: Math.max(...hit.map((one) => one.row + one.rows)) }, settled)
}

const fromTheTop = (left: Region, right: Region): number => left.area.row - right.area.row || left.area.column - right.area.column

const pushedDown = (regions: readonly Region[], id: string, area: GridArea): readonly Region[] => {
  const settled = regions
    .filter((region) => region.id !== id)
    .sort(fromTheTop)
    .reduce<ReadonlyMap<string, GridArea>>((placed, region) => new Map([...placed, [region.id, lowered(region.area, [...placed.values()])]]), new Map([[id, area]]))
  return regions.map((region) => ({ ...region, area: settled.get(region.id)! }))
}

export const moveRegion = (template: Template, id: string, area: GridArea): Parsed => {
  if (!template.regions.some((region) => region.id === id)) return missingRegion(template, id)
  const reasons = areaReasons(`Region "${id}"`, area)
  if (reasons.length > 0) return { kind: "refused", reasons }
  const placed: GridArea = { column: area.column, row: area.row, columns: area.columns, rows: area.rows }
  return laidOut({ ...template, regions: pushedDown(template.regions, id, placed) })
}

const displacedIn = (before: Template, after: Template, id: string): readonly Displaced[] =>
  after.regions.filter((region) => region.id !== id && JSON.stringify(region.area) !== JSON.stringify(regionNamed(before, region.id).area)).map((region) => ({ region: region.id, area: region.area }))

const removeRegion = (template: Template, id: string): Parsed => {
  if (!template.regions.some((region) => region.id === id)) return missingRegion(template, id)
  return { kind: "template", template: { ...template, regions: template.regions.filter((region) => region.id !== id) } }
}

export type BoardEdit =
  | { readonly kind: "add"; readonly region: Region }
  | { readonly kind: "move"; readonly region: string; readonly area: GridArea }
  | { readonly kind: "remove"; readonly region: string }

export type Displaced = { readonly region: string; readonly area: GridArea }

export type KeptEdit = Exclude<BoardEdit, { readonly kind: "move" }> | { readonly kind: "move"; readonly region: string; readonly area: GridArea; readonly displaced: readonly Displaced[] }

export type Edited = { readonly kind: "edited"; readonly edit: KeptEdit; readonly template: Template } | Refused

export const EDIT_KEYS = { add: ["kind", "region"], move: ["kind", "region", "area"], remove: ["kind", "region"] } as const

type EditKind = keyof typeof EDIT_KEYS

const refusedFor = (reasons: readonly string[]): Refused => ({ kind: "refused", reasons })

const regionNamed = (template: Template, id: string): Region => template.regions.find((region) => region.id === id)!

const editedAs = (outcome: Parsed, edit: (template: Template) => KeptEdit): Edited =>
  outcome.kind === "refused" ? outcome : { kind: "edited", edit: edit(outcome.template), template: outcome.template }

const editOf = (template: Template, kind: EditKind, input: Record<string, unknown>, catalogue: Catalogue): Edited => {
  if (kind === "add") {
    const outcome = addRegion(template, input.region as Region, catalogue)
    return editedAs(outcome, (after) => ({ kind, region: after.regions.at(-1)! }))
  }
  if (typeof input.region !== "string" || input.region === "") return refusedFor([`The ${kind} edit must name a region.`])
  const id = input.region
  if (kind === "move") return editedAs(moveRegion(template, id, input.area as GridArea), (after) => ({ kind, region: id, area: regionNamed(after, id).area, displaced: displacedIn(template, after, id) }))
  return editedAs(removeRegion(template, id), () => ({ kind, region: id }))
}

export const editTemplate = (template: Template, input: unknown, catalogue: Catalogue): Edited => {
  if (!isRecord(input) || typeof input.kind !== "string" || !Object.hasOwn(EDIT_KEYS, input.kind)) {
    return refusedFor([`An edit is one of: ${Object.keys(EDIT_KEYS).join(", ")}.`])
  }
  const kind = input.kind as EditKind
  const taken: readonly string[] = EDIT_KEYS[kind]
  const extra = strangers(input, taken, (key) => `The ${kind} edit has "${key}", which it does not take. It takes: ${taken.join(", ")}.`)
  if (extra.length > 0) return refusedFor(extra)
  return editOf(template, kind, input, catalogue)
}
