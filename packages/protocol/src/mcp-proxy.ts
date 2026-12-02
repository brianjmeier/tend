import { flag, isRecord, list, struct, text, union, words, type Json } from "./decode"
import type { ListControl } from "./settings"

export type McpProxySignIn = { readonly kind: "registers" } | { readonly kind: "brought"; readonly clientId: string; readonly callback: string }

export type McpProxyServer = { readonly name: string; readonly url: string; readonly pinned: readonly string[]; readonly signIn: McpProxySignIn }

export type McpProxySecret = "unasked" | "kept" | "missing"

export type McpProxyServerRow = McpProxyServer & { readonly signedIn: boolean; readonly secret: McpProxySecret }

export type McpProxySignInStarted = { readonly key: string; readonly url: string }

export type McpProxyToolListed = { readonly name: string; readonly description: string }

export type McpProxyOn = { readonly machine: string }

export type McpProxyServerOn = { readonly machine: string; readonly server: string }

export type McpProxyLanding = { readonly machine: string; readonly key: string; readonly landing: string }

export const MCP_PROXY_REGISTERS: McpProxySignIn = { kind: "registers" }

const mcpProxySignIn = union<McpProxySignIn>({ registers: {}, brought: { clientId: text, callback: text } })

export const mcpProxyServerRow = struct<McpProxyServerRow>({ name: text, url: text, pinned: list(text), signIn: mcpProxySignIn, signedIn: flag, secret: words<McpProxySecret>(["unasked", "kept", "missing"]) })

export const mcpProxyToolListed = struct<McpProxyToolListed>({ name: text, description: text })

export const mcpProxySignInStarted = struct<McpProxySignInStarted>({ key: text, url: text })

export const mcpProxyOn = struct<McpProxyOn>({ machine: text })

export const mcpProxyServerOn = struct<McpProxyServerOn>({ machine: text, server: text })

export const mcpProxyLanding = struct<McpProxyLanding>({ machine: text, key: text, landing: text })

export const MCP_PROXY_RESULT = "mcpProxyResult"

export const MCP_PROXY_NAME_AT_MOST = 64

const MCP_PROXY_NAME = /^[A-Za-z0-9_-]{1,64}$/

const KEPT_FOR_TEND = ["tend", "mcp_proxy"]

export const MCP_PROXY_SERVERS_LIST: ListControl = {
  kind: "list",
  titledBy: "name",
  shows: [],
  starts: { name: "", url: "", pinned: [] },
  fields: [
    { path: ["name"], label: "Name", control: { kind: "text", trims: true }, when: null },
    { path: ["url"], label: "Address", control: { kind: "text", trims: true }, when: null },
    { path: ["pinned"], label: "Pinned tools", control: { kind: "mcpTools", server: ["name"] }, when: null },
  ],
}

export const mcpProxyNameRefusal = (name: string, toolIds: readonly string[]): string | null => {
  if (!MCP_PROXY_NAME.test(name)) return `an MCP server's name is letters, digits, - and _, at most ${MCP_PROXY_NAME_AT_MOST} characters, and "${name}" is not`
  if (KEPT_FOR_TEND.includes(name.toLowerCase())) return `an MCP server cannot be named "${name}": Tend keeps that name for its own tools`
  if (toolIds.includes(name)) return `an MCP server cannot be named "${name}": a toolkit of Tend's is called that`
  return null
}

const isHttp = (url: string): boolean => {
  try {
    const parsed = new URL(url)
    return parsed.protocol === "https:" || parsed.protocol === "http:"
  } catch {
    return false
  }
}

const urlRefusal = (name: string, url: unknown): string | null => (typeof url === "string" && isHttp(url) ? null : `the address of ${name} must be an http(s) address`)

const serverRefusal = (value: unknown, toolIds: readonly string[]): string | null => {
  if (!isRecord(value)) return "each MCP server is a name, an address and its pinned tools"
  const unknown = Object.keys(value).find((key) => !["name", "url", "pinned"].includes(key))
  if (unknown !== undefined) return `an MCP server does not know the key "${unknown}"`
  if (typeof value.name !== "string") return "each MCP server has a name"
  const named = mcpProxyNameRefusal(value.name, toolIds)
  if (named !== null) return named
  const url = urlRefusal(value.name, value.url)
  if (url !== null) return url
  const pinned = value.pinned
  if (!Array.isArray(pinned) || !pinned.every((tool) => typeof tool === "string" && tool !== "")) return `the pinned tools of ${value.name} are a list of its tools' names`
  return null
}

export const mcpProxyServersRefusal = (value: Json, toolIds: readonly string[]): string | null => {
  if (!Array.isArray(value)) return "the MCP servers are a list"
  const named = value.flatMap((one) => (isRecord(one) && typeof one.name === "string" ? [one.name] : []))
  const twice = named.find((name, at) => named.indexOf(name) !== at)
  if (twice !== undefined) return `two MCP servers are named ${twice}`
  return value.map((one) => serverRefusal(one, toolIds)).find((refusal) => refusal !== null) ?? null
}

export const mcpProxyServersIn = (value: Json): readonly McpProxyServer[] =>
  Array.isArray(value) && mcpProxyServersRefusal(value, []) === null ? value.map((one) => one as McpProxyServer) : []

export const pinnedToolsOf = (servers: readonly McpProxyServer[]): readonly string[] => servers.flatMap((server) => server.pinned.map((tool) => `${server.name}.${tool}`))

export const mcpProxyServersRead = (value: Json): Json => value
