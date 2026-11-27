import { closest, componentId, CORE_SOURCES, GARDENER, isRecord, componentRefusal, parseTemplate, type Catalogue, type FolderNames, type Region, type RoleId, type RoleInfo, type SourceCatalogue } from "../../../../packages/protocol/src/index"
import { expandToJsonSchema, sameSchema, type ToolJsonSchema } from "../../../../packages/tend/src/tool-schema"
import type { Role } from "../../../../packages/tend/src/role"
import type { Tool } from "../../../../packages/tend/src/tool"
import type { Toolkit } from "../../../../packages/tend/src/toolkit"
import { baseCarryWords, basePicks, holdingBase, startersOf } from "../../../../packages/tend/src/helpers"
import { openOfCall, openPicksOf, roleHeld, toolOfCall, toolsHeld, type Held as Holds, type Holding } from "../../../../packages/tend/src/holding"
import { boardRefusal, componentCatalogue, toolkitSources } from "../../../../packages/tend/src/starts"
import { callName, sourceName, toolkitOf, type CallName, type ToolkitId, type ToolName } from "../../../../packages/tend/src/ids"
import type { RosterEntry } from "../../../../packages/tend/src/ports"
import { FileError, type Files } from "../../../../packages/world/src/index"

export type Load = (path: string) => Promise<unknown>

export type Listed = { readonly call: CallName; readonly target: string | null; readonly mcp: string; readonly says: string; readonly input: ToolJsonSchema }

export type Registry = {
  role(id: RoleId): Role | null
  roles(): readonly RoleInfo[]
  toolkit(id: ToolkitId): Toolkit | null
  toolkits(): readonly Toolkit[]
  tool(call: CallName): Tool | null
  listing(role: RoleId): readonly Listed[]
  supervising(): readonly Toolkit[]
}

const heldToolkits = (code: Registry, role: RoleId): readonly ToolkitId[] => {
  const worn = code.role(role)
  return worn === null ? [] : [...worn.tools.map(toolkitOf), ...worn.carries]
}

export const toolkitsPicked = (code: Registry): readonly ToolkitId[] => [...new Set([...code.roles().flatMap((info) => heldToolkits(code, info.id)), ...code.supervising().map((toolkit) => toolkit.id)])]

export const toolkitsInUse = (code: Registry, holding: Holding, entries: readonly RosterEntry[]): readonly ToolkitId[] => [...new Set([...toolkitsPicked(code), ...entries.flatMap((entry) => holding.holds(entry).toolkits)])]

export const listedOf = (held: Holds): readonly Listed[] => toolsHeld(held).map(({ call, tool }) => ({ call, target: null, mcp: mcpName(call), says: tool.says, input: expandToJsonSchema(tool.input) }))

export type FolderCame = { readonly names: FolderNames; readonly toolkits: readonly ToolkitId[] }

export type CameFrom = (folder: string) => FolderCame

export type EntryRefused = { readonly entry: string; readonly name: string; readonly why: string }

export type Loaded = { readonly kind: "loaded"; readonly registry: Registry; readonly from: CameFrom; readonly refused: readonly EntryRefused[] } | { readonly kind: "refused"; readonly why: string }

export const mcpName = (call: CallName): string => call.replaceAll(".", "_")

const CODE = /\.ts$/
const TEST = /\.test\.ts$/

type Shape<T> = { readonly what: "toolkit" | "role"; readonly maker: string; readonly is: (value: unknown) => value is T; readonly refusal: (value: T) => string | null }

const refusesNone = (): null => null

const TOOLKIT: Shape<Toolkit> = {
  what: "toolkit",
  maker: "defineToolkit",
  is: (value): value is Toolkit => isRecord(value) && typeof value.id === "string" && isRecord(value.tools) && Array.isArray(value.listens) && "supervises" in value,
  refusal: (toolkit) => (typeof toolkit.name === "string" && toolkit.name.trim() !== "" ? null : `default-exports the toolkit ${toolkit.id} with no name: give defineToolkit the toolkit's name in the words a person reads, as name: "Pull requests"`),
}

