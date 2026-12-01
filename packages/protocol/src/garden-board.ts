import { AREA_KEYS, bindsSource, COMPONENTS, DECLARED_REGION_KEYS, declaredComponentOf, EDIT_KEYS, editTemplate, expandedBoard, givenIn, goneWords, isComponent, GRID_COLUMNS, paramWords, PROPOSALS_PER_BOARD, REGION_KEYS, SOURCE_KEYS, TEMPLATE_KEYS, type BoardEdit, type Catalogue, type GridArea, type Refused, type Region, type Template } from "./garden-template"
import { declaredIn, expectExactRecord, expectList, expectNonEmptyString, expectNullableString, expectOneOf, expectRecord, expectString, isIsoStamp, list, struct, text, type Decoder, type Refuse } from "./decode"
import { ComponentId } from "./ids"

export type Proposer =
  | { readonly kind: "person" }
  | { readonly kind: "tendy"; readonly tendy: string }
  | { readonly kind: "role"; readonly role: string }

export type Proposal = { readonly id: string; readonly edit: BoardEdit; readonly by: Proposer; readonly at: string }

export type GardenBoard = { readonly template: Template; readonly proposals: readonly Proposal[] }

export const lockedBoard = (template: Template): GardenBoard => ({ template, proposals: [] })

export type Changed = { readonly kind: "board"; readonly board: GardenBoard } | Refused

type Pending = { readonly template: Template; readonly stale: readonly string[] }

const refused = (reason: string): Refused => ({ kind: "refused", reasons: [reason] })

const DOES: Readonly<Record<BoardEdit["kind"], string>> = { add: "adds", move: "moves", remove: "removes" }

export const regionOf = (edit: BoardEdit): string => (edit.kind === "add" ? edit.region.id : edit.region)

const drawn = (regions: readonly Region[], edit: BoardEdit): readonly Region[] => {
  if (edit.kind === "add") return [...regions.filter((region) => region.id !== edit.region.id), edit.region]
  if (edit.kind === "move") return regions.map((region) => (region.id === edit.region ? { ...region, area: edit.area } : region))
  return regions
}

export const shownRegions = (board: GardenBoard): readonly Region[] =>
  board.proposals.reduce((regions, proposal) => drawn(regions, proposal.edit), board.template.regions)

const onShownRegions = (board: GardenBoard, proposals: readonly Proposal[]): readonly Proposal[] =>
  proposals.reduce<readonly Proposal[]>((kept, proposal) => {
    const shown = proposal.edit.kind === "add" || shownRegions({ ...board, proposals: kept }).some((region) => region.id === regionOf(proposal.edit))
    return shown ? [...kept, proposal] : kept
  }, [])

const pendingOf = (board: GardenBoard, catalogue: Catalogue): Pending =>
  board.proposals.reduce<Pending>((pending, proposal) => {
    const outcome = editTemplate(pending.template, proposal.edit, catalogue)
    if (outcome.kind === "edited") return { ...pending, template: outcome.template }
    return { ...pending, stale: [...pending.stale, `The proposal that ${DOES[proposal.edit.kind]} "${regionOf(proposal.edit)}" no longer applies: ${outcome.reasons.join(" ")}`] }
  }, { template: board.template, stale: [] })

export const withProposal = (
  board: GardenBoard,
  edit: unknown,
  made: { readonly id: string; readonly by: Proposer; readonly at: string },
  catalogue: Catalogue,
): Changed => {
  if (board.proposals.length >= PROPOSALS_PER_BOARD) return refused(`The board already holds ${PROPOSALS_PER_BOARD} waiting proposals, the most it takes. Drop or lock some first.`)
  const waiting = pendingOf(board, catalogue).template
  const outcome = editTemplate(waiting, edit, catalogue)
  if (outcome.kind === "refused") return refused(`The proposal does not apply: ${outcome.reasons.join(" ")}`)
  if (JSON.stringify(outcome.template) === JSON.stringify(waiting)) return refused(`The proposal changes nothing: the board already shows "${regionOf(outcome.edit)}" that way.`)
  return { kind: "board", board: { ...board, proposals: [...board.proposals, { id: made.id, edit: outcome.edit, by: made.by, at: made.at }] } }
}

