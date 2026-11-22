import { GARDENER, isRecord, type RoleId, type RoleInfo } from "../../../../packages/protocol/src/index"
import { expandToJsonSchema, type ToolJsonSchema } from "../../../../packages/tend/src/tool-schema"
import type { Role } from "../../../../packages/tend/src/role"
import type { Tool } from "../../../../packages/tend/src/tool"
import type { Toolkit } from "../../../../packages/tend/src/toolkit"
import { baseCalls, basePickWords, holdingBase, pickedFromBase, startersOf } from "../../../../packages/tend/src/helpers"
import { toolOf, toolkitOf, type CallName, type ToolkitId } from "../../../../packages/tend/src/ids"
import { FileError, type Files } from "../../../../packages/world/src/index"

export type Load = (path: string) => Promise<unknown>

export type Listed = { readonly call: CallName; readonly target: string | null; readonly mcp: string; readonly says: string; readonly input: ToolJsonSchema }

export type Registry = {
  role(id: RoleId): Role | null
  roles(): readonly RoleInfo[]
  toolkit(id: ToolkitId): Toolkit | null
  tool(call: CallName): Tool | null
  listing(role: RoleId): readonly Listed[]
  supervising(): readonly Toolkit[]
}

export const toolkitsPicked = (code: Registry): readonly ToolkitId[] => [...new Set([...code.roles().flatMap((info) => (code.role(info.id)?.tools ?? []).map(toolkitOf)), ...code.supervising().map((toolkit) => toolkit.id)])]

export type Loaded = { readonly kind: "loaded"; readonly registry: Registry } | { readonly kind: "refused"; readonly why: string }

export const mcpName = (call: CallName): string => call.replaceAll(".", "_")

const CODE = /\.ts$/
const TEST = /\.test\.ts$/

const isToolkit = (value: unknown): value is Toolkit => isRecord(value) && typeof value.id === "string" && isRecord(value.tools) && Array.isArray(value.listens) && "supervises" in value

const isRole = (value: unknown): value is Role => isRecord(value) && typeof value.id === "string" && Array.isArray(value.tools) && Array.isArray(value.listens)

class Refused extends Error {}

const listed = async (files: Files, folder: string): Promise<readonly string[]> => {
  try {
    return await files.list(folder)
  } catch (error) {
    if (error instanceof FileError && error.kind === "missing") throw new Refused(`${folder} does not exist: the code folder holds toolkits/ and roles/`)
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

const toolkitsOf = async (files: Files, code: string): Promise<string> => {
  const folder = `${code}/toolkits`
  const before = `${code}/tools`
  if ((await files.kind(folder)).kind === "missing" && (await files.kind(before)).kind === "folder") throw new Refused(`${before} is named toolkits now: rename the folder to ${folder}`)
  return folder
}

export const entries = async (files: Files, code: string): Promise<readonly string[]> => [...(await sources(files, await toolkitsOf(files, code))), ...(await sources(files, `${code}/roles`))]

type Found<T> = { readonly path: string; readonly value: T }

const loaded = async <T extends { readonly id: string }>(files: Files, load: Load, folder: string, what: string, is: (value: unknown) => value is T): Promise<Map<string, Found<T>>> => {
  const found = new Map<string, Found<T>>()
  for (const path of await sources(files, folder)) {
    const module = await load(path)
    const value = isRecord(module) ? module.default : null
    if (!is(value)) throw new Refused(`${path} does not default-export a ${what} made by define${what === "toolkit" ? "Toolkit" : "Role"}`)
    const earlier = found.get(value.id)
    if (earlier !== undefined) throw new Refused(`${earlier.path} and ${path} are both the ${what} ${value.id}`)
    found.set(value.id, { path, value })
  }
  return found
}

const valuesOf = <T>(found: ReadonlyMap<string, Found<T>>): Map<string, T> => new Map([...found].map(([id, one]) => [id, one.value]))

const nameOf = (id: string): string => `${id.slice(0, 1).toUpperCase()}${id.slice(1).replaceAll("-", " ")}`

const roleInfos = (roles: ReadonlyMap<string, Role>, toolkits: ReadonlyMap<string, Toolkit>): readonly RoleInfo[] => {
  const others = [...roles.values()].filter((role) => role.id !== GARDENER).sort((a, b) => a.id.localeCompare(b.id))
  const wearable = (role: RoleId): boolean => startersOf(toolkits.values(), role).length === 0
  const gardener: RoleInfo = { id: GARDENER, name: nameOf(GARDENER), slot: 0, pickable: wearable(GARDENER) }
  return [...others.map((role, at): RoleInfo => ({ id: role.id, name: nameOf(role.id), slot: at + 1, pickable: wearable(role.id) })), gardener]
}

const withProvided = (found: ReadonlyMap<string, Found<Toolkit>>, provided: readonly Toolkit[]): Map<string, Toolkit> => {
  const toolkits = valuesOf(found)
  for (const toolkit of provided) {
    const clash = found.get(toolkit.id)
    if (clash !== undefined) throw new Refused(`${clash.path} is the toolkit ${toolkit.id}, and the daemon provides a toolkit ${toolkit.id} of its own: rename the one in ${clash.path}`)
    toolkits.set(toolkit.id, toolkit)
  }
  return toolkits
}

export const loadRegistry = async (files: Files, load: Load, code: string, provided: readonly Toolkit[]): Promise<Loaded> => {
  try {
    const toolkits = withProvided(await loaded(files, load, await toolkitsOf(files, code), "toolkit", isToolkit), provided)
    const found = await loaded(files, load, `${code}/roles`, "role", isRole)
    const base = baseCalls(toolkits.values())
    const roles = new Map([...found].map(([id, one]) => [id, holdingBase(one.value, base)]))
    if (!roles.has(GARDENER)) throw new Refused(`${code}/roles holds no ${GARDENER}: Home's Tendy wears it`)
    const tool = (call: CallName): Tool | null => toolkits.get(toolkitOf(call))?.tools[toolOf(call)] ?? null
    const unknown = [...found.values()].flatMap(({ path, value }) => value.tools.filter((call) => tool(call) === null).map((call) => `${path}: ${value.id} picks ${call}, which no toolkit has`))
    if (unknown.length > 0) throw new Refused(unknown.join("; "))
    const held = [...found.values()].flatMap(({ path, value }) => pickedFromBase(value, base).map((call) => `${path}: ${basePickWords(value.id, call)}`))
    if (held.length > 0) throw new Refused(held.join("; "))
    const infos = roleInfos(roles, toolkits)
    const supervising = [...toolkits.values()].filter((toolkit) => toolkit.supervises !== null).sort((a, b) => a.id.localeCompare(b.id))
    const registry: Registry = {
      role: (id) => roles.get(id) ?? null,
      roles: () => infos,
      toolkit: (id) => toolkits.get(id) ?? null,
      tool,
      listing: (id) =>
        (roles.get(id)?.tools ?? []).map((call) => {
          const picked = tool(call)!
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