const ROLE: Shape<Role> = { what: "role", maker: "defineRole", is: (value): value is Role => isRecord(value) && typeof value.id === "string" && Array.isArray(value.tools) && Array.isArray(value.listens), refusal: refusesNone }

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

export type Folder = { readonly kind: "shipped" | "yours"; readonly path: string }

export const foldersOf = (paths: readonly string[]): readonly Folder[] => paths.map((path, at) => ({ kind: at === 0 ? "shipped" : "yours", path }))

type Layout = { readonly code: string; readonly toolkits: string | null; readonly roles: string | null }

const toolkitsOf = async (files: Files, code: string): Promise<string> => {
  const folder = `${code}/toolkits`
  const before = `${code}/tools`
  if ((await files.kind(folder)).kind === "missing" && (await files.kind(before)).kind === "folder") throw new Refused(`${before} is named toolkits now: rename the folder to ${folder}`)
  return folder
}

const there = async (files: Files, folder: string): Promise<string | null> => ((await files.kind(folder)).kind === "folder" ? folder : null)

const layoutOf = async (files: Files, folder: Folder): Promise<Layout> => {
  const toolkits = await toolkitsOf(files, folder.path)
  if (folder.kind === "shipped") return { code: folder.path, toolkits, roles: `${folder.path}/roles` }
  if ((await files.kind(folder.path)).kind === "missing") throw new Refused(`${folder.path} does not exist: your folder holds toolkits/, roles/ or both`)
  const layout = { code: folder.path, toolkits: await there(files, toolkits), roles: await there(files, `${folder.path}/roles`) }
  if (layout.toolkits === null && layout.roles === null) throw new Refused(`${folder.path} holds neither toolkits/ nor roles/: your folder holds one of them or both`)
  return layout
}

export const holdsCode = async (files: Files, path: string): Promise<boolean> => (await there(files, `${path}/toolkits`)) !== null || (await there(files, `${path}/roles`)) !== null

const sourcesIn = async (files: Files, folder: string | null): Promise<readonly string[]> => (folder === null ? [] : sources(files, folder))

export const entries = async (files: Files, folder: Folder): Promise<readonly string[]> => {
  const layout = await layoutOf(files, folder)
  return [...(await sourcesIn(files, layout.toolkits)), ...(await sourcesIn(files, layout.roles))]
}

type Found<T> = { readonly code: string; readonly path: string; readonly value: T }

type Held = { readonly code: string; readonly at: string | null }

const loaded = async <T extends { readonly id: string }>(files: Files, load: Load, folders: readonly Held[], shape: Shape<T>): Promise<Map<string, Found<T>>> => {
  const found = new Map<string, Found<T>>()
  for (const { code, at } of folders) {
    for (const path of await sourcesIn(files, at)) {
      const module = await load(path)
      const value = isRecord(module) ? module.default : null
      if (!shape.is(value)) throw new Refused(`${path} does not default-export a ${shape.what} made by ${shape.maker}`)
      const refused = shape.refusal(value)
      if (refused !== null) throw new Refused(`${path} ${refused}`)
      const earlier = found.get(value.id)
      if (earlier !== undefined) throw new Refused(`${earlier.path} and ${path} are both the ${shape.what} ${value.id}`)
      found.set(value.id, { code, path, value })
    }
  }
  return found
}

const noGardener = (layouts: readonly Layout[]): string => {
  const folders = layouts.flatMap((layout) => (layout.roles === null ? [] : [layout.roles]))
  return `${folders.join(" and ")} ${folders.length === 1 ? "holds" : "hold"} no ${GARDENER}: Home's Tendy wears it`
}

const idsFrom = <T extends { readonly id: string }>(found: ReadonlyMap<string, Found<T>>, code: string): readonly T["id"][] => [...found.values()].filter((one) => one.code === code).map((one) => one.value.id).sort()

