import { flag, isRecord, list, struct, text, type Json } from "./decode"

export type ProxiedServer = { readonly name: string; readonly url: string; readonly pinned: readonly string[] }

export type ProxiedServerRow = ProxiedServer & { readonly signedIn: boolean }

export type ProxiedSignInStarted = { readonly key: string; readonly url: string }

export type ProxiedOn = { readonly machine: string }

export type ProxiedServerOn = { readonly machine: string; readonly server: string }

export type ProxiedLanding = { readonly machine: string; readonly key: string; readonly landing: string }

export const proxiedServerRow = struct<ProxiedServerRow>({ name: text, url: text, pinned: list(text), signedIn: flag })

export const proxiedSignInStarted = struct<ProxiedSignInStarted>({ key: text, url: text })

export const proxiedOn = struct<ProxiedOn>({ machine: text })

export const proxiedServerOn = struct<ProxiedServerOn>({ machine: text, server: text })

export const proxiedLanding = struct<ProxiedLanding>({ machine: text, key: text, landing: text })

export const PROXIED_RESULT = "proxiedResult"

export const PROXIED_NAME_AT_MOST = 64

const PROXIED_NAME = /^[A-Za-z0-9_-]{1,64}$/

const KEPT_FOR_TEND = ["tend", "proxied"]

export const NEW_PROXIED_SERVER: Json = { name: "", url: "", pinned: [] }

export const proxiedNameRefusal = (name: string, toolIds: readonly string[]): string | null => {
  if (!PROXIED_NAME.test(name)) return `a proxied server's name is letters, digits, - and _, at most ${PROXIED_NAME_AT_MOST} characters, and "${name}" is not`
  if (KEPT_FOR_TEND.includes(name.toLowerCase())) return `a proxied server cannot be named "${name}": Tend keeps that name for its own tools`
  if (toolIds.includes(name)) return `a proxied server cannot be named "${name}": a tool of Tend's is called that`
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
  if (!isRecord(value)) return "each proxied server is a name, an address and its pinned tools"
  const unknown = Object.keys(value).find((key) => !["name", "url", "pinned"].includes(key))
  if (unknown !== undefined) return `a proxied server does not know the key "${unknown}"`
  if (typeof value.name !== "string") return "each proxied server has a name"
  const named = proxiedNameRefusal(value.name, toolIds)
  if (named !== null) return named
  const url = urlRefusal(value.name, value.url)
  if (url !== null) return url
  const pinned = value.pinned
  if (!Array.isArray(pinned) || !pinned.every((tool) => typeof tool === "string" && tool !== "")) return `the pinned tools of ${value.name} are a list of its tools' names`
  return null
}

export const proxiedServersRefusal = (value: Json, toolIds: readonly string[]): string | null => {
  if (!Array.isArray(value)) return "the proxied servers are a list"
  const named = value.flatMap((one) => (isRecord(one) && typeof one.name === "string" ? [one.name] : []))
  const twice = named.find((name, at) => named.indexOf(name) !== at)
  if (twice !== undefined) return `two proxied servers are named ${twice}`
  return value.map((one) => serverRefusal(one, toolIds)).find((refusal) => refusal !== null) ?? null
}

export const proxiedServersIn = (value: Json): readonly ProxiedServer[] =>
  Array.isArray(value) && proxiedServersRefusal(value, []) === null ? value.map((one) => one as ProxiedServer) : []

export const pinnedToolsOf = (servers: readonly ProxiedServer[]): readonly string[] => servers.flatMap((server) => server.pinned.map((tool) => `${server.name}.${tool}`))
