import type { RoleId } from "../../protocol/src/index"
import type { Role } from "./declare"

export const startersOf = (roles: Iterable<Role>, role: RoleId): readonly RoleId[] =>
  [...roles].filter((one) => one.supervises.length > 0 && one.helpers.includes(role)).map((one) => one.id).sort()

export const helperStartWords = (role: RoleId, starters: readonly RoleId[]): string =>
  `${role} is a helper ${starters.join(" and ")} starts for the Tendies it supervises, so a Tendy or the person never starts it`

export const notAHelperWords = (supervisor: Role, role: RoleId): string => {
  const listed = supervisor.helpers.length === 0 ? "it lists no helpers" : `it lists ${supervisor.helpers.join(", ")}`
  return `${supervisor.id} starts only the helpers its role lists, and ${role} is not one: ${listed}`
}
