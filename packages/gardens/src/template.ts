export const GRID_COLUMNS = 12
export const GRID_ROWS = 100

export const SHAPES = ["tendy", "gardens", "asks", "tendies", "list", "running", "drawing", "conversation"] as const

export type Shape = (typeof SHAPES)[number]

export type SourceEntry = { readonly shape: Shape; readonly params: readonly string[] }

export type SourceCatalogue = Readonly<Record<string, SourceEntry>>

export const COMPONENTS = {
  "tendy-header": "tendy",
  gardens: "gardens",
  "needs-you": "asks",
  tendies: "tendies",
  "tendies-started": "tendies",
  "bound-list": "list",
  "always-running": "running",
  drawn: "drawing",
  conversation: "conversation",
} as const satisfies Record<string, Shape>

export type ComponentName = keyof typeof COMPONENTS

export type GridArea = { readonly column: number; readonly row: number; readonly columns: number; readonly rows: number }

export type SourceBinding = { readonly name: string; readonly params: Readonly<Record<string, string>> }

export type Region = {
  readonly id: string
  readonly title: string | null
  readonly area: GridArea
  readonly component: ComponentName
  readonly source: SourceBinding
}

export type Template = { readonly id: string; readonly regions: readonly Region[] }

export type Refused = { readonly kind: "refused"; readonly reasons: readonly string[] }
export type Parsed = { readonly kind: "template"; readonly template: Template } | Refused

const TEMPLATE_KEYS = ["id", "regions"]
const REGION_KEYS = ["id", "title", "area", "component", "source"]
const AREA_KEYS = ["column", "row", "columns", "rows"]
const SOURCE_KEYS = ["name", "params"]

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value)
const isComponent = (name: string): name is ComponentName => Object.hasOwn(COMPONENTS, name)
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

const sourceReasons = (where: string, component: string, source: unknown, catalogue: SourceCatalogue): string[] => {
  if (!isRecord(source) || typeof source.name !== "string") return [`${where}: source must name a source.`]
  const extra = strangers(source, SOURCE_KEYS, (key) => `${where}: the source has "${key}", which it does not take. It takes: ${SOURCE_KEYS.join(", ")}.`)
  const entry = catalogue[source.name]
  if (entry === undefined || !Object.hasOwn(catalogue, source.name)) return [...extra, `${where}: "${source.name}" is not a source. The sources are: ${names(catalogue)}.`]
  const fit = fitReasons(where, component, source.name, catalogue)
  if (!isRecord(source.params)) return [...extra, ...fit, `${where}: ${source.name} needs its parameters: ${entry.params.join(", ")}.`]
  const given = source.params
  const missing = entry.params.filter((param) => typeof given[param] !== "string" || given[param] === "")
  const unknown = Object.keys(given).filter((param) => !entry.params.includes(param))
  const needs = entry.params.length === 0 ? `${where}: ${source.name} takes no parameters.` : `${where}: ${source.name} needs ${entry.params.join(", ")}.`
  return kept([
    ...extra,
    ...fit,
    missing.length === 0 ? null : `${needs} Missing: ${missing.join(", ")}.`,
    unknown.length === 0 ? null : `${needs} Not taken: ${unknown.join(", ")}.`,
  ])
}

const regionReasons = (input: unknown, index: number, catalogue: SourceCatalogue): string[] => {
  if (!isRecord(input)) return [`Region ${index + 1} is not a region.`]
  if (typeof input.id !== "string" || input.id === "") return [`Region ${index + 1} needs an id.`]
  const where = `Region "${input.id}"`
  const component = typeof input.component === "string" ? input.component : ""
  return kept([
    ...strangers(input, REGION_KEYS, (key) => `${where} has "${key}", which a region does not take. It takes: ${REGION_KEYS.join(", ")}.`),
    typeof input.title === "string" || input.title === null ? null : `${where}: title must be words or null.`,
    typeof input.component !== "string" ? `${where}: component must name a component.` : null,
    component !== "" && !isComponent(component) ? `${where}: "${component}" is not a component. The components are: ${names(COMPONENTS)}.` : null,
    ...areaReasons(where, input.area),
    ...sourceReasons(where, component, input.source, catalogue),
  ])
}

const covers = (a: GridArea, b: GridArea): boolean =>
  a.column < b.column + b.columns && b.column < a.column + a.columns && a.row < b.row + b.rows && b.row < a.row + a.rows

const overlapReasons = (regions: readonly Region[]): string[] =>
  regions.flatMap((first, index) =>
    regions.slice(index + 1).filter((second) => covers(first.area, second.area)).map((second) => `Regions "${first.id}" and "${second.id}" overlap.`),
  )

