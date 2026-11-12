export const GRID_COLUMNS = 12
export const GRID_ROWS = 100
export const PROPOSALS_PER_BOARD = 24
export const REGIONS_PER_TEMPLATE = 48
export const REGION_ID_LENGTH = 64
export const TITLE_LENGTH = 120
export const SOURCE_NAME_LENGTH = 128
export const PARAMS_PER_SOURCE = 8
export const PARAM_LENGTH = 256

export const SHAPES = ["tendy", "asks", "tendies", "list", "running", "drawing", "conversation", "canvas"] as const

export type Shape = (typeof SHAPES)[number]

export type SourceEntry = { readonly shape: Shape; readonly params: readonly string[] }

export type SourceCatalogue = Readonly<Record<string, SourceEntry>>

export const COMPONENTS = {
  "tendy-header": "tendy",
  "needs-you": "asks",
  tendies: "tendies",
  "tendies-started": "tendies",
  "bound-list": "list",
  "always-running": "running",
  drawn: "drawing",
  conversation: "conversation",
  canvas: "canvas",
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

const tooLong = (what: string, value: unknown, most: number): string | null =>
  typeof value === "string" && value.length > most ? `${what} is at most ${most} characters, not ${value.length}. Use a shorter one.` : null

const paramSizeReasons = (where: string, params: Record<string, unknown>): string[] => {
  const keys = Object.keys(params)
  if (keys.length > PARAMS_PER_SOURCE) return [`${where}: a source takes at most ${PARAMS_PER_SOURCE} parameters, not ${keys.length}. Remove some.`]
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
    ...(isRecord(source.params) ? paramSizeReasons(where, source.params) : []),
  ])
}

const regionsReason = (count: number): string | null =>
  count > REGIONS_PER_TEMPLATE ? `A template holds at most ${REGIONS_PER_TEMPLATE} regions, not ${count}. Remove one first.` : null

const regionReasons = (input: unknown, index: number, catalogue: SourceCatalogue): string[] => {
  if (!isRecord(input)) return [`Region ${index + 1} is not a region.`]
  if (typeof input.id !== "string" || input.id === "") return [`Region ${index + 1} needs an id.`]
  const longId = tooLong(`Region ${index + 1}: an id`, input.id, REGION_ID_LENGTH)
  if (longId !== null) return [longId]
  const where = `Region "${input.id}"`
  const sizes = sizeReasons(where, input)
  if (sizes.length > 0) return sizes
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
  const crowded = regionsReason(regions.length)
  if (crowded !== null) return { kind: "refused", reasons: [crowded] }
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

export const addRegion = (template: Template, region: Region, catalogue: SourceCatalogue): Parsed => {
  const index = template.regions.length
  const crowded = regionsReason(index + 1)
  if (crowded !== null) return { kind: "refused", reasons: [crowded] }
  const reasons = regionReasons(region, index, catalogue)
  if (reasons.length > 0) return { kind: "refused", reasons }
  const added = regionOf(region as unknown as Record<string, unknown>, catalogue)
  if (template.regions.some((each) => each.id === added.id)) return { kind: "refused", reasons: [`Two regions are called "${added.id}".`] }
  return laidOut({ ...template, regions: [...template.regions, added] })
}

export const moveRegion = (template: Template, id: string, area: GridArea): Parsed => {
  if (!template.regions.some((region) => region.id === id)) return missingRegion(template, id)
  const reasons = areaReasons(`Region "${id}"`, area)
  if (reasons.length > 0) return { kind: "refused", reasons }
  const placed: GridArea = { column: area.column, row: area.row, columns: area.columns, rows: area.rows }
  return laidOut({ ...template, regions: template.regions.map((region) => (region.id === id ? { ...region, area: placed } : region)) })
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
  if (kind === "move") return editedAs(moveRegion(template, id, input.area as GridArea), (after) => ({ kind, region: id, area: regionNamed(after, id).area }))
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
