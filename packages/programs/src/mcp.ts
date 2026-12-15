import { mcpProxyHost, parentFolderOf } from "../../protocol/src/index"
import { FileError, type World } from "../../world/src/index"
import { fieldsOf, type Fields } from "./fields"

export type NativeMcp = { readonly name: string; readonly host: string; readonly source: "user" | "project" | "plugin" }
export type McpWorld = Pick<World, "files" | "env">
export type McpPlace = { readonly cwd: string; readonly account: string | null }
export type NativeMcps = (world: McpWorld, place: McpPlace | null) => Promise<readonly NativeMcp[]>

export const configAt = async (world: McpWorld, path: string): Promise<Fields> => {
  try {
    if ((await world.files.size(path)) === null) return {}
    const raw = new TextDecoder().decode(await world.files.read(path))
    return fieldsOf(Bun.JSONC.parse(raw))
  } catch (error) {
    if (error instanceof FileError || error instanceof SyntaxError) return {}
    throw error
  }
}

export const remoteMcps = (entries: unknown, source: NativeMcp["source"]): NativeMcp[] =>
  Object.entries(fieldsOf(entries)).flatMap(([name, entry]) => {
    const { url, disabled, enabled } = fieldsOf(entry)
    if (disabled === true || enabled === false || typeof url !== "string" || !/^https?:\/\//i.test(url)) return []
    const host = mcpProxyHost(url)
    return host === null ? [] : [{ name, host, source }]
  })

export const parentsOf = (cwd: string | null): string[] => cwd === null ? [] : [...parentsOf(parentFolderOf(cwd)), cwd]
