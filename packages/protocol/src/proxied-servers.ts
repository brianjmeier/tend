import { expectExactRecord, expectKeys, expectList, expectNonEmptyString, expectRecord, type Refuse } from "./decode"

export type ProxiedServer = {
  readonly url: string
  readonly pinned: readonly string[]
}

export type ProxiedServers = Readonly<Record<string, ProxiedServer>>

export type ProxiedServerRow = ProxiedServer & {
  readonly name: string
  readonly signedIn: boolean
}

export type ProxiedSignInStarted = { readonly key: string; readonly url: string }

/** The key a proxied call's answer travels under, so a projection hands the
 *  server's result on unchanged. */
export const PROXIED_RESULT = "proxiedResult"

export const PROXIED_SERVER_NAME = /^[A-Za-z0-9_-]{1,64}$/
const UNPROXIABLE_NAMES = new Set(["tend", "proxied"])

export const expectProxiedServerName = (name: string, where: string, refuse: Refuse): string => {
  if (!PROXIED_SERVER_NAME.test(name)) return refuse(`${where} must be letters, digits, - and _, at most 64 characters`)
  if (UNPROXIABLE_NAMES.has(name.toLowerCase())) return refuse(`${where} cannot be "${name}": Tend keeps that name for its own tools`)
  return name
}

const expectHttpUrl = (value: unknown, where: string, refuse: Refuse): string => {
  const text = expectNonEmptyString(value, where, refuse)
  let parsed: URL
  try {
    parsed = new URL(text)
  } catch {
    return refuse(`${where} must be an http(s) address`)
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return refuse(`${where} must be an http(s) address`)
  return parsed.href
}

export const decodeProxiedServer = (value: unknown, where: string, refuse: Refuse): ProxiedServer => {
  const record = expectRecord(value, where, refuse)
  expectKeys(record, ["url"], ["pinned"], where, refuse)
  const pinned = Object.hasOwn(record, "pinned")
    ? expectList(record.pinned, `${where}.pinned`, refuse, (tool, at) => expectNonEmptyString(tool, at, refuse))
    : []
  return { url: expectHttpUrl(record.url, `${where}.url`, refuse), pinned }
}

export const decodeProxiedServers = (value: unknown, where: string, refuse: Refuse): Record<string, ProxiedServer> =>
  Object.fromEntries(Object.entries(expectRecord(value, where, refuse)).map(([name, server]) =>
    [expectProxiedServerName(name, `${where} name "${name}"`, refuse), decodeProxiedServer(server, `${where}.${name}`, refuse)]))

export const decodeProxiedServersEdit = (value: unknown, where: string, refuse: Refuse): Record<string, ProxiedServer | null> =>
  Object.fromEntries(Object.entries(expectRecord(value, where, refuse)).map(([name, server]) =>
    [expectProxiedServerName(name, `${where} name "${name}"`, refuse), server === null ? null : decodeProxiedServer(server, `${where}.${name}`, refuse)]))

export const pinnedToolsOf = (servers: ProxiedServers): string[] =>
  Object.entries(servers).flatMap(([name, server]) => server.pinned.map((tool) => `${name}.${tool}`))

export const proxiedServersEdited = (
  servers: ProxiedServers,
  edit: Readonly<Record<string, ProxiedServer | null>>,
): Record<string, ProxiedServer> => {
  const next: Record<string, ProxiedServer> = { ...servers }
  for (const [name, server] of Object.entries(edit)) {
    if (server === null) delete next[name]
    else next[name] = server
  }
  return next
}

export const decodeProxiedServerRow = (value: unknown, where: string, refuse: Refuse): ProxiedServerRow => {
  const record = expectRecord(value, where, refuse)
  if (typeof record.signedIn !== "boolean") return refuse(`${where}.signedIn must be true or false`)
  return {
    name: expectNonEmptyString(record.name, `${where}.name`, refuse),
    ...decodeProxiedServer({ url: record.url, pinned: record.pinned }, where, refuse),
    signedIn: record.signedIn,
  }
}

export const decodeProxiedSignInStarted = (value: unknown, refuse: Refuse): ProxiedSignInStarted => {
  const record = expectExactRecord(value, ["key", "url"], "sign-in", refuse)
  return { key: expectNonEmptyString(record.key, "key", refuse), url: expectNonEmptyString(record.url, "url", refuse) }
}
