import { GARDENER, isRecord, type RoleId, type RoleInfo } from "../../../../packages/protocol/src/index"
import { expandToJsonSchema, type ToolJsonSchema } from "../../../../packages/tend/src/action-schema"
import type { Action, Role, Tool } from "../../../../packages/tend/src/declare"
import { baseCalls, basePickWords, holdingBase, pickedFromBase, startersOf } from "../../../../packages/tend/src/helpers"
import { actionOf, toolOf, type CallName, type ToolId } from "../../../../packages/tend/src/ids"
import { FileError, type Files } from "../../../../packages/world/src/index"

export type Load = (path: string) => Promise<unknown>

export type Listed = { readonly call: CallName; readonly target: string | null; readonly mcp: string; readonly says: string; readonly input: ToolJsonSchema }

export type Registry = {
  role(id: RoleId): Role | null
  roles(): readonly RoleInfo[]
  tool(id: ToolId): Tool | null
  action(call: CallName): Action | null
  listing(role: RoleId): readonly Listed[]
  supervising(): readonly Tool[]
}

export const toolsPicked = (code: Registry): readonly ToolId[] => [...new Set([...code.roles().flatMap((info) => (code.role(info.id)?.tools ?? []).map(toolOf)), ...code.supervising().map((tool) => tool.id)])]

export type Loaded = { readonly kind: "loaded"; readonly registry: Registry } | { readonly kind: "refused"; readonly why: string }

export const mcpName = (call: CallName): string => call.replaceAll(".", "_")

const CODE = /\.ts$/
const TEST = /\.test\.ts$/

const isTool = (value: unknown): value is Tool => isRecord(value) && typeof value.id === "string" && isRecord(value.actions) && Array.isArray(value.listens) && "supervises" in value

const isRole = (value: unknown): value is Role => isRecord(value) && typeof value.id === "string" && Array.isArray(value.tools) && Array.isArray(value.listens)

class Refused extends Error {}

const listed = async (files: Files, folder: string): Promise<readonly string[]> => {
  try {
    return await files.list(folder)
  } catch (error) {
    if (error instanceof FileError && error.kind === "missing") throw new Refused(`${folder} does not exist: the code folder holds tools/ and roles/`)
    throw error
  }
}

const entryAt = async (files: Files, path: string): Promise<string | null> => {
  if (TEST.test(path)) return null
  if (CODE.test(path)) return path
  const index = `${path}/index.ts`
  const holds = (await files.kind(path)).kind === "folder" && (await files.kind(index)).kind === "file"
  return holds ? index : null
}

const sources = async (files: Files, folder: string): Promise<readonly string[]> => {
  const found = await Promise.all((await listed(files, folder)).map((path) => entryAt(files, path)))
  return found.filter((path) => path !== null)
}

export const entries = async (files: Files, code: string): Promise<readonly string[]> => [...(await sources(files, `${code}/tools`)), ...(await sources(files, `${code}/roles`))]

type Found<T> = { readonly path: string; readonly value: T }

const loaded = async <T extends { readonly id: string }>(files: Files, load: Load, folder: string, what: string, is: (value: unknown) => value is T): Promise<Map<string, Found<T>>> => {
  const found = new Map<string, Found<T>>()
  for (const path of await sources(files, folder)) {
    const module = await load(path)
    const value = isRecord(module) ? module.default : null
    if (!is(value)) throw new Refused(`${path} does not default-export a ${what} made by define${what === "tool" ? "Tool" : "Role"}`)
    const earlier = found.get(value.id)
    if (earlier !== undefined) throw new Refused(`${earlier.path} and ${path} are both the ${what} ${value.id}`)
    found.set(value.id, { path, value })
  }
  return found
}

const valuesOf = <T>(found: ReadonlyMap<string, Found<T>>): Map<string, T> => new Map([...found].map(([id, one]) => [id, one.value]))

const nameOf = (id: string): string => `${id.slice(0, 1).toUpperCase()}${id.slice(1).replaceAll("-", " ")}`

const roleInfos = (roles: ReadonlyMap<string, Role>, tools: ReadonlyMap<string, Tool>): readonly RoleInfo[] => {
  const others = [...roles.values()].filter((role) => role.id !== GARDENER).sort((a, b) => a.id.localeCompare(b.id))
  const wearable = (role: RoleId): boolean => startersOf(tools.values(), role).length === 0
  const gardener: RoleInfo = { id: GARDENER, name: nameOf(GARDENER), slot: 0, pickable: wearable(GARDENER) }
  return [...others.map((role, at): RoleInfo => ({ id: role.id, name: nameOf(role.id), slot: at + 1, pickable: wearable(role.id) })), gardener]
}

const withProvided = (found: ReadonlyMap<string, Found<Tool>>, provided: readonly Tool[]): Map<string, Tool> => {
  const tools = valuesOf(found)
  for (const tool of provided) {
    const clash = found.get(tool.id)
    if (clash !== undefined) throw new Refused(`${clash.path} is the tool ${tool.id}, and the daemon provides a tool ${tool.id} of its own: rename the one in ${clash.path}`)
    tools.set(tool.id, tool)
  }
  return tools
}

export const loadRegistry = async (files: Files, load: Load, code: string, provided: readonly Tool[]): Promise<Loaded> => {
  try {
    const tools = withProvided(await loaded(files, load, `${code}/tools`, "tool", isTool), provided)
    const found = await loaded(files, load, `${code}/roles`, "role", isRole)
    const base = baseCalls(tools.values())
    const roles = new Map([...found].map(([id, one]) => [id, holdingBase(one.value, base)]))
    if (!roles.has(GARDENER)) throw new Refused(`${code}/roles holds no ${GARDENER}: Home's Tendy wears it`)
    const action = (call: CallName): Action | null => tools.get(toolOf(call))?.actions[actionOf(call)] ?? null
    const unknown = [...found.values()].flatMap(({ path, value }) => value.tools.filter((call) => action(call) === null).map((call) => `${path}: ${value.id} picks ${call}, which no tool has`))
    if (unknown.length > 0) throw new Refused(unknown.join("; "))
    const held = [...found.values()].flatMap(({ path, value }) => pickedFromBase(value, base).map((call) => `${path}: ${basePickWords(value.id, call)}`))
    if (held.length > 0) throw new Refused(held.join("; "))
    const infos = roleInfos(roles, tools)
    const supervising = [...tools.values()].filter((tool) => tool.supervises !== null).sort((a, b) => a.id.localeCompare(b.id))
    const registry: Registry = {
      role: (id) => roles.get(id) ?? null,
      roles: () => infos,
      tool: (id) => tools.get(id) ?? null,
      action,
      listing: (id) =>
        (roles.get(id)?.tools ?? []).map((call) => {
          const picked = action(call)!
          return { call, target: null, mcp: mcpName(call), says: picked.says, input: expandToJsonSchema(picked.input) }
        }),
      supervising: () => supervising,
    }
    return { kind: "loaded", registry }
  } catch (error) {
    if (error instanceof Refused) return { kind: "refused", why: error.message }
    throw error
  }
}
