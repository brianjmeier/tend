import { expectExactRecord, expectList, expectNonEmptyString, expectOneOf, expectRecord, expectString, type Refuse } from "./decode"
import { cloneGardenBoard, decodeGardenBoard, type GardenBoard } from "./garden-board"

export const HOME_GARDEN_ID = "home"

export const HOME_MACHINE: string = "local"

export type GardenParent =
  | { readonly kind: "home" }
  | { readonly kind: "garden"; readonly id: string }

export type WireGarden = {
  readonly id: string
  readonly name: string
  readonly parent: GardenParent
  readonly machine: string
  readonly board: GardenBoard
  readonly roles: readonly string[]
}

export type HomeTendy = { readonly kind: "none" } | { readonly kind: "tendy"; readonly id: string }

export type WireHomeGarden = { readonly board: GardenBoard; readonly tendy: HomeTendy }

export type GardenNode = Omit<WireGarden, "parent"> & { readonly parentId: string | null }

export const cloneGarden = (garden: WireGarden): WireGarden => structuredClone(garden)

export const cloneHomeGarden = (home: WireHomeGarden): WireHomeGarden => ({ board: cloneGardenBoard(home.board), tendy: { ...home.tendy } })

export const sameHomeGarden = (left: WireHomeGarden, right: WireHomeGarden): boolean => JSON.stringify(left) === JSON.stringify(right)

export const sameGardens = (left: readonly WireGarden[], right: readonly WireGarden[]): boolean =>
  JSON.stringify(left) === JSON.stringify(right)

export const roleRefusal = (parentRole: string, offered: readonly string[], role: string): string | undefined => {
  if (offered.includes(role)) return undefined
  const offers = offered.length === 0 ? "It offers no roles." : `It offers: ${offered.join(", ")}.`
  return `The role "${parentRole}" does not offer the role "${role}". ${offers}`
}

export type ParentNamer =
  | { readonly kind: "person" }
  | { readonly kind: "role"; readonly role: string }
  | { readonly kind: "tendy"; readonly id: string }

export const growsFrom = (parentOf: (id: string) => string | undefined, id: string, ancestor: string): boolean => {
  const seen = new Set<string>()
  let cursor: string | undefined = id
  while (cursor !== undefined && !seen.has(cursor)) {
    if (cursor === ancestor) return true
    seen.add(cursor)
    cursor = parentOf(cursor)
  }
  return false
}

export const adoptionRefusal = (parentOf: (id: string) => string | undefined, id: string, parent: string): string | undefined => {
  if (parent === id) return "A Tendy is never its own parent."
  if (growsFrom(parentOf, parent, id)) return `"${parent}" grows inside the garden of "${id}"; a Tendy is never adopted from inside its own garden.`
  return undefined
}

export const parentScopeRefusal = (
  namer: ParentNamer,
  lookups: { readonly holderOf: (id: string) => string | undefined; readonly parentOf: (id: string) => string | undefined },
  placed: { readonly tendy: string | null; readonly parent: string },
): string | undefined => {
  if (namer.kind === "person") return undefined
  const parent = placed.parent === HOME_GARDEN_ID ? [] : [placed.parent]
  if (namer.kind === "role") {
    const stray = [...(placed.tendy === null ? [] : [placed.tendy]), ...parent].find((id) => lookups.holderOf(id) !== namer.role)
    if (stray === undefined) return undefined
    const holder = lookups.holderOf(stray)
    const held = holder === undefined ? "no role on this machine holds it" : `it is held by "${holder}"`
    return `The role "${namer.role}" places a Tendy only under a Tendy it holds; "${stray}" is not one: ${held}.`
  }
  const tendyOutside = placed.tendy !== null && (placed.tendy === namer.id || !growsFrom(lookups.parentOf, placed.tendy, namer.id))
  const parentOutside = parent.some((id) => !growsFrom(lookups.parentOf, id, namer.id))
  if (!tendyOutside && !parentOutside) return undefined
  const stray = tendyOutside ? placed.tendy : placed.parent
  return `A Tendy places Tendies only inside its own garden; "${stray}" is not inside the garden of "${namer.id}".`
}

export const parentInTree = (gardens: readonly Pick<WireGarden, "id" | "parent">[]) => (id: string): string | undefined => {
  const parent = gardens.find((garden) => garden.id === id)?.parent
  return parent?.kind === "garden" ? parent.id : undefined
}

export type Grown<Node> = { readonly node: Node; readonly parent: string | null }

