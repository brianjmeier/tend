import { lockedBoard, nameOfComponent, toolkitOfComponent, type ComponentId, type GardenBoard, type Region, type RoleId } from "../../protocol/src/index"
import type { Code } from "./holding"

export type Starts = { readonly role: RoleId; readonly component: ComponentId }

export const componentOf = (code: Pick<Code, "toolkit">, id: ComponentId): readonly Region[] | null => {
  const components = code.toolkit(toolkitOfComponent(id))?.components ?? {}
  const name = nameOfComponent(id)
  return Object.hasOwn(components, name) ? components[name]! : null
}

const NO_ROLE = "none"

export const startedFrom = (code: Code, role: RoleId, starts: readonly Starts[]): ComponentId | null => {
  const picked = starts.find((pair) => pair.role === role && componentOf(code, pair.component) !== null)
  return picked?.component ?? code.role(role)?.board ?? null
}

export const startedBoard = (code: Code, role: RoleId, starts: readonly Starts[]): GardenBoard => {
  const from = startedFrom(code, role, starts)
  const regions = from === null ? null : componentOf(code, from)
  return lockedBoard(structuredClone({ id: from ?? NO_ROLE, regions: [...(regions ?? [])] }))
}