const sameProposer = (left: Proposer, right: Proposer): boolean => {
  if (left.kind === "tendy") return right.kind === "tendy" && right.tendy === left.tendy
  if (left.kind === "role") return right.kind === "role" && right.role === left.role
  return right.kind === "person"
}

export const withoutProposal = (board: GardenBoard, id: string, by: Proposer): Changed => {
  const proposal = board.proposals.find((candidate) => candidate.id === id)
  if (proposal === undefined) return refused("That proposal is no longer waiting on this board.")
  if (by.kind !== "person" && !sameProposer(by, proposal.by)) return refused("A proposal is dropped by the person or whoever made it.")
  return { kind: "board", board: { ...board, proposals: onShownRegions(board, board.proposals.filter((candidate) => candidate.id !== id)) } }
}

export type RegionTrouble = { readonly region: string; readonly why: string }

export const regionTrouble = struct<RegionTrouble>({ region: text, why: text })

const troubleOf = (region: Region, catalogue: Catalogue): string | null => {
  if (!bindsSource(region)) {
    const component = declaredComponentOf(catalogue, region.component)
    return component === null ? `${goneWords(region.component)}.` : (paramWords(region.component, component.params, givenIn(region))[0] ?? null)
  }
  if (!isComponent(region.component)) return `${region.component} is a component this version of Tend does not draw.`
  if (!Object.hasOwn(catalogue.sources, region.source.name)) return `${region.source.name} is published by no toolkit loaded now: its toolkit is gone, or the folder that holds it was refused.`
  return paramWords(region.source.name, catalogue.sources[region.source.name]!.params, region.source.params)[0] ?? null
}

const innerTrouble = (id: ComponentId, catalogue: Catalogue): string | null => {
  const found = (declaredComponentOf(catalogue, id)?.regions ?? [])
    .map((region) => ({ region: region.id, why: troubleOf(region, catalogue) ?? (bindsSource(region) ? null : innerTrouble(region.component, catalogue)) }))
    .find((one) => one.why !== null)
  return found === undefined ? null : `${id}'s region "${found.region}": ${found.why}`
}

export const troublesOf = (board: GardenBoard, catalogue: Catalogue): readonly RegionTrouble[] =>
  expandedBoard(shownRegions(board), catalogue.components).regions.flatMap(({ region, why }) => {
    const trouble = troubleOf(region, catalogue) ?? why ?? (bindsSource(region) ? null : innerTrouble(region.component, catalogue))
    return trouble === null ? [] : [{ region: region.id, why: trouble }]
  })

export type ListedComponent = { readonly id: ComponentId; readonly params: readonly string[]; readonly regions: readonly Region[]; readonly troubles: readonly RegionTrouble[] }

const reached = (regions: readonly Region[], catalogue: Catalogue, seen: readonly ComponentId[]): readonly ComponentId[] =>
  regions.reduce<readonly ComponentId[]>((found, region) => {
    if (bindsSource(region) || found.includes(region.component)) return found
    return reached(declaredComponentOf(catalogue, region.component)?.regions ?? [], catalogue, [...found, region.component])
  }, seen)

const ownTroubles = (regions: readonly Region[], catalogue: Catalogue): readonly RegionTrouble[] =>
  regions.flatMap((region) => {
    const why = troubleOf(region, catalogue)
    return why === null ? [] : [{ region: region.id, why }]
  })

export const componentsShown = (board: GardenBoard, catalogue: Catalogue): readonly ListedComponent[] =>
  reached(shownRegions(board), catalogue, []).flatMap((id) => {
    const component = declaredComponentOf(catalogue, id)
    return component === null ? [] : [{ id, params: component.params, regions: component.regions, troubles: ownTroubles(component.regions, catalogue) }]
  })

export const discarded = (board: GardenBoard): GardenBoard => lockedBoard(board.template)

export const locked = (board: GardenBoard, catalogue: Catalogue): Changed => {
  const pending = pendingOf(board, catalogue)
  if (pending.stale.length > 0) return refused(`${pending.stale.join(" ")} Drop it, then lock.`)
  return { kind: "board", board: lockedBoard(pending.template) }
}

