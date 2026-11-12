import { AREA_KEYS, COMPONENTS, EDIT_KEYS, editTemplate, GRID_COLUMNS, PROPOSALS_PER_BOARD, REGION_KEYS, SOURCE_KEYS, TEMPLATE_KEYS, type BoardEdit, type ComponentName, type GridArea, type Refused, type Region, type SourceCatalogue, type Template } from "./garden-template"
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

export type Changed = { readonly kind: "board"; readonly board: GardenBoard } | Refused

type Pending = { readonly template: Template; readonly stale: readonly string[] }

const refused = (reason: string): Refused => ({ kind: "refused", reasons: [reason] })

const pendingOf = (board: GardenBoard, catalogue: SourceCatalogue): Pending =>
  board.proposals.reduce<Pending>((pending, proposal) => {
    const outcome = editTemplate(pending.template, proposal.edit, catalogue)
    if (outcome.kind === "edited") return { ...pending, template: outcome.template }
    return { ...pending, stale: [...pending.stale, `The proposal "${proposal.id}" no longer applies: ${outcome.reasons.join(" ")}`] }
  }, { template: board.template, stale: [] })

export const withProposal = (
  board: GardenBoard,
  edit: unknown,
  made: { readonly id: string; readonly by: Proposer; readonly at: string },
  catalogue: SourceCatalogue,
): Changed => {
  if (board.proposals.length >= PROPOSALS_PER_BOARD) return refused(`The board already holds ${PROPOSALS_PER_BOARD} waiting proposals, the most it takes. Drop or lock some first.`)
  const outcome = editTemplate(pendingOf(board, catalogue).template, edit, catalogue)
  if (outcome.kind === "refused") return refused(`The proposal does not apply: ${outcome.reasons.join(" ")}`)
  return { kind: "board", board: { ...board, proposals: [...board.proposals, { id: made.id, edit: outcome.edit, by: made.by, at: made.at }] } }
}

const sameProposer = (left: Proposer, right: Proposer): boolean => {
  if (left.kind === "tendy") return right.kind === "tendy" && right.sessionId === left.sessionId
  if (left.kind === "role") return right.kind === "role" && right.role === left.role
  return right.kind === "person"
}

export const withoutProposal = (board: GardenBoard, id: string, by: Proposer): Changed => {
  const proposal = board.proposals.find((candidate) => candidate.id === id)
  if (proposal === undefined) {
    const known = board.proposals.length === 0 ? "The board holds no proposals." : `The proposals are: ${board.proposals.map((each) => each.id).join(", ")}.`
    return refused(`There is no proposal "${id}". ${known}`)
  }
  if (by.kind !== "person" && !sameProposer(by, proposal.by)) return refused("A proposal is dropped by the person or whoever made it.")
  return { kind: "board", board: { ...board, proposals: board.proposals.filter((candidate) => candidate.id !== id) } }
}

export const regionOf = (edit: BoardEdit): string => (edit.kind === "add" ? edit.region.id : edit.region)

const drawn = (regions: readonly Region[], edit: BoardEdit): readonly Region[] => {
  if (edit.kind === "add") return [...regions.filter((region) => region.id !== edit.region.id), edit.region]
  if (edit.kind === "move") return regions.map((region) => (region.id === edit.region ? { ...region, area: edit.area } : region))
  return regions
}

export const shownRegions = (board: GardenBoard): readonly Region[] =>
  board.proposals.reduce((regions, proposal) => drawn(regions, proposal.edit), board.template.regions)

export const discarded =(board: GardenBoard): GardenBoard => lockedBoard(board.template)

export const locked = (board: GardenBoard, catalogue: SourceCatalogue): Changed => {
  const pending = pendingOf(board, catalogue)
  if (pending.stale.length > 0) return refused(`${pending.stale.join(" ")} Drop it, then lock.`)
  return { kind: "board", board: lockedBoard(pending.template) }
}

const COMPONENT_NAMES = Object.keys(COMPONENTS) as ComponentName[]

const expectWhole = (value: unknown, least: number, most: number, where: string, refuse: Refuse): number => {
  if (typeof value !== "number" || !Number.isInteger(value) || value < least || value > most) refuse(`${where} must be a whole number from ${least} to ${most}`)
  return value
}

const decodeArea = (value: unknown, where: string, refuse: Refuse): GridArea => {
  const record = expectExactRecord(value, AREA_KEYS, where, refuse)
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
  const record = expectExactRecord(value, REGION_KEYS, where, refuse)
  const source = expectExactRecord(record.source, SOURCE_KEYS, `${where}.source`, refuse)
  return {
    id: expectNonEmptyString(record.id, `${where}.id`, refuse),
    title: expectNullableString(record.title, `${where}.title`, refuse),
    area: decodeArea(record.area, `${where}.area`, refuse),
    component: expectOneOf(record.component, COMPONENT_NAMES, `${where}.component`, refuse),
    source: { name: expectNonEmptyString(source.name, `${where}.source.name`, refuse), params: decodeParams(source.params, `${where}.source.params`, refuse) },
  }
}

const decodeTemplate = (value: unknown, where: string, refuse: Refuse): Template => {
  const record = expectExactRecord(value, TEMPLATE_KEYS, where, refuse)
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
