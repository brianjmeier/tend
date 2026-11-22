import type { RoleId } from "../../protocol/src/index"
import type { Role } from "./role"
import type { Toolkit } from "./toolkit"
import { callName, toolkitOf, type ToolName, type CallName, type ToolkitId } from "./ids"

export const baseCalls = (toolkits: Iterable<Toolkit>): readonly CallName[] =>
  [...toolkits]
    .filter((one) => one.base)
    .sort((a, b) => a.id.localeCompare(b.id))
    .flatMap((one) => Object.keys(one.tools).map((tool) => callName(one.id, tool as ToolName)))

export const holdingBase = (role: Role, base: readonly CallName[]): Role => ({ ...role, tools: [...role.tools, ...base] })

export const pickedFromBase = (role: Role, base: readonly CallName[]): readonly CallName[] => role.tools.filter((call) => base.includes(call))

export const basePickWords = (role: RoleId, call: CallName): string => `${role} picks ${call}, and ${toolkitOf(call)} is a base toolkit: every role holds all of it without picking it`

export const baseCarryWords = (role: RoleId, toolkit: ToolkitId): string => `${role} carries ${toolkit}, and ${toolkit} is a base toolkit: every role holds all of it without carrying it`

export const startersOf = (toolkits: Iterable<Toolkit>, role: RoleId): readonly ToolkitId[] =>
  [...toolkits].filter((one) => one.supervises !== null && one.supervises.helpers.includes(role)).map((one) => one.id).sort()

export const helperStartWords = (role: RoleId, starters: readonly ToolkitId[]): string =>
  `${role} is a helper ${starters.join(" and ")} starts for the Tendies it supervises, so a Tendy or the person never starts it`

export const notAHelperWords = (supervisor: Toolkit, role: RoleId): string => {
  const helpers = supervisor.supervises?.helpers ?? []
  const listed = helpers.length === 0 ? "it lists no helpers" : `it lists ${helpers.join(", ")}`
  return `${supervisor.id} starts only the helpers its supervises lists, and ${role} is not one: ${listed}`
}