export const keptOne = (board: GardenBoard, id: string, catalogue: Catalogue): Changed => {
  const proposal = board.proposals.find((candidate) => candidate.id === id)
  if (proposal === undefined) return refused("That proposal is no longer waiting on this board.")
  const outcome = editTemplate(board.template, proposal.edit, catalogue)
  if (outcome.kind === "refused") {
    const what = `The proposal that ${DOES[proposal.edit.kind]} "${regionOf(proposal.edit)}"`
    const before = pendingOf({ ...board, proposals: board.proposals.slice(0, board.proposals.indexOf(proposal)) }, catalogue).template
    if (editTemplate(before, proposal.edit, catalogue).kind === "edited") return refused(`${what} applies only after the proposals waiting before it: keep those first, or press "Lock layout".`)
    return refused(`${what} no longer applies: ${outcome.reasons.join(" ")} Drop it.`)
  }
  const next = { template: outcome.template, proposals: [] }
  return { kind: "board", board: { ...next, proposals: onShownRegions(next, board.proposals.filter((candidate) => candidate.id !== id)) } }
}

const expectWhole = (value: unknown, least: number, most: number, where: string, refuse: Refuse): number => {
  if (typeof value !== "number" || !Number.isInteger(value) || value < least || value > most) refuse(`${where} must be a whole number from ${least} to ${most}`)
  return value
}

type AreaDecoder = (value: unknown, where: string, refuse: Refuse) => GridArea

type AreaLeaf = (value: unknown, least: number, most: number, where: string, refuse: Refuse) => number

const areaWith =
  (leaf: AreaLeaf): AreaDecoder =>
  (value, where, refuse) => {
    const record = expectExactRecord(value, AREA_KEYS, where, refuse)
    return {
      column: leaf(record.column, 1, GRID_COLUMNS, `${where}.column`, refuse),
      row: leaf(record.row, 1, Number.MAX_SAFE_INTEGER, `${where}.row`, refuse),
      columns: leaf(record.columns, 1, GRID_COLUMNS, `${where}.columns`, refuse),
      rows: leaf(record.rows, 1, Number.MAX_SAFE_INTEGER, `${where}.rows`, refuse),
    }
  }

const decodeArea = areaWith(expectWhole)

const expectNumber = (value: unknown, where: string, refuse: Refuse): number => {
  if (typeof value !== "number") refuse(`${where} must be a number`)
  return value
}

const decodeAskedArea = areaWith((value, _least, _most, where, refuse) => expectNumber(value, where, refuse))

const decodeParams = (value: unknown, where: string, refuse: Refuse): Record<string, string> =>
  Object.fromEntries(Object.entries(expectRecord(value, where, refuse)).map(([key, param]) => [key, expectString(param, `${where}.${key}`, refuse)]))

const keysOf = (shows: Record<string, unknown>): readonly string[] => {
  if (Object.hasOwn(shows, "source")) return REGION_KEYS
  return Object.hasOwn(shows, "params") ? DECLARED_REGION_KEYS : DECLARED_REGION_KEYS.filter((key) => key !== "params")
}

const regionWith = (decodeArea: AreaDecoder) => (value: unknown, where: string, refuse: Refuse): Region => {
  const shows = expectRecord(value, where, refuse)
  const record = expectExactRecord(value, keysOf(shows), where, refuse)
  const placed = { id: expectNonEmptyString(record.id, `${where}.id`, refuse), title: expectNullableString(record.title, `${where}.title`, refuse), area: decodeArea(record.area, `${where}.area`, refuse) }
  if (!Object.hasOwn(record, "source")) {
    const component = ComponentId.decode(record.component, `${where}.component`, refuse)
    return Object.hasOwn(record, "params") ? { ...placed, component, params: decodeParams(record.params, `${where}.params`, refuse) } : { ...placed, component }
  }
  const source = expectExactRecord(record.source, SOURCE_KEYS, `${where}.source`, refuse)
  return {
    ...placed,
    component: expectNonEmptyString(record.component, `${where}.component`, refuse),
    source: { name: expectNonEmptyString(source.name, `${where}.source.name`, refuse), params: decodeParams(source.params, `${where}.source.params`, refuse) },
  }
}

const decodeRegion = regionWith(decodeArea)

export const listedComponent = struct<ListedComponent>({ id: ComponentId, params: list(text), regions: list({ decode: decodeRegion } as Decoder<Region>), troubles: list(regionTrouble) })

