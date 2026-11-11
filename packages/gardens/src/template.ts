export const GRID_COLUMNS = 12
const MOST_ROWS = 12

export type Shape = "tendy" | "gardens" | "asks" | "tendies" | "list" | "running" | "drawing"

export const SOURCES = {
  "garden.tendy": { shape: "tendy", params: ["garden"] },
  "tendy.self": { shape: "tendy", params: ["tendy"] },
  "garden.gardens": { shape: "gardens", params: ["garden"] },
  "garden.asks": { shape: "asks", params: ["garden"] },
  "tendy.asks": { shape: "asks", params: ["tendy"] },
  "garden.tendies": { shape: "tendies", params: ["garden"] },
  "tendy.started": { shape: "tendies", params: ["tendy"] },
  "garden.running": { shape: "running", params: ["garden"] },
  "github.pulls": { shape: "list", params: ["repo", "which"] },
  "linear.tickets": { shape: "list", params: ["team"] },
  "tendy.drawing": { shape: "drawing", params: ["tendy", "drawing"] },
} as const satisfies Record<string, { readonly shape: Shape; readonly params: readonly string[] }>

export const COMPONENTS = {
  "tendy-header": "tendy",
  gardens: "gardens",
  "needs-you": "asks",
  tendies: "tendies",
  "tendies-started": "tendies",
  "bound-list": "list",
  "always-running": "running",
  drawn: "drawing",
} as const satisfies Record<string, Shape>

export type SourceName = keyof typeof SOURCES
export type ComponentName = keyof typeof COMPONENTS

export type GridArea = { readonly columns: number; readonly rows: number; readonly order: number }

export type SourceBinding = { readonly name: SourceName; readonly params: Readonly<Record<string, string>> }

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

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value)
const isSource = (name: string): name is SourceName => Object.hasOwn(SOURCES, name)
const isComponent = (name: string): name is ComponentName => Object.hasOwn(COMPONENTS, name)
const names = (record: object): string => Object.keys(record).sort().join(", ")
const isWhole = (value: unknown, least: number, most: number): value is number =>
  typeof value === "number" && Number.isInteger(value) && value >= least && value <= most

export const sourceKey = (source: SourceBinding): string =>
  [source.name, ...Object.keys(source.params).sort().map((param) => `${param}=${source.params[param]}`)].join(" ")

export const sourceShape = (name: SourceName): Shape => SOURCES[name].shape

const areaReasons = (where: string, area: unknown): string[] => {
  if (!isRecord(area)) return [`${where}: area must say columns, rows and order.`]
  return [
    isWhole(area.columns, 1, GRID_COLUMNS) ? null : `${where}: columns must be a whole number from 1 to ${GRID_COLUMNS}.`,
    isWhole(area.rows, 1, MOST_ROWS) ? null : `${where}: rows must be a whole number from 1 to ${MOST_ROWS}.`,
    isWhole(area.order, -MOST_ROWS * GRID_COLUMNS, MOST_ROWS * GRID_COLUMNS) ? null : `${where}: order must be a whole number.`,
  ].filter((reason): reason is string => reason !== null)
}

const bindingReasons = (where: string, component: ComponentName, source: unknown): string[] => {
  if (!isRecord(source) || typeof source.name !== "string") return [`${where}: source must name a source.`]
  if (!isSource(source.name)) return [`${where}: "${source.name}" is not a source. The sources are: ${names(SOURCES)}.`]
  const fits = (Object.keys(SOURCES) as SourceName[]).filter((name) => sourceShape(name) === COMPONENTS[component])
  if (!fits.includes(source.name)) return [`${where}: ${component} cannot show ${source.name}. Sources it can show: ${fits.join(", ")}.`]
  if (!isRecord(source.params)) return [`${where}: ${source.name} needs its parameters: ${SOURCES[source.name].params.join(", ")}.`]
  const wanted: readonly string[] = SOURCES[source.name].params
  const given = source.params
  const missing = wanted.filter((param) => typeof given[param] !== "string" || given[param] === "")
  const extra = Object.keys(given).filter((param) => !wanted.includes(param))
  const needs = `${where}: ${source.name} needs ${wanted.join(", ")}.`
  return [
    missing.length === 0 ? null : `${needs} Missing: ${missing.join(", ")}.`,
    extra.length === 0 ? null : `${needs} Not taken: ${extra.join(", ")}.`,
  ].filter((reason): reason is string => reason !== null)
}

const regionReasons = (input: unknown, index: number): string[] => {
  if (!isRecord(input)) return [`Region ${index + 1} is not a region.`]
  if (typeof input.id !== "string" || input.id === "") return [`Region ${index + 1} needs an id.`]
  const where = `Region "${input.id}"`
  const title = typeof input.title === "string" || input.title === null ? [] : [`${where}: title must be words or null.`]
  if (typeof input.component !== "string") return [...title, `${where}: component must name a component.`]
  if (!isComponent(input.component)) return [...title, `${where}: "${input.component}" is not a component. The components are: ${names(COMPONENTS)}.`]
  return [...title, ...areaReasons(where, input.area), ...bindingReasons(where, input.component, input.source)]
}

const regionOf = (input: Record<string, unknown>): Region => {
  const area = input.area as Record<string, number>
  const source = input.source as { name: SourceName; params: Record<string, string> }
  return {
    id: input.id as string,
    title: input.title as string | null,
    area: { columns: area.columns!, rows: area.rows!, order: area.order! },
    component: input.component as ComponentName,
    source: { name: source.name, params: Object.fromEntries(SOURCES[source.name].params.map((param) => [param, source.params[param]!])) },
  }
}

export const parseTemplate = (input: unknown): Parsed => {
  if (!isRecord(input) || typeof input.id !== "string" || input.id === "") return { kind: "refused", reasons: ["A template needs an id."] }
  if (!Array.isArray(input.regions)) return { kind: "refused", reasons: ["A template needs a list of regions."] }
  const regions: readonly unknown[] = input.regions
  const ids = regions.map((region) => (isRecord(region) ? region.id : undefined))
  const repeated = [...new Set(ids.filter((id, index) => typeof id === "string" && ids.indexOf(id) !== index))]
  const reasons = [
    ...regions.flatMap((region, index) => regionReasons(region, index)),
    ...repeated.map((id) => `Two regions are called "${String(id)}".`),
  ]
  if (reasons.length > 0) return { kind: "refused", reasons }
  return { kind: "template", template: { id: input.id, regions: regions.map((region) => regionOf(region as Record<string, unknown>)) } }
}

const missingRegion = (template: Template, id: string): Refused => ({
  kind: "refused",
  reasons: [`There is no region "${id}". The regions are: ${template.regions.map((region) => region.id).join(", ")}.`],
})

export const addRegion = (template: Template, region: Region): Parsed =>
  parseTemplate({ ...template, regions: [...template.regions, region] })

export const moveRegion = (template: Template, id: string, area: GridArea): Parsed => {
  if (!template.regions.some((region) => region.id === id)) return missingRegion(template, id)
  return parseTemplate({ ...template, regions: template.regions.map((region) => (region.id === id ? { ...region, area } : region)) })
}

export const removeRegion = (template: Template, id: string): Parsed => {
  if (!template.regions.some((region) => region.id === id)) return missingRegion(template, id)
  return { kind: "template", template: { ...template, regions: template.regions.filter((region) => region.id !== id) } }
}