const namesFrom = (found: ReadonlyMap<string, Found<Toolkit>>, code: string): readonly string[] => [...found.values()].filter((one) => one.code === code).map((one) => one.value.name).sort()

const valuesOf = <T>(found: ReadonlyMap<string, Found<T>>): Map<string, T> => new Map([...found].map(([id, one]) => [id, one.value]))

const nameOf = (id: string): string => `${id.slice(0, 1).toUpperCase()}${id.slice(1).replaceAll("-", " ")}`

const roleInfos = (roles: ReadonlyMap<string, Role>, toolkits: ReadonlyMap<string, Toolkit>): readonly RoleInfo[] => {
  const others = [...roles.values()].filter((role) => role.id !== GARDENER).sort((a, b) => a.id.localeCompare(b.id))
  const code = { role: (id: RoleId) => roles.get(id) ?? null, toolkit: (id: ToolkitId) => toolkits.get(id) ?? null }
  const wearable = (role: RoleId): boolean => startersOf(toolkits.values(), role).length === 0 && openPicksOf(code, roles.get(role)!).length === 0
  const gardener: RoleInfo = { id: GARDENER, name: nameOf(GARDENER), slot: 0, pickable: wearable(GARDENER), worksIn: roles.get(GARDENER)!.worksIn.kind }
  return [...others.map((role, at): RoleInfo => ({ id: role.id, name: nameOf(role.id), slot: at + 1, pickable: wearable(role.id), worksIn: role.worksIn.kind })), gardener]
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

const carryRefusal = (toolkits: ReadonlyMap<string, Toolkit>, role: RoleId, id: ToolkitId): readonly string[] => {
  const carried = toolkits.get(id)
  if (carried === undefined) return [`${role} carries ${id}, which no toolkit is: the closest is ${closest(id, toolkits.keys()).join(", ")}`]
  return carried.base === false ? [] : [baseCarryWords(role, carried)]
}

const toolkitsIn = (toolkits: ReadonlyMap<string, Toolkit>) => ({ toolkit: (id: ToolkitId): Toolkit | null => toolkits.get(id) ?? null })

const fillRefusals = (toolkits: ReadonlyMap<string, Toolkit>, filler: Toolkit): readonly string[] => {
  const opens = [...toolkits.values()].flatMap((toolkit) => Object.keys(toolkit.opens).map((name) => callName(toolkit.id, name as ToolName)))
  return Object.values(filler.parts).flatMap((part) =>
    Object.keys(part.fills).flatMap((key) => {
      const call = key as CallName
      const open = openOfCall(toolkitsIn(toolkits), call)
      const says = `${filler.id}'s part ${part.name} fills ${call}`
      if (open === null) return [`${says}, which is no open tool: the closest is ${closest(call, opens).join(", ")}`]
      return sameSchema(open.input, part.fills[key]!.input) ? [] : [`${says} taking another input than ${call}, which ${toolkitOf(call)} declares`]
    }),
  )
}

export const loadedCatalogue = (toolkits: Iterable<Toolkit>): Catalogue => {
  const all = [...toolkits]
  return { sources: loadedSources(all), components: componentCatalogue(all) }
}

const loadedSources = (toolkits: Iterable<Toolkit>): SourceCatalogue => ({ ...toolkitSources(toolkits), ...CORE_SOURCES })


const boundName = (region: Region): string | null => {
  const written = region as unknown as Record<string, unknown>
  return isRecord(written.source) && typeof written.source.name === "string" ? written.source.name : null
}

const componentRefusals = (toolkit: Toolkit, catalogue: Catalogue): readonly string[] =>
  Object.keys(toolkit.components).flatMap((name) => {
    const id = componentId(toolkit.id, name)
    const regions = toolkit.components[name]!.regions
    const unbound = regions.flatMap((region) => {
      const bound = boundName(region)
      return bound === null || Object.hasOwn(catalogue.sources, bound) ? [] : [`the component ${id} binds ${bound} in its region "${region.id}", which no loaded toolkit publishes: the closest are ${closest(bound, Object.keys(catalogue.sources)).join(", ")}`]
    })
    if (unbound.length > 0) return unbound
    const parsed = parseTemplate({ id, regions }, catalogue, "component")
    if (parsed.kind === "refused") return [`the component ${id} is no board: ${parsed.reasons.join(" ")}`]
    const refusal = componentRefusal(catalogue.components, id)
    return refusal === null ? [] : [refusal]
  })

export const loadRegistry = async (files: Files, load: Load, folders: readonly string[], provided: readonly Toolkit[]): Promise<Loaded> => {
  try {
    const layouts: Layout[] = []
    for (const folder of foldersOf(folders)) layouts.push(await layoutOf(files, folder))
    const foundToolkits = await loaded(files, load, layouts.map((layout) => ({ code: layout.code, at: layout.toolkits })), TOOLKIT)
    const toolkits = withProvided(foundToolkits, provided)
    const misfilled = [...foundToolkits.values()].flatMap(({ path, value }) => fillRefusals(toolkits, value).map((why) => `${path}: ${why}`))
    if (misfilled.length > 0) throw new Refused(misfilled.join("; "))
    const catalogue = loadedCatalogue(toolkits.values())
    const unbound = [...toolkits.values()].flatMap((toolkit) => componentRefusals(toolkit, catalogue).map((why) => `${foundToolkits.get(toolkit.id)?.path ?? `the toolkit ${toolkit.id} the daemon provides`}: ${why}`))
    if (unbound.length > 0) throw new Refused(unbound.join("; "))
    const found = await loaded(files, load, layouts.map((layout) => ({ code: layout.code, at: layout.roles })), ROLE)
    const roles = new Map([...found].map(([id, one]) => [id, holdingBase(one.value, toolkits.values())]))
    if (!roles.has(GARDENER)) throw new Refused(noGardener(layouts))
    const tool = (call: CallName): Tool | null => toolOfCall(toolkitsIn(toolkits), call)
    const unknown = [...found.values()].flatMap(({ path, value }) => value.tools.filter((call) => tool(call) === null && openOfCall(toolkitsIn(toolkits), call) === null).map((call) => `${path}: ${value.id} picks ${call}, which no toolkit has`))
    if (unknown.length > 0) throw new Refused(unknown.join("; "))
    const held = [...found.values()].flatMap(({ path, value }) => basePicks(value, toolkits.values()).map((why) => `${path}: ${why}`))
    if (held.length > 0) throw new Refused(held.join("; "))
    const carried = [...found.values()].flatMap(({ path, value }) => value.carries.flatMap((id) => carryRefusal(toolkits, value.id, id).map((why) => `${path}: ${why}`)))
    if (carried.length > 0) throw new Refused(carried.join("; "))
    const declared = componentCatalogue(toolkits.values())
    const unstarted = [...found.values()].flatMap(({ path, value }) => {
      const why = boardRefusal(value, declared)
      return why === null ? [] : [`${path}: ${why}`]
    })
    if (unstarted.length > 0) throw new Refused(unstarted.join("; "))
    const infos = roleInfos(roles, toolkits)
    const supervising = [...toolkits.values()].filter((toolkit) => toolkit.supervises !== null).sort((a, b) => a.id.localeCompare(b.id))
    const registry: Registry = {
      role: (id) => roles.get(id) ?? null,
      roles: () => infos,
      toolkit: (id) => toolkits.get(id) ?? null,
      toolkits: () => [...toolkits.values()].sort((a, b) => a.id.localeCompare(b.id)),
      tool,
      listing: (id) => listedOf(roleHeld(registry, id)),
      supervising: () => supervising,
    }
    return { kind: "loaded", registry, refused: [], from: (code) => ({ names: { roles: idsFrom(found, code), toolkits: namesFrom(foundToolkits, code) }, toolkits: idsFrom(foundToolkits, code) }) }
  } catch (error) {
    if (error instanceof Refused) return { kind: "refused", why: error.message }
    throw error
  }
}
