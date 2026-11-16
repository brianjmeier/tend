import { GARDENER, isRecord, type RoleId, type RoleInfo } from "../../../../packages/protocol/src/index"
import { expandToJsonSchema, type ToolJsonSchema } from "../../../../packages/tend/src/action-schema"
import type { Action, Role, Tool } from "../../../../packages/tend/src/declare"
import { startersOf } from "../../../../packages/tend/src/helpers"
import { actionOf, toolOf, type CallName, type ToolId } from "../../../../packages/tend/src/ids"
import { FileError, type Files } from "../../../../packages/world/src/index"

export type Load = (path: string) => Promise<unknown>

export type Listed = { readonly call: CallName; readonly mcp: string; readonly says: string; readonly input: ToolJsonSchema }

export type Registry = {
  role(id: RoleId): Role | null
  roles(): readonly RoleInfo[]
  tool(id: ToolId): Tool | null
  action(call: CallName): Action | null
  listing(role: RoleId): readonly Listed[]
}

export const toolsPicked = (code: Registry): readonly ToolId[] => [...new Set(code.roles().flatMap((info) => (code.role(info.id)?.tools ?? []).map(toolOf)))]

export type Loaded = { readonly kind: "loaded"; readonly registry: Registry } | { readonly kind: "refused"; readonly why: string }

export const mcpName = (call: CallName): string => call.replaceAll(".", "_")

const CODE = /\.ts$/
const TEST = /\.test\.ts$/

const isTool = (value: unknown): value is Tool => isRecord(value) && typeof value.id === "string" && isRecord(value.actions) && Array.isArray(value.listens)

const isRole = (value: unknown): value is Role => isRecord(value) && typeof value.id === "string" && Array.isArray(value.tools) && Array.isArray(value.supervises)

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

const roleInfos = (roles: ReadonlyMap<string, Role>): readonly RoleInfo[] => {
  const others = [...roles.values()].filter((role) => role.id !== GARDENER).sort((a, b) => a.id.localeCompare(b.id))
  const wearable = (role: Role): boolean => role.supervises.length === 0 && startersOf(roles.values(), role.id).length === 0
  const gardener: RoleInfo = { id: GARDENER, name: nameOf(GARDENER), slot: 0, base: false, pickable: false }
  return [gardener, ...others.map((role, at): RoleInfo => ({ id: role.id, name: nameOf(role.id), slot: at + 1, base: true, pickable: wearable(role) }))]
}

export const doesSomething = (role: Role): boolean => role.supervises.length > 0 || role.listens.length > 0

export const loadRegistry = async (files: Files, load: Load, code: string): Promise<Loaded> => {
  try {
    const tools = valuesOf(await loaded(files, load, `${code}/tools`, "tool", isTool))
    const found = await loaded(files, load, `${code}/roles`, "role", isRole)
    const roles = valuesOf(found)
    if (!roles.has(GARDENER)) throw new Refused(`${code}/roles holds no ${GARDENER}: Home's Tendy wears it`)
    const action = (call: CallName): Action | null => tools.get(toolOf(call))?.actions[actionOf(call)] ?? null
    const unknown = [...found.values()].flatMap(({ path, value }) => value.tools.filter((call) => action(call) === null).map((call) => `${path}: ${value.id} picks ${call}, which no tool has`))
    if (unknown.length > 0) throw new Refused(unknown.join("; "))
    const unsupervised = [...found.values()].flatMap(({ path, value }) => value.supervisedBy.flatMap((by) => {
      const supervisor = roles.get(by)
      if (supervisor === undefined) return [`${path}: ${value.id} is supervised by ${by}, which no role in ${code}/roles is`]
      return doesSomething(supervisor) ? [] : [`${path}: ${value.id} is supervised by ${by}, which neither supervises nor listens`]
    }))
    if (unsupervised.length > 0) throw new Refused(unsupervised.join("; "))
    const infos = roleInfos(roles)
    const registry: Registry = {
      role: (id) => roles.get(id) ?? null,
      roles: () => infos,
      tool: (id) => tools.get(id) ?? null,
      action,
      listing: (id) =>
        (roles.get(id)?.tools ?? []).map((call) => {
          const picked = action(call)!
          return { call, mcp: mcpName(call), says: picked.says, input: expandToJsonSchema(picked.input) }
        }),
    }
    return { kind: "loaded", registry }
  } catch (error) {
    if (error instanceof Refused) return { kind: "refused", why: error.message }
    throw error
  }
}
