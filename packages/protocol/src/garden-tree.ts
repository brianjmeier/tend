import { expectExactRecord, expectList, expectNonEmptyString, expectOneOf, expectRecord, type Refuse } from "./decode"
import { cloneGardenBoard, decodeGardenBoard, type GardenBoard } from "./garden-board"

export const HOME_GARDEN_ID = "home"

export const HOME_MACHINE: string = "local"

export type HomeTendy = { readonly kind: "none" } | { readonly kind: "tendy"; readonly id: string }

export type WireHomeGarden = { readonly board: GardenBoard; readonly tendy: HomeTendy }

export const cloneHomeGarden = (home: WireHomeGarden): WireHomeGarden => ({ board: cloneGardenBoard(home.board), tendy: { ...home.tendy } })

export const sameHomeGarden = (left: WireHomeGarden, right: WireHomeGarden): boolean => JSON.stringify(left) === JSON.stringify(right)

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

export const parentInTree = (sessions: readonly { readonly id: string; readonly parentId?: string }[]) => {
  const parents = new Map(nestTendies(sessions).flatMap(({ node, parent }) => (parent === null ? [] : [[node.id, parent] as const])))
  return (id: string): string | undefined => parents.get(id)
}

export const decodeRoles = (value: unknown, where: string, refuse: Refuse): string[] => {
  const roles = expectList(value, where, refuse, expectNonEmptyString)
  const repeated = roles.find((role, index) => roles.indexOf(role) !== index)
  if (repeated !== undefined) refuse(`${where} repeats "${repeated}"`)
  return roles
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
