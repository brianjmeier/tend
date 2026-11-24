import { closest, lockedBoard, nameOfComponent, toolkitOfComponent, type ComponentId, type GardenBoard, type Region, type RoleId } from "../../protocol/src/index"
import type { Code } from "./holding"
import type { Role, UnplacedBoard } from "./role"

export type Starts = { readonly role: RoleId; readonly component: ComponentId }

export const componentOf = (code: Pick<Code, "toolkit">, id: ComponentId): readonly Region[] | null => {
  const components = code.toolkit(toolkitOfComponent(id))?.components ?? {}
  const name = nameOfComponent(id)
  return Object.hasOwn(components, name) ? components[name]! : null
}

const NO_ROLE = "none"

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

export const startedFrom = (code: Code, role: RoleId, starts: readonly Starts[]): ComponentId | null => {
  const picked = starts.find((pair) => pair.role === role && componentOf(code, pair.component) !== null)
  const own = code.role(role)
  return picked?.component ?? (own === null ? null : boardOfRole(own))
}

export const startedBoard = (code: Code, role: RoleId, starts: readonly Starts[]): GardenBoard => {
  const from = startedFrom(code, role, starts)
  const regions = from === null ? null : componentOf(code, from)
  return lockedBoard(structuredClone({ id: from ?? NO_ROLE, regions: [...(regions ?? [])] }))
}
