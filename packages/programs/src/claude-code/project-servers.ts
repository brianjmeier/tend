import { isRecord } from "../../../protocol/src/index"
import { FileError, type World } from "../../../world/src/index"
import { objectAt, type Personal } from "../home"
import type { LaunchRefusal } from "../index"

type Files = World["files"]

export type Unapproved = { readonly kind: "read"; readonly names: readonly string[] } | LaunchRefusal

type Listed = { readonly kind: "listed"; readonly names: readonly string[] } | { readonly kind: "unread"; readonly why: string }

type Approved = { readonly kind: "all" } | { readonly kind: "named"; readonly names: readonly string[] }

const upward = (folder: string): readonly string[] => {
  if (folder === "/") return []
  const parent = folder.slice(0, folder.lastIndexOf("/")) || "/"
  return [folder, ...upward(parent)]
}

const trimmed = (folder: string): string => folder.replace(/\/+$/, "") || "/"

const canonical = async (files: Files, folder: string): Promise<string | null> => {
  try {
    return trimmed(await files.canonicalize(folder))
  } catch (error) {
    if (error instanceof FileError) return null
    throw error
  }
}

const textAt = async (files: Files, path: string): Promise<string | null> => {
  if ((await files.kind(path)).kind === "missing") return null
  try {
    return new TextDecoder().decode(await files.read(path))
  } catch (error) {
    if (error instanceof FileError) return null
    throw error
  }
}

const serversAt = async (files: Files, folder: string): Promise<Listed> => {
  const path = `${folder === "/" ? "" : folder}/.mcp.json`
  const text = await textAt(files, path)
  if (text === null || text.trim() === "") return { kind: "listed", names: [] }
  try {
    const parsed: unknown = JSON.parse(text)
    const servers = isRecord(parsed) ? parsed.mcpServers : undefined
    return { kind: "listed", names: isRecord(servers) ? Object.keys(servers) : [] }
  } catch (error) {
    if (error instanceof SyntaxError) return { kind: "unread", why: `${path} is not JSON Tend can read, so Tend cannot keep its MCP servers off until the person approves them` }
    throw error
  }
}

const gitRoot = async (files: Files, folder: string): Promise<string> => {
  for (const at of upward(folder)) if ((await files.kind(`${at}/.git`)).kind !== "missing") return at
  return folder
}

const heldAt = async (files: Files, path: string): Promise<Record<string, unknown> | null> => {
  try {
    const held = await objectAt(files, path)
    return held.kind === "held" ? held.value : null
  } catch (error) {
    if (error instanceof FileError) return null
    throw error
  }
}

const approvedIn = (entry: unknown): Approved => {
  if (!isRecord(entry)) return { kind: "named", names: [] }
  if (entry.enableAllProjectMcpServers === true) return { kind: "all" }
  const names = Array.isArray(entry.enabledMcpjsonServers) ? entry.enabledMcpjsonServers : []
  return { kind: "named", names: names.filter((name): name is string => typeof name === "string") }
}

const approvals = async (files: Files, person: Personal | null, folders: readonly string[]): Promise<readonly Approved[]> => {
  if (person === null) return []
  const settings = await heldAt(files, `${person.primary}/settings.json`)
  const projects = (await heldAt(files, `${person.top}/.claude.json`))?.projects
  const roots = await Promise.all(folders.map((folder) => gitRoot(files, folder)))
  return [approvedIn(settings), ...roots.map((root) => approvedIn(isRecord(projects) ? projects[root] : null))]
}

const insideCheckout = async (files: Files, folder: string): Promise<readonly string[]> => {
  const root = await gitRoot(files, folder)
  return upward(folder).filter((at) => at === root || at.startsWith(`${root}/`))
}

export const unapprovedServers = async (files: Files, cwd: string, person: Personal | null): Promise<Unapproved> => {
  const given = trimmed(cwd)
  const folders = [...new Set([given, (await canonical(files, given)) ?? given])]
  const inside = await Promise.all(folders.map((folder) => insideCheckout(files, folder)))
  const named = new Set<string>()
  for (const at of new Set(inside.flat())) {
    const listed = await serversAt(files, at)
    if (listed.kind === "unread") return { kind: "invalid", why: listed.why }
    for (const name of listed.names) named.add(name)
  }
  if (named.size === 0) return { kind: "read", names: [] }
  const approved = await approvals(files, person, folders)
  if (approved.some((one) => one.kind === "all")) return { kind: "read", names: [] }
  const allowed = new Set(approved.flatMap((one) => (one.kind === "named" ? one.names : [])))
  return { kind: "read", names: [...named].filter((name) => !allowed.has(name)).sort() }
}
