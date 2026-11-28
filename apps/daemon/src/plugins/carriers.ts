import type { LockLine, RoleId, ToolkitId } from "../../../../packages/protocol/src/index"
import type { KeptCarry } from "../../../../packages/tend/src/holding"
import type { RosterEntry } from "../../../../packages/tend/src/ports"
import type { Registry } from "../registry/index"

export type Garden = { readonly entry: Pick<RosterEntry, "id" | "name" | "role">; readonly kept: readonly KeptCarry[] }

export const carriersIn = (code: Pick<Registry, "role" | "roles" | "toolkit">, gardens: readonly Garden[], line: Pick<LockLine, "name" | "toolkits" | "roles">): readonly string[] => {
  const toolkitName = (id: ToolkitId): string => code.toolkit(id)?.name ?? id
  const roleName = (id: RoleId): string => code.roles().find((role) => role.id === id)?.name ?? id
  return gardens.flatMap(({ entry, kept }) => kept.filter((one) => one.at === entry.id && line.toolkits.includes(one.toolkit)).map((one) => `In the garden ${entry.name}, ${roleName(one.role)} carries ${toolkitName(one.toolkit)}.`))
}