export const nestTendies = <Node extends { readonly id: string; readonly parentId?: string }>(nodes: readonly Node[]): Grown<Node>[] => {
  const byId = new Map<string, Node>()
  for (const node of nodes) if (!byId.has(node.id)) byId.set(node.id, node)
  const parentOf = (node: Node): string | null =>
    node.parentId !== undefined && node.parentId !== node.id && byId.has(node.parentId) ? node.parentId : null
  const children = new Map<string | null, Node[]>()
  for (const node of byId.values()) {
    const parent = parentOf(node)
    children.set(parent, [...children.get(parent) ?? [], node])
  }
  const grown: Grown<Node>[] = []
  const placed = new Set<string>()
  const place = (node: Node, parent: string | null): void => {
    if (placed.has(node.id)) return
    placed.add(node.id)
    grown.push({ node, parent })
    for (const child of children.get(node.id) ?? []) place(child, node.id)
  }
  for (const root of children.get(null) ?? []) place(root, null)
  for (const stranded of byId.values()) place(stranded, null)
  return grown
}

export const nestGardens = (nodes: readonly GardenNode[]): WireGarden[] => {
  const byId = new Map<string, GardenNode>()
  for (const node of nodes) if (!byId.has(node.id)) byId.set(node.id, node)
  const parentOf = (node: GardenNode): string | null =>
    node.parentId !== null && node.parentId !== node.id && byId.has(node.parentId) ? node.parentId : null
  const children = new Map<string | null, GardenNode[]>()
  for (const node of byId.values()) {
    const parent = parentOf(node)
    children.set(parent, [...children.get(parent) ?? [], node])
  }
  const nested: WireGarden[] = []
  const placed = new Set<string>()
  const place = (node: GardenNode, parent: GardenParent): void => {
    if (placed.has(node.id)) return
    placed.add(node.id)
    const { parentId: _parentId, ...garden } = node
    nested.push({ ...structuredClone(garden), parent })
    for (const child of children.get(node.id) ?? []) place(child, { kind: "garden", id: node.id })
  }
  for (const root of children.get(null) ?? []) place(root, { kind: "home" })
  for (const stranded of byId.values()) place(stranded, { kind: "home" })
  return nested
}

const decodeParent = (value: unknown, where: string, refuse: Refuse): GardenParent => {
  const kind = expectOneOf(expectRecord(value, where, refuse).kind, ["home", "garden"] as const, `${where}.kind`, refuse)
  if (kind === "home") {
    expectExactRecord(value, ["kind"], where, refuse)
    return { kind }
  }
  const record = expectExactRecord(value, ["kind", "id"], where, refuse)
  return { kind, id: expectNonEmptyString(record.id, `${where}.id`, refuse) }
}

export const decodeRoles = (value: unknown, where: string, refuse: Refuse): string[] => {
  const roles = expectList(value, where, refuse, expectNonEmptyString)
  const repeated = roles.find((role, index) => roles.indexOf(role) !== index)
  if (repeated !== undefined) refuse(`${where} repeats "${repeated}"`)
  return roles
}

const decodeGarden = (value: unknown, where: string, refuse: Refuse): WireGarden => {
  const record = expectExactRecord(value, ["id", "name", "parent", "machine", "board", "roles"], where, refuse)
  const id = expectNonEmptyString(record.id, `${where}.id`, refuse)
  if (id === HOME_GARDEN_ID) refuse(`${where}.id must not be "${HOME_GARDEN_ID}", Home's own`)
  return {
    id,
    name: expectString(record.name, `${where}.name`, refuse),
    parent: decodeParent(record.parent, `${where}.parent`, refuse),
    machine: expectNonEmptyString(record.machine, `${where}.machine`, refuse),
    board: decodeGardenBoard(record.board, `${where}.board`, refuse),
    roles: decodeRoles(record.roles, `${where}.roles`, refuse),
  }
}

export const decodeHomeTendy = (value: unknown, where: string, refuse: Refuse): HomeTendy => {
  const kind = expectOneOf(expectRecord(value, where, refuse).kind, ["none", "tendy"] as const, `${where}.kind`, refuse)
  if (kind === "none") {
    expectExactRecord(value, ["kind"], where, refuse)
    return { kind }
  }
  const record = expectExactRecord(value, ["kind", "id"], where, refuse)
  return { kind, id: expectNonEmptyString(record.id, `${where}.id`, refuse) }
}

export const decodeHomeGarden = (value: unknown, where: string, refuse: Refuse): WireHomeGarden => {
  const record = expectExactRecord(value, ["board", "tendy"], where, refuse)
  return { board: decodeGardenBoard(record.board, `${where}.board`, refuse), tendy: decodeHomeTendy(record.tendy, `${where}.tendy`, refuse) }
}

export const decodeGardens = (value: unknown, where: string, refuse: Refuse): WireGarden[] => {
  const gardens = expectList(value, where, refuse, decodeGarden)
  const seen = new Set<string>()
  gardens.forEach((garden, index) => {
    if (seen.has(garden.id)) refuse(`${where}[${index}].id repeats "${garden.id}"`)
    if (garden.parent.kind === "garden" && !seen.has(garden.parent.id)) {
      refuse(`${where}[${index}].parent names "${garden.parent.id}", which no garden before it is`)
    }
    seen.add(garden.id)
  })
  return gardens
}
