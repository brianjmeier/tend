import { AREA_KEYS, bindsSource, COMPONENTS, DECLARED_REGION_KEYS, declaredComponentOf, EDIT_KEYS, editTemplate, regionWords, covers, expandedBoard, type Displaced, type Edited, type KeptEdit, givenIn, goneWords, isComponent, GRID_COLUMNS, paramWords, PROPOSALS_PER_BOARD, REGION_KEYS, SOURCE_KEYS, TEMPLATE_KEYS, type BoardEdit, type Catalogue, type GridArea, type Refused, type Region, type Template } from "./garden-template"
import { expectExactRecord, expectList, expectNonEmptyString, expectNullableString, expectOneOf, expectRecord, expectString, isIsoStamp, list, struct, text, type Decoder, type Refuse } from "./decode"
import { ComponentId } from "./ids"

export type Proposer =
  | { readonly kind: "person" }
  | { readonly kind: "tendy"; readonly tendy: string }
  | { readonly kind: "role"; readonly role: string }

export type Proposal = { readonly id: string; readonly edit: KeptEdit; readonly by: Proposer; readonly at: string }

export type GardenBoard = { readonly template: Template; readonly proposals: readonly Proposal[] }

export const lockedBoard = (template: Template): GardenBoard => ({ template, proposals: [] })

export type Changed = { readonly kind: "board"; readonly board: GardenBoard } | Refused

type Pending = { readonly template: Template; readonly stale: readonly string[] }

const refused = (reason: string): Refused => ({ kind: "refused", reasons: [reason] })

const DOES: Readonly<Record<KeptEdit["kind"], string>> = { add: "adds", move: "moves", remove: "removes" }

export const regionOf = (edit: KeptEdit | BoardEdit): string => (edit.kind === "add" ? edit.region.id : edit.region)

const drawn = (regions: readonly Region[], edit: KeptEdit): readonly Region[] => {
  if (edit.kind === "add") return [...regions.filter((region) => region.id !== edit.region.id), edit.region]
  if (edit.kind === "move") {
    const areas = new Map([[edit.region, edit.area], ...edit.displaced.map((one) => [one.region, one.area] as const)])
    return regions.map((region) => ({ ...region, area: areas.get(region.id) ?? region.area }))
  }
  return regions
}

export const shownRegions = (board: GardenBoard): readonly Region[] =>
  board.proposals.reduce((regions, proposal) => drawn(regions, proposal.edit), board.template.regions)

const onShownRegions = (board: GardenBoard, proposals: readonly Proposal[]): readonly Proposal[] =>
  proposals.reduce<readonly Proposal[]>((kept, proposal) => {
    const shown = proposal.edit.kind === "add" || shownRegions({ ...board, proposals: kept }).some((region) => region.id === regionOf(proposal.edit))
    return shown ? [...kept, proposal] : kept
  }, [])

const regionIn = (template: Template, edit: KeptEdit): Region | undefined => (edit.kind === "add" ? edit.region : template.regions.find((region) => region.id === edit.region))

const proposalWords = (template: Template, edit: KeptEdit): string => {
  const found = regionIn(template, edit)
  return `The proposal that ${DOES[edit.kind]} ${found === undefined ? "a region" : `"${regionWords(found)}"`}`
}

const quoted = (names: readonly string[]): string => {
  const each = names.map((name) => `"${name}"`)
  return each.length < 2 ? each.join("") : `${each.slice(0, -1).join(", ")} and ${each.at(-1)}`
}

const CHANGED_SINCE = (name: string): string => `The board changed since it was proposed: moving "${name}" there now moves other regions than it showed.`

const addedWhy = (template: Template, region: Region): string => {
  const standing = template.regions.filter((one) => one.id !== region.id && covers(one.area, region.area))
  if (standing.length > 0) return `${quoted(standing.map(regionWords))} now ${standing.length === 1 ? "stands" : "stand"} where it would go.`
  if (template.regions.some((one) => one.id === region.id)) return "a region it would take the place of is already on the board."
  return "what it shows can no longer be drawn on this board."
}

const changedWords = (template: Template, edit: KeptEdit, catalogue: Catalogue): string => {
  const found = regionIn(template, edit)
  if (found === undefined) return "that region is no longer on the board."
  if (edit.kind === "add") return addedWhy(template, edit.region)
  if (edit.kind === "move" && editTemplate(template, askedOf(edit), catalogue).kind === "edited") return CHANGED_SINCE(regionWords(found))
  if (edit.kind === "move") return "moving it there now would push regions past the board's last row."
  return "the board changed since it was proposed."
}

