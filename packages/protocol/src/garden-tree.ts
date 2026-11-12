import { expectExactRecord, expectList, expectNonEmptyString, expectOneOf, expectRecord, type Refuse } from "./decode"
import { cloneGardenBoard, decodeGardenBoard, type GardenBoard } from "./garden-board"

export const HOME_GARDEN_ID = "home"

export const HOME_MACHINE: string = "local"

export type HomeTendy = { readonly kind: "none" } | { readonly kind: "tendy"; readonly id: string }

export type WireHomeGarden = { readonly board: GardenBoard; readonly tendy: HomeTendy }

export const cloneHomeGarden = (home: WireHomeGarden): WireHomeGarden => ({ board: cloneGardenBoard(home.board), tendy: { ...home.tendy } })

export const sameHomeGarden = (left: WireHomeGarden, right: WireHomeGarden): boolean => JSON.stringify(left) === JSON.stringify(right)

type Holder = { readonly role: string; readonly offers: readonly string[] }

export type Tree = {
  readonly parentOf: (id: string) => string | undefined
  readonly holderOf: (id: string) => Holder | undefined
  readonly archived: (id: string) => boolean
}

export type Placer =
  | { readonly kind: "person" }
  | { readonly kind: "role"; readonly role: string }
  | { readonly kind: "fork" }

export type Placement = { readonly tendy: string | null; readonly role: string | null; readonly parent: string }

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

const scopeRefusal = (tree: Tree, by: Placer, tendy: string | null, parent: string | undefined): string | undefined => {
  if (by.kind !== "role") return undefined
  const stray = [tendy, parent].find((id): id is string => id !== null && id !== undefined && tree.holderOf(id)?.role !== by.role)
  if (stray === undefined) return undefined
  const holder = tree.holderOf(stray)
  const held = holder === undefined ? "no role on this machine holds it" : `it is held by "${holder.role}"`
  return `The role "${by.role}" places a Tendy only under a Tendy it holds; "${stray}" is not one: ${held}.`
}

const loopRefusal = (tree: Tree, tendy: string | null, parent: string): string | undefined => {
  if (tendy === null) return undefined
  if (parent === tendy) return "A Tendy is never its own parent."
  if (growsFrom(tree.parentOf, parent, tendy)) return `"${parent}" grows inside the garden of "${tendy}"; a Tendy is never adopted from inside its own garden.`
  return undefined
}

const offeredRefusal = (tree: Tree, role: string | null, parent: string): string | undefined => {
  const holder = tree.holderOf(parent)
  if (holder === undefined || role === null || holder.offers.includes(role)) return undefined
  const offers = holder.offers.length === 0 ? "It offers no roles." : `It offers: ${holder.offers.join(", ")}.`
  return `The role "${holder.role}" does not offer the role "${role}". ${offers}`
}

export const placementRefusal = (tree: Tree, by: Placer, placement: Placement): string | undefined => {
  const parent = placement.parent === HOME_GARDEN_ID ? undefined : placement.parent
  if (parent !== undefined && tree.archived(parent)) {
    return `The Tendy "${parent}" is archived. Restore it first, or ${placement.tendy === null ? "start" : "move"} this one under another Tendy.`
  }
  const scope = scopeRefusal(tree, by, placement.tendy, parent)
  if (scope !== undefined || parent === undefined) return scope
  return loopRefusal(tree, placement.tendy, parent) ?? offeredRefusal(tree, placement.role, parent)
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

type RoleHolding = {
  readonly id: string
  readonly childRoles: readonly string[]
  readonly sessions: readonly { readonly id: string; readonly parentId?: string }[]
}

export const treeOf = (stations: readonly RoleHolding[], archived: (id: string) => boolean): Tree => {
  const sessions = stations.flatMap((station) => station.sessions)
  return {
    parentOf: (id) => sessions.find((session) => session.id === id)?.parentId,
    holderOf: (id) => {
      const station = stations.find((candidate) => candidate.sessions.some((session) => session.id === id))
      return station === undefined ? undefined : { role: station.id, offers: station.childRoles }
    },
    archived,
  }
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
