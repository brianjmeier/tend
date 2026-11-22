import { expandToJsonSchema } from "../../../../packages/tend/src/tool-schema"
import { callName, type ToolName, type CallName } from "../../../../packages/tend/src/ids"
import { ambiguousTendy, findTendy, getTendy, type RoleBook, type Roster, type TendyLookup } from "../../../../packages/tend/src/ports"
import { toolkitsPicked, type Registry } from "../registry/index"
import type { Report } from "../scope/task"
import type { Pulse } from "../serve/pulse"

export const roleBookOf = (registry: Registry): RoleBook => ({
  role: (id) => registry.role(id),
  roles: () => registry.roles().map((info) => info.id),
  input: (call) => {
    const tool = registry.tool(call)
    return tool === null ? null : expandToJsonSchema(tool.input)
  },
})

export const callsPicked = (registry: Registry): readonly CallName[] =>
  toolkitsPicked(registry).flatMap((id) => Object.keys(registry.toolkit(id)?.tools ?? {}).map((tool) => callName(id, tool as ToolName)))

export const rosterLookup = (roster: () => Roster, ended: (ref: string) => boolean, changes: Pick<Pulse, "sequence" | "after">, report: Report): TendyLookup => ({
  find: (ref) => findTendy(roster(), ref),
  get: (id) => getTendy(roster(), id),
  ended,
  ambiguous: (ref) => ambiguousTendy(roster(), ref),
  now: roster,
  watch: (seen, signal) => {
    const following = async (): Promise<void> => {
      let at: number | null = changes.sequence()
      seen(roster())
      while (at !== null) {
        at = await changes.after(at, signal)
        if (at !== null) seen(roster())
      }
    }
    void following().catch((error: unknown) => report("a roster watcher stopped", error))
  },
})
