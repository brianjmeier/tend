import { COMPONENTS, EDIT_KEYS, GRID_COLUMNS, type BoardEdit, type ComponentName, type GridArea, type Region, type Template } from "./garden-template"
import { expectExactRecord, expectList, expectNonEmptyString, expectNullableString, expectOneOf, expectRecord, expectString, type Refuse } from "./decode"
import { isIsoStamp } from "./wire-vocabulary"

export type Proposer =
  | { readonly kind: "person" }
  | { readonly kind: "tendy"; readonly sessionId: string }
  | { readonly kind: "role"; readonly role: string }

export type Proposal = { readonly id: string; readonly edit: BoardEdit; readonly by: Proposer; readonly at: string }

export type GardenBoard = { readonly template: Template; readonly proposals: readonly Proposal[] }

export const lockedBoard = (template: Template): GardenBoard => ({ template, proposals: [] })

export const cloneGardenBoard = (board: GardenBoard): GardenBoard => structuredClone(board)

const COMPONENT_NAMES = Object.keys(COMPONENTS) as ComponentName[]

const expectWhole = (value: unknown, least: number, most: number, where: string, refuse: Refuse): number => {
  if (typeof value !== "number" || !Number.isInteger(value) || value < least || value > most) refuse(`${where} must be a whole number from ${least} to ${most}`)
  return value
}

const decodeArea = (value: unknown, where: string, refuse: Refuse): GridArea => {
  const record = expectExactRecord(value, ["column", "row", "columns", "rows"], where, refuse)
  return {
    column: expectWhole(record.column, 1, GRID_COLUMNS, `${where}.column`, refuse),
    row: expectWhole(record.row, 1, Number.MAX_SAFE_INTEGER, `${where}.row`, refuse),
    columns: expectWhole(record.columns, 1, GRID_COLUMNS, `${where}.columns`, refuse),
    rows: expectWhole(record.rows, 1, Number.MAX_SAFE_INTEGER, `${where}.rows`, refuse),
  }
}

const decodeParams = (value: unknown, where: string, refuse: Refuse): Record<string, string> =>
  Object.fromEntries(Object.entries(expectRecord(value, where, refuse)).map(([key, param]) => [key, expectString(param, `${where}.${key}`, refuse)]))

const decodeRegion = (value: unknown, where: string, refuse: Refuse): Region => {
  const record = expectExactRecord(value, ["id", "title", "area", "component", "source"], where, refuse)
  const source = expectExactRecord(record.source, ["name", "params"], `${where}.source`, refuse)
  return {
    id: expectNonEmptyString(record.id, `${where}.id`, refuse),
    title: expectNullableString(record.title, `${where}.title`, refuse),
    area: decodeArea(record.area, `${where}.area`, refuse),
    component: expectOneOf(record.component, COMPONENT_NAMES, `${where}.component`, refuse),
    source: { name: expectNonEmptyString(source.name, `${where}.source.name`, refuse), params: decodeParams(source.params, `${where}.source.params`, refuse) },
  }
}

export const decodeTemplate = (value: unknown, where: string, refuse: Refuse): Template => {
  const record = expectExactRecord(value, ["id", "regions"], where, refuse)
  return { id: expectNonEmptyString(record.id, `${where}.id`, refuse), regions: expectList(record.regions, `${where}.regions`, refuse, decodeRegion) }
}

const EDIT_KINDS = Object.keys(EDIT_KEYS) as (keyof typeof EDIT_KEYS)[]

const decodeEdit = (value: unknown, where: string, refuse: Refuse): BoardEdit => {
  const kind = expectOneOf(expectRecord(value, where, refuse).kind, EDIT_KINDS, `${where}.kind`, refuse)
  const record = expectExactRecord(value, EDIT_KEYS[kind], where, refuse)
  if (kind === "add") return { kind, region: decodeRegion(record.region, `${where}.region`, refuse) }
  const region = expectNonEmptyString(record.region, `${where}.region`, refuse)
  if (kind === "move") return { kind, region, area: decodeArea(record.area, `${where}.area`, refuse) }
  return { kind, region }
}

const decodeProposer = (value: unknown, where: string, refuse: Refuse): Proposer => {
  const kind = expectOneOf(expectRecord(value, where, refuse).kind, ["person", "tendy", "role"] as const, `${where}.kind`, refuse)
  if (kind === "person") {
    expectExactRecord(value, ["kind"], where, refuse)
    return { kind }
  }
  if (kind === "role") {
    const record = expectExactRecord(value, ["kind", "role"], where, refuse)
    return { kind, role: expectNonEmptyString(record.role, `${where}.role`, refuse) }
  }
  const record = expectExactRecord(value, ["kind", "sessionId"], where, refuse)
  return { kind, sessionId: expectNonEmptyString(record.sessionId, `${where}.sessionId`, refuse) }
}

const decodeProposal = (value: unknown, where: string, refuse: Refuse): Proposal => {
  const record = expectExactRecord(value, ["id", "edit", "by", "at"], where, refuse)
  const at = record.at
  if (!isIsoStamp(at)) refuse(`${where}.at must be a date`)
  return {
    id: expectNonEmptyString(record.id, `${where}.id`, refuse),
    edit: decodeEdit(record.edit, `${where}.edit`, refuse),
    by: decodeProposer(record.by, `${where}.by`, refuse),
    at,
  }
}

export const decodeGardenBoard = (value: unknown, where: string, refuse: Refuse): GardenBoard => {
  const record = expectExactRecord(value, ["template", "proposals"], where, refuse)
  const proposals = expectList(record.proposals, `${where}.proposals`, refuse, decodeProposal)
  const ids = proposals.map((proposal) => proposal.id)
  const repeated = ids.find((id, index) => ids.indexOf(id) !== index)
  if (repeated !== undefined) refuse(`${where}.proposals repeats "${repeated}"`)
  return { template: decodeTemplate(record.template, `${where}.template`, refuse), proposals }
}