const staleWords = (template: Template, edit: KeptEdit, catalogue: Catalogue): string => `${proposalWords(template, edit)} no longer applies: ${changedWords(template, edit, catalogue)}`

const askedOf = (edit: KeptEdit): BoardEdit => (edit.kind === "move" ? { kind: edit.kind, region: edit.region, area: edit.area } : edit)

const reapplied = (template: Template, edit: KeptEdit, catalogue: Catalogue): Edited => {
  const outcome = editTemplate(template, askedOf(edit), catalogue)
  if (outcome.kind === "refused" || JSON.stringify(outcome.edit) === JSON.stringify(edit)) return outcome
  return refused(CHANGED_SINCE(regionOf(edit)))
}

const pendingOf = (board: GardenBoard, catalogue: Catalogue): Pending =>
  board.proposals.reduce<Pending>((pending, proposal) => {
    const outcome = reapplied(pending.template, proposal.edit, catalogue)
    if (outcome.kind === "edited") return { ...pending, template: outcome.template }
    return { ...pending, stale: [...pending.stale, staleWords(pending.template, proposal.edit, catalogue)] }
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

export const withoutRegion = (board: GardenBoard, region: string, catalogue: Catalogue): Changed => {
  const shown = shownRegions(board)
  if (!shown.some((one) => one.id === region)) return refused(`${region} is not a region of your board: its regions are ${shown.map((one) => one.id).join(", ")}`)
  if (!board.template.regions.some((one) => one.id === region)) return { kind: "board", board: { ...board, proposals: onShownRegions(board, board.proposals.filter((one) => regionOf(one.edit) !== region)) } }
  const outcome = editTemplate(board.template, { kind: "remove", region }, catalogue)
  if (outcome.kind === "refused") return refused(outcome.reasons.join(" "))
  const next = lockedBoard(outcome.template)
  return { kind: "board", board: { ...next, proposals: onShownRegions(next, board.proposals) } }
}

export const discarded = (board: GardenBoard): GardenBoard => lockedBoard(board.template)

export const locked = (board: GardenBoard, catalogue: Catalogue): Changed => {
  const pending = pendingOf(board, catalogue)
  if (pending.stale.length > 0) return refused(`${pending.stale.join(" ")} Drop it, then lock.`)
  return { kind: "board", board: lockedBoard(pending.template) }
}

export const keptOne = (board: GardenBoard, id: string, catalogue: Catalogue): Changed => {
  const proposal = board.proposals.find((candidate) => candidate.id === id)
  if (proposal === undefined) return refused("That proposal is no longer waiting on this board.")
  const outcome = reapplied(board.template, proposal.edit, catalogue)
  if (outcome.kind === "refused") {
    const before = pendingOf({ ...board, proposals: board.proposals.slice(0, board.proposals.indexOf(proposal)) }, catalogue).template
    if (reapplied(before, proposal.edit, catalogue).kind === "edited") return refused(`${proposalWords(before, proposal.edit)} applies only after the proposals waiting before it: keep those first, or press "Lock layout".`)
    return refused(`${staleWords(board.template, proposal.edit, catalogue)} Drop it.`)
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

const keptAsked = editWith(decodeArea)

const decodeDisplaced = (value: unknown, where: string, refuse: Refuse): Displaced => {
  const record = expectExactRecord(value, ["region", "area"], where, refuse)
  return { region: expectNonEmptyString(record.region, `${where}.region`, refuse), area: decodeArea(record.area, `${where}.area`, refuse) }
}

const decodeKeptEdit = (value: unknown, where: string, refuse: Refuse): KeptEdit => {
  const record = expectRecord(value, where, refuse)
  if (!Object.hasOwn(record, "displaced")) {
    const before = keptAsked(value, where, refuse)
    return before.kind === "move" ? { ...before, displaced: [] } : before
  }
  const { displaced, ...asked } = record
  const edit = keptAsked(asked, where, refuse)
  if (edit.kind !== "move") refuse(`${where} has "displaced", which only a move takes`)
  return { kind: "move", region: edit.region as string, area: (edit as { readonly area: GridArea }).area, displaced: expectList(displaced, `${where}.displaced`, refuse, decodeDisplaced) }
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