export const decodeTemplate = (value: unknown, where: string, refuse: Refuse): Template => {
  const record = expectExactRecord(value, TEMPLATE_KEYS, where, refuse)
  return { id: expectNonEmptyString(record.id, `${where}.id`, refuse), regions: expectList(record.regions, `${where}.regions`, refuse, decodeRegion) }
}

const EDIT_KINDS = Object.keys(EDIT_KEYS) as (keyof typeof EDIT_KEYS)[]

const editWith = (decodeArea: AreaDecoder) => {
  const decodeAddedRegion = regionWith(decodeArea)
  return (value: unknown, where: string, refuse: Refuse): BoardEdit => {
    const kind = expectOneOf(expectRecord(value, where, refuse).kind, EDIT_KINDS, `${where}.kind`, refuse)
    const record = expectExactRecord(value, EDIT_KEYS[kind], where, refuse)
    if (kind === "add") return { kind, region: decodeAddedRegion(record.region, `${where}.region`, refuse) }
    const region = expectNonEmptyString(record.region, `${where}.region`, refuse)
    if (kind === "move") return { kind, region, area: decodeArea(record.area, `${where}.area`, refuse) }
    return { kind, region }
  }
}

const askedEdit = editWith(decodeAskedArea)

export const decodeEdit = (value: unknown, where: string, refuse: Refuse): BoardEdit => {
  const edit = askedEdit(value, where, refuse)
  if (edit.kind === "add" && bindsSource(edit.region) && !isComponent(edit.region.component) && ComponentId.parse(edit.region.component).kind === "refused") refuse(`${where}.region.component must be one of ${Object.keys(COMPONENTS).join(", ")}, or a component a toolkit declares, as board.garden`)
  return edit
}

const decodeKeptEdit = editWith(decodeArea)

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
  const record = expectExactRecord(value, ["kind", "tendy"], where, refuse)
  return { kind, tendy: expectNonEmptyString(record.tendy, `${where}.tendy`, refuse) }
}

const decodeProposal = (value: unknown, where: string, refuse: Refuse): Proposal => {
  const record = expectExactRecord(value, ["id", "edit", "by", "at"], where, refuse)
  const at = record.at
  if (!isIsoStamp(at)) refuse(`${where}.at must be a date`)
  return {
    id: expectNonEmptyString(record.id, `${where}.id`, refuse),
    edit: decodeKeptEdit(record.edit, `${where}.edit`, refuse),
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

export type Placed = { readonly kind: "placed"; readonly board: GardenBoard; readonly region: string } | { readonly kind: "shown"; readonly region: string } | Refused

const boundTo = (regions: readonly Region[]): readonly string[] => regions.flatMap((region) => (bindsSource(region) ? [region.source.name] : []))

const showing = (board: GardenBoard, component: ComponentId, declared: readonly Region[]): Region | null => {
  const binds = boundTo(declared)
  return board.template.regions.find((region) => region.component === component || (bindsSource(region) && binds.includes(region.source.name))) ?? null
}

export const placedOn = (board: GardenBoard, component: ComponentId, catalogue: Catalogue): Placed => {
  const declared = declaredIn(catalogue.components, component)
  if (declared === null) return refused(`${component} is declared by no toolkit loaded now, so it is not placed.`)
  const shown = showing(board, component, declared.regions)
  if (shown !== null) return { kind: "shown", region: shown.id }
  const id = component.slice(component.indexOf(".") + 1)
  if (shownRegions(board).some((region) => region.id === id)) return refused(`the board already holds a region called "${id}", so ${component} is not placed.`)
  const below = Math.max(1, ...pendingOf(board, catalogue).template.regions.map((region) => region.area.row + region.area.rows))
  const outcome = editTemplate(board.template, { kind: "add", region: { id, title: null, area: { column: 1, row: below, columns: GRID_COLUMNS, rows: 1 }, component } }, catalogue)
  if (outcome.kind === "refused") return refused(`${component} is not placed: ${outcome.reasons.join(" ")}`)
  const next = { template: outcome.template, proposals: [] }
  return { kind: "placed", region: id, board: { ...next, proposals: onShownRegions(next, board.proposals) } }
}
