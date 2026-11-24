import { componentId, declaredIn, lockedBoard, nameOfComponent, toolkitOfComponent, undeclaredWords, closest, type ComponentCatalogue, type ComponentId, type GardenBoard, type Region, type RoleId, type TendyId } from "../../protocol/src/index"
import type { Code } from "./holding"
import type { Role, UnplacedBoard } from "./role"
import type { Toolkit } from "./toolkit"

export type Starts = { readonly role: RoleId; readonly component: ComponentId }

export type KeptStart = Starts & { readonly at: TendyId }

export type StartSkipped = { readonly component: ComponentId; readonly at: TendyId; readonly why: string }

export type Started = { readonly component: ComponentId | null; readonly from: { readonly kind: "garden"; readonly at: TendyId } | { readonly kind: "role" }; readonly skipped: readonly StartSkipped[] }

export const componentOf = (code: Pick<Code, "toolkit">, id: ComponentId): readonly Region[] | null => {
  return declaredIn(code.toolkit(toolkitOfComponent(id))?.components ?? {}, nameOfComponent(id))
}

const NO_ROLE = "none"

export const declaredComponents = (toolkits: Iterable<Toolkit>): readonly ComponentId[] => [...toolkits].flatMap((toolkit) => Object.keys(toolkit.components).map((name) => componentId(toolkit.id, name)))

export const componentCatalogue = (toolkits: Iterable<Toolkit>): ComponentCatalogue =>
  Object.fromEntries([...toolkits].flatMap((toolkit) => Object.keys(toolkit.components).map((name) => [componentId(toolkit.id, name), toolkit.components[name]!] as const)))

export const startRefusal = (roles: readonly RoleId[], toolkits: readonly Toolkit[], pair: Starts): string | null => {
  if (!roles.includes(pair.role)) return `no role is called ${JSON.stringify(pair.role)} to start its board from ${pair.component}: the closest are ${closest(pair.role, roles).join(", ")}`
  const declared = declaredComponents(toolkits)
  return declared.includes(pair.component) ? null : undeclaredWords(pair.component, declared)
}

export const boardOfRole = (role: Pick<Role, "board">): ComponentId | null => (typeof role.board === "string" ? role.board : null)

const RENAMED = "template is named board now, and names the component the board starts from with its toolkit"

const unplacedWords = (board: UnplacedBoard): string => (board.field === "template" ? RENAMED : `board ${JSON.stringify(board.written)} names a component without its toolkit`)

const toWrite = (board: UnplacedBoard, named: readonly ComponentId[]): string => {
  const wrote = board.field === "template" ? ` where you wrote template: ${JSON.stringify(board.written)}` : ""
  if (named.length > 0) return `: write ${named.map((id) => `board: ${JSON.stringify(id)}`).join(" or ")}${wrote}`
  return `, and no loaded toolkit declares one called ${board.written}: write board: "<toolkit>.${board.written}"${wrote}, naming the toolkit that declares it`
}

export const boardRefusal = (role: Role, declared: readonly ComponentId[]): string | null => {
  const board = role.board
  if (typeof board === "string") return declared.includes(board) ? null : `${role.id} starts its board from ${board}, which no toolkit declares: the closest are ${closest(board, declared).join(", ")}`
  const named = declared.filter((id) => id === board.written || nameOfComponent(id) === board.written)
  return `role "${role.id}": ${unplacedWords(board)}${toWrite(board, named)}`
}

const skippedWhy = (component: ComponentId): string => `no loaded toolkit declares ${component}: its toolkit is gone, or the folder that holds it was refused`

export const startOf = (code: Code, role: RoleId, kept: readonly KeptStart[]): Started => {
  const mine = kept.filter((pair) => pair.role === role)
  const picked = mine.findIndex((pair) => componentOf(code, pair.component) !== null)
  const passed = picked === -1 ? mine : mine.slice(0, picked)
  const skipped = passed.map((pair) => ({ component: pair.component, at: pair.at, why: skippedWhy(pair.component) }))
  if (picked !== -1) return { component: mine[picked]!.component, from: { kind: "garden", at: mine[picked]!.at }, skipped }
  const own = code.role(role)
  return { component: own === null ? null : boardOfRole(own), from: { kind: "role" }, skipped }
}

export const startedFrom = (code: Code, role: RoleId, kept: readonly KeptStart[]): ComponentId | null => startOf(code, role, kept).component

export const startedBoard = (code: Code, role: RoleId, kept: readonly KeptStart[]): GardenBoard => {
  const from = startedFrom(code, role, kept)
  const regions = from === null ? null : componentOf(code, from)
  return lockedBoard(structuredClone({ id: from ?? NO_ROLE, regions: [...(regions ?? [])] }))
}
