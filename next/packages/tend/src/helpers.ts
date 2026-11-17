import type { RoleId } from "../../protocol/src/index"
import type { Tool } from "./declare"
import type { ToolId } from "./ids"

export const startersOf = (tools: Iterable<Tool>, role: RoleId): readonly ToolId[] =>
  [...tools].filter((one) => one.supervises !== null && one.supervises.helpers.includes(role)).map((one) => one.id).sort()

export const helperStartWords = (role: RoleId, starters: readonly ToolId[]): string =>
  `${role} is a helper ${starters.join(" and ")} starts for the Tendies it supervises, so a Tendy or the person never starts it`

export const notAHelperWords = (supervisor: Tool, role: RoleId): string => {
  const helpers = supervisor.supervises?.helpers ?? []
  const listed = helpers.length === 0 ? "it lists no helpers" : `it lists ${helpers.join(", ")}`
  return `${supervisor.id} starts only the helpers its supervises lists, and ${role} is not one: ${listed}`
}
