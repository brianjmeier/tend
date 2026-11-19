import type { RoleId } from "../../protocol/src/index"
import type { Role, Tool } from "./declare"
import { callName, toolOf, type ActionName, type CallName, type ToolId } from "./ids"

export const baseCalls = (tools: Iterable<Tool>): readonly CallName[] =>
  [...tools]
    .filter((one) => one.base)
    .sort((a, b) => a.id.localeCompare(b.id))
    .flatMap((one) => Object.keys(one.actions).map((action) => callName(one.id, action as ActionName)))

export const holdingBase = (role: Role, base: readonly CallName[]): Role => ({ ...role, tools: [...role.tools, ...base] })

export const pickedFromBase = (role: Role, base: readonly CallName[]): readonly CallName[] => role.tools.filter((call) => base.includes(call))

export const basePickWords = (role: RoleId, call: CallName): string => `${role} picks ${call}, and ${toolOf(call)} is a base tool: every role holds all of it without picking it`

export const startersOf = (tools: Iterable<Tool>, role: RoleId): readonly ToolId[] =>
  [...tools].filter((one) => one.supervises !== null && one.supervises.helpers.includes(role)).map((one) => one.id).sort()

export const helperStartWords = (role: RoleId, starters: readonly ToolId[]): string =>
  `${role} is a helper ${starters.join(" and ")} starts for the Tendies it supervises, so a Tendy or the person never starts it`

export const notAHelperWords = (supervisor: Tool, role: RoleId): string => {
  const helpers = supervisor.supervises?.helpers ?? []
  const listed = helpers.length === 0 ? "it lists no helpers" : `it lists ${helpers.join(", ")}`
  return `${supervisor.id} starts only the helpers its supervises lists, and ${role} is not one: ${listed}`
}
