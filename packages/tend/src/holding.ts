import { closest, type RoleId } from "../../protocol/src/index"
import type { Listener } from "./declare"
import { callName, toolkitOf, toolOf, type CallName, type ToolkitId, type ToolName } from "./ids"
import type { RosterEntry } from "./ports"
import type { Role } from "./role"
import type { Tool } from "./tool"
import type { Toolkit } from "./toolkit"

export type HeldTool = { readonly call: CallName; readonly tool: Tool | null }

export type HeldListener = { readonly toolkit: ToolkitId; readonly listener: Listener }

export type Held = { readonly tools: readonly HeldTool[]; readonly listens: readonly HeldListener[] }

export type Holding = { holds(entry: RosterEntry): Held }

export type Source = (entry: RosterEntry) => Held

export type Code = {
  role(id: RoleId): Role | null
  toolkit(id: ToolkitId): Toolkit | null
}

export const NOTHING_HELD: Held = { tools: [], listens: [] }

const toolsOf = (toolkit: Toolkit): readonly HeldTool[] => Object.keys(toolkit.tools).map((name) => ({ call: callName(toolkit.id, name as ToolName), tool: toolkit.tools[name]! }))

const picked = (code: Code, call: CallName): HeldTool => ({ call, tool: code.toolkit(toolkitOf(call))?.tools[toolOf(call)] ?? null })

export const toolsHeld = (held: Held): readonly { readonly call: CallName; readonly tool: Tool }[] => held.tools.flatMap(({ call, tool }) => (tool === null ? [] : [{ call, tool }]))

export const heldOf = (code: Code, picks: readonly CallName[], carries: readonly ToolkitId[]): Held => {
  const carried = carries.flatMap((id) => {
    const toolkit = code.toolkit(id)
    return toolkit === null ? [] : [toolkit]
  })
  const listening = [...new Set([...picks.map(toolkitOf), ...carries])].flatMap((id) => (code.toolkit(id)?.listens ?? []).map((listener) => ({ toolkit: id, listener })))
  return { tools: [...picks.map((call) => picked(code, call)), ...carried.flatMap(toolsOf)], listens: listening }
}

export const roleHeld = (code: Code, role: RoleId): Held => {
  const worn = code.role(role)
  return worn === null ? NOTHING_HELD : heldOf(code, worn.tools, worn.carries)
}

export const byRole =
  (code: () => Code): Source =>
  (entry) =>
    roleHeld(code(), entry.role)

const firstBy = <T>(items: readonly T[], key: (item: T) => string): readonly T[] => {
  const seen = new Set<string>()
  return items.filter((item) => {
    const named = key(item)
    if (seen.has(named)) return false
    seen.add(named)
    return true
  })
}

const joined = (helds: readonly Held[]): Held => ({
  tools: firstBy(
    helds.flatMap((held) => held.tools),
    (one) => one.call,
  ),
  listens: firstBy(
    helds.flatMap((held) => held.listens),
    (one) => `${one.toolkit}.${one.listener.id}`,
  ),
})

export const holding = (sources: readonly Source[]): Holding => ({ holds: (entry) => joined(sources.map((source) => source(entry))) })

export type Carried = { readonly role: RoleId; readonly toolkit: ToolkitId }

export const byGarden =
  (code: () => Code, carried: (entry: RosterEntry) => readonly Carried[]): Source =>
  (entry) =>
    heldOf(
      code(),
      [],
      carried(entry)
        .filter((pair) => pair.role === entry.role)
        .map((pair) => pair.toolkit),
    )

export const carriedRefusal = (roles: readonly RoleId[], toolkits: readonly ToolkitId[], pair: Carried): string | null => {
  if (!roles.includes(pair.role)) return `no role is called ${JSON.stringify(pair.role)} to carry ${pair.toolkit}: the closest are ${closest(pair.role, roles).join(", ")}`
  if (!toolkits.includes(pair.toolkit)) return `${pair.role} cannot carry ${JSON.stringify(pair.toolkit)}: no toolkit is called that, and the closest are ${closest(pair.toolkit, toolkits).join(", ")}`
  return null
}