const regionOf = (input: Record<string, unknown>, catalogue: SourceCatalogue): Region => {
  const area = input.area as GridArea
  const source = input.source as SourceBinding
  return {
    id: input.id as string,
    title: input.title as string | null,
    area: { column: area.column, row: area.row, columns: area.columns, rows: area.rows },
    component: input.component as ComponentName,
    source: { name: source.name, params: Object.fromEntries(catalogue[source.name]!.params.map((param) => [param, source.params[param]!])) },
  }
}

export const parseTemplate = (input: unknown, catalogue: SourceCatalogue): Parsed => {
  if (!isRecord(input) || typeof input.id !== "string" || input.id === "") return { kind: "refused", reasons: ["A template needs an id."] }
  if (!Array.isArray(input.regions)) return { kind: "refused", reasons: ["A template needs a list of regions."] }
  const regions: readonly unknown[] = input.regions
  const ids = regions.map((region) => (isRecord(region) ? region.id : undefined))
  const repeated = [...new Set(ids.filter((id, index) => typeof id === "string" && ids.indexOf(id) !== index))]
  const reasons = [
    ...strangers(input, TEMPLATE_KEYS, (key) => `The template has "${key}", which a template does not take. It takes: ${TEMPLATE_KEYS.join(", ")}.`),
    ...regions.flatMap((region, index) => regionReasons(region, index, catalogue)),
    ...repeated.map((id) => `Two regions are called "${String(id)}".`),
  ]
  if (reasons.length > 0) return { kind: "refused", reasons }
  const taken = regions.map((region) => regionOf(region as Record<string, unknown>, catalogue))
  const overlaps = overlapReasons(taken)
  if (overlaps.length > 0) return { kind: "refused", reasons: overlaps }
  return { kind: "template", template: { id: input.id, regions: taken } }
}

const missingRegion = (template: Template, id: string): Refused => ({
  kind: "refused",
  reasons: [`There is no region "${id}". The regions are: ${template.regions.map((region) => region.id).join(", ")}.`],
})

export const addRegion = (template: Template, region: Region, catalogue: SourceCatalogue): Parsed =>
  parseTemplate({ ...template, regions: [...template.regions, region] }, catalogue)

export const moveRegion = (template: Template, id: string, area: GridArea, catalogue: SourceCatalogue): Parsed => {
  if (!template.regions.some((region) => region.id === id)) return missingRegion(template, id)
  return parseTemplate({ ...template, regions: template.regions.map((region) => (region.id === id ? { ...region, area } : region)) }, catalogue)
}

export const removeRegion = (template: Template, id: string): Parsed => {
  if (!template.regions.some((region) => region.id === id)) return missingRegion(template, id)
  return { kind: "template", template: { ...template, regions: template.regions.filter((region) => region.id !== id) } }
}

export type BoardEdit =
  | { readonly kind: "add"; readonly region: Region }
  | { readonly kind: "move"; readonly region: string; readonly area: GridArea }
  | { readonly kind: "remove"; readonly region: string }

export type Edited = { readonly kind: "edited"; readonly edit: BoardEdit; readonly template: Template } | Refused

export const EDIT_KEYS = { add: ["kind", "region"], move: ["kind", "region", "area"], remove: ["kind", "region"] } as const

type EditKind = keyof typeof EDIT_KEYS

const refusedFor = (reasons: readonly string[]): Refused => ({ kind: "refused", reasons })

const regionNamed = (template: Template, id: string): Region => template.regions.find((region) => region.id === id)!

const editedAs = (outcome: Parsed, edit: (template: Template) => BoardEdit): Edited =>
  outcome.kind === "refused" ? outcome : { kind: "edited", edit: edit(outcome.template), template: outcome.template }

const editOf = (template: Template, kind: EditKind, input: Record<string, unknown>, catalogue: SourceCatalogue): Edited => {
  if (kind === "add") {
    const outcome = addRegion(template, input.region as Region, catalogue)
    return editedAs(outcome, (after) => ({ kind, region: after.regions.at(-1)! }))
  }
  if (typeof input.region !== "string" || input.region === "") return refusedFor([`The ${kind} edit must name a region.`])
  const id = input.region
  if (kind === "move") return editedAs(moveRegion(template, id, input.area as GridArea, catalogue), (after) => ({ kind, region: id, area: regionNamed(after, id).area }))
  return editedAs(removeRegion(template, id), () => ({ kind, region: id }))
}

export const editTemplate = (template: Template, input: unknown, catalogue: SourceCatalogue): Edited => {
  if (!isRecord(input) || typeof input.kind !== "string" || !Object.hasOwn(EDIT_KEYS, input.kind)) {
    return refusedFor([`An edit is one of: ${Object.keys(EDIT_KEYS).join(", ")}.`])
  }
  const kind = input.kind as EditKind
  const taken: readonly string[] = EDIT_KEYS[kind]
  const extra = strangers(input, taken, (key) => `The ${kind} edit has "${key}", which it does not take. It takes: ${taken.join(", ")}.`)
  if (extra.length > 0) return refusedFor(extra)
  return editOf(template, kind, input, catalogue)
}
