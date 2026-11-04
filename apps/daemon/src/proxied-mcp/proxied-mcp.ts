import {
  auth,
  Client,
  StreamableHTTPClientTransport,
  UnauthorizedError,
  type FetchLike,
  type OAuthClientMetadata,
  type OAuthClientProvider,
  type OAuthDiscoveryState,
  type StoredOAuthClientInformation,
  type StoredOAuthTokens,
} from "@modelcontextprotocol/client"

import { messageOf, speakably } from "../../../../packages/protocol/src/errors"
import type { ProxiedServerRow, ProxiedServers, ProxiedSignInStarted } from "../../../../packages/protocol/src/proxied-servers"
import type { SecretStore } from "./secret-store"

export const PROXIED_SETTINGS_PRESS = "Settings › Agents › Proxied MCP servers"
export const PROXIED_SEARCH_AT_MOST = 50
export const PROXIED_LIST_PAGES_AT_MOST = 20
/** Where a proxied sign-in lands: nothing listens there, so the person
 *  pastes the address the browser shows into Settings, on the Mac or for a devbox. */
export const PROXIED_REDIRECT_URL = "http://127.0.0.1:7253/tend/proxied-mcp/signed-in"

export type ProxiedTool = { readonly name: string; readonly description: string; readonly input: Record<string, unknown> }
export type ProxiedFound = { readonly name: string; readonly description: string }
export type ProxiedSearchAnswer = {
  readonly tools: readonly ProxiedFound[]
  readonly unavailable: readonly { readonly server: string; readonly reason: string }[]
}
export type ProxiedCallResult = Record<string, unknown>

export type ProxiedMcp = {
  readonly machine: string
  rows(): Promise<ProxiedServerRow[]>
  beginSignIn(server: string): Promise<ProxiedSignInStarted>
  completeSignIn(key: string, landing: string): Promise<ProxiedServerRow>
  signOut(server: string): Promise<void>
  /** The configured server a `<server>.<tool>` name reaches, if any. */
  serverOf(name: string): string | undefined
  search(query: string): Promise<ProxiedSearchAnswer>
  describe(name: string): Promise<ProxiedTool>
  /** The named tools, as the catalogue lists them; a signed-out or silent server lists none. */
  tools(names: readonly string[]): Promise<ProxiedTool[]>
  call(name: string, args: Record<string, unknown>): Promise<ProxiedCallResult>
  /** Moves whenever the servers or a sign-in change, so a listing built on them is rebuilt. */
  listingKey(): string
}

type Held = {
  readonly url: string
  readonly client?: StoredOAuthClientInformation
  readonly tokens?: StoredOAuthTokens
  readonly discovery?: OAuthDiscoveryState
}

type Flow = {
  readonly key: string
  readonly server: string
  readonly url: string
  readonly state: string
  verifier: string | undefined
  authorizationUrl: URL | undefined
}

const splitName = (name: string): { readonly server: string; readonly tool: string } | undefined => {
  const dot = name.indexOf(".")
  return dot <= 0 || dot === name.length - 1 ? undefined : { server: name.slice(0, dot), tool: name.slice(dot + 1) }
}

const matches = (terms: readonly string[], tool: ProxiedFound): boolean => {
  const text = `${tool.name} ${tool.description}`.toLowerCase()
  return terms.every((term) => text.includes(term))
}

const landingCodeOf = (landing: string): { readonly code: string; readonly state: string | null; readonly iss: string | null } => {
  const trimmed = landing.trim()
  if (trimmed.length === 0) speakably("Paste the address the sign-in landed on, or its code.")
  let url: URL | undefined
  try {
    url = new URL(trimmed)
  } catch {
    url = undefined
  }
  if (url === undefined) return { code: trimmed, state: null, iss: null }
  const code = url.searchParams.get("code") ?? speakably(`The address the sign-in landed on carries no code${url.searchParams.has("error") ? `: ${url.searchParams.get("error") ?? ""}` : ""}.`)
  return { code, state: url.searchParams.get("state"), iss: url.searchParams.get("iss") }
}

export const createProxiedMcp = (options: {
  readonly machine: string
  readonly servers: () => ProxiedServers
  readonly secrets: SecretStore
  readonly fetch: FetchLike
  readonly randomKey: () => string
  readonly redirectUrl: string
  readonly clientVersion: string
}): ProxiedMcp => {
  const held = new Map<string, Held | null>()
  const generations = new Map<string, number>()
  const generationOf = (server: string): number => generations.get(server) ?? 0
  let signIns = 0
  const flows = new Map<string, Flow>()

  const secretKeyOf = (server: string): string => `${options.machine}/${server}`

  const urlOf = (server: string): string =>
    options.servers()[server]?.url ?? speakably(`No proxied MCP server is named "${server}" on ${options.machine}; add it in ${PROXIED_SETTINGS_PRESS}.`)

  const readHeld = async (server: string, url: string): Promise<Held> => {
    if (!held.has(server)) {
      const text = await options.secrets.read(secretKeyOf(server))
      held.set(server, text === undefined ? null : JSON.parse(text) as Held)
    }
    const found = held.get(server)
    return found === null || found === undefined || found.url !== url ? { url } : found
  }

  const writeHeld = async (server: string, next: Held, generation: number): Promise<void> => {
    if (generation !== generationOf(server)) return
    if ((held.get(server)?.tokens === undefined) !== (next.tokens === undefined)) signIns += 1
    held.set(server, next)
    await options.secrets.write(secretKeyOf(server), JSON.stringify(next))
  }

  const isSignedIn = async (server: string, url: string): Promise<boolean> => (await readHeld(server, url)).tokens !== undefined

  const clientMetadata: OAuthClientMetadata = {
    client_name: "Tend",
    redirect_uris: [options.redirectUrl],
    grant_types: ["authorization_code", "refresh_token"],
    response_types: ["code"],
    token_endpoint_auth_method: "none",
  }

  const providerFor = (server: string, url: string, flow: Flow | undefined, generation: number): OAuthClientProvider => {
    const change = async (edit: (current: Held) => Held): Promise<void> => writeHeld(server, edit(await readHeld(server, url)), generation)
    return {
      get redirectUrl() { return options.redirectUrl },
      get clientMetadata() { return clientMetadata },
      state: () => flow?.state ?? options.randomKey(),
      clientInformation: async () => (await readHeld(server, url)).client,
      saveClientInformation: (client) => change((current) => ({ ...current, client })),
      tokens: async () => (await readHeld(server, url)).tokens,
      saveTokens: (tokens) => change((current) => ({ ...current, tokens })),
      redirectToAuthorization: (authorizationUrl) => {
        if (flow !== undefined) flow.authorizationUrl = authorizationUrl
      },
      saveCodeVerifier: (verifier) => {
        if (flow !== undefined) flow.verifier = verifier
      },
      codeVerifier: () => flow?.verifier ?? speakably("No sign-in is waiting for this server."),
      saveDiscoveryState: (discovery) => change((current) => ({ ...current, discovery })),
      discoveryState: async () => (await readHeld(server, url)).discovery,
      invalidateCredentials: (scope) => change((current) => {
        if (scope === "all") return { url }
        if (scope === "tokens") return { url, ...(current.client === undefined ? {} : { client: current.client }), ...(current.discovery === undefined ? {} : { discovery: current.discovery }) }
        if (scope === "client") return { url, ...(current.discovery === undefined ? {} : { discovery: current.discovery }) }
        if (scope === "discovery") return { url, ...(current.client === undefined ? {} : { client: current.client }), ...(current.tokens === undefined ? {} : { tokens: current.tokens }) }
        return current
      }),
    }
  }

  const signedOut = (server: string): never =>
    speakably(`The proxied MCP server "${server}" is signed out on ${options.machine}: sign in with ${PROXIED_SETTINGS_PRESS} › Sign in.`)

  const silent = (server: string, url: string, error: unknown): never =>
    speakably(`The proxied MCP server "${server}" at ${url} did not answer (${messageOf(error)}); check it in ${PROXIED_SETTINGS_PRESS}.`)

  const withClient = async <T>(server: string, use: (client: Client) => Promise<T>): Promise<T> => {
    const url = urlOf(server)
    const generation = generationOf(server)
    if (!await isSignedIn(server, url)) return signedOut(server)
    const transport = new StreamableHTTPClientTransport(new URL(url), { authProvider: providerFor(server, url, undefined, generation), fetch: options.fetch })
    const client = new Client({ name: "tend", version: options.clientVersion }, { listMaxPages: PROXIED_LIST_PAGES_AT_MOST })
    const outOf = async (error: unknown): Promise<never> =>
      error instanceof UnauthorizedError || !await isSignedIn(server, url) ? signedOut(server) : silent(server, url, error)
    try {
      await client.connect(transport).catch(outOf)
      return await use(client).catch(async (error: unknown) => {
        if (error instanceof UnauthorizedError || !await isSignedIn(server, url)) return signedOut(server)
        return speakably(`The proxied MCP server "${server}" refused the call: ${messageOf(error)}`)
      })
    } finally {
      await client.close().catch(() => undefined)
    }
  }

  const listed = async (client: Client): Promise<ProxiedTool[]> =>
    (await client.listTools()).tools.map((tool) => ({ name: tool.name, description: tool.description ?? "", input: tool.inputSchema as Record<string, unknown> }))

  const serverTools = (server: string): Promise<ProxiedTool[]> =>
    withClient(server, async (client) => (await listed(client)).map((tool) => ({ ...tool, name: `${server}.${tool.name}` })))

  const rowOf = async (name: string): Promise<ProxiedServerRow> => {
    const server = options.servers()[name] ?? speakably(`No proxied MCP server is named "${name}".`)
    return { name, url: server.url, pinned: server.pinned, signedIn: await isSignedIn(name, server.url) }
  }

  const rows = async (): Promise<ProxiedServerRow[]> => Promise.all(Object.keys(options.servers()).sort().map(rowOf))

  const beginSignIn = async (server: string): Promise<ProxiedSignInStarted> => {
    const url = urlOf(server)
    for (const [key, flow] of flows) if (flow.server === server) flows.delete(key)
    const flow: Flow = { key: options.randomKey(), server, url, state: options.randomKey(), verifier: undefined, authorizationUrl: undefined }
    try {
      await auth(providerFor(server, url, flow, generationOf(server)), { serverUrl: url, fetchFn: options.fetch, forceReauthorization: true })
    } catch (error) {
      return silent(server, url, error)
    }
    if (flow.authorizationUrl === undefined) return speakably(`The proxied MCP server "${server}" offered no sign-in address.`)
    flows.set(flow.key, flow)
    return { key: flow.key, url: flow.authorizationUrl.href }
  }

  const completeSignIn = async (key: string, landing: string): Promise<ProxiedServerRow> => {
    const flow = flows.get(key) ?? speakably("No proxied sign-in is waiting under that key; press Sign in again.")
    const { code, state, iss } = landingCodeOf(landing)
    if (state !== null && state !== flow.state) speakably("That address belongs to another sign-in; press Sign in again.")
    if (options.servers()[flow.server]?.url !== flow.url) speakably(`The proxied MCP server "${flow.server}" changed while it was signing in; press Sign in again.`)
    try {
      await auth(providerFor(flow.server, flow.url, flow, generationOf(flow.server)), { serverUrl: flow.url, authorizationCode: code, ...(iss === null ? {} : { iss }), fetchFn: options.fetch })
    } catch (error) {
      return speakably(`The proxied MCP server "${flow.server}" refused the sign-in (${messageOf(error)}); press Sign in again.`)
    } finally {
      flows.delete(key)
    }
    return rowOf(flow.server)
  }

  const signOut = async (server: string): Promise<void> => {
    generations.set(server, generationOf(server) + 1)
    for (const [key, flow] of flows) if (flow.server === server) flows.delete(key)
    signIns += 1
    held.set(server, null)
    await options.secrets.remove(secretKeyOf(server))
  }

  const serverOf = (name: string): string | undefined => {
    const split = splitName(name)
    return split !== undefined && Object.hasOwn(options.servers(), split.server) ? split.server : undefined
  }

  const toolOf = (name: string): { readonly server: string; readonly tool: string } => {
    const split = splitName(name)
    if (split === undefined || serverOf(name) === undefined) speakably(`"${name}" names no proxied MCP tool: name it <server>.<tool>, with a server from ${PROXIED_SETTINGS_PRESS}.`)
    return split
  }

  const search = async (query: string): Promise<ProxiedSearchAnswer> => {
    const terms = query.toLowerCase().split(/\s+/u).filter((term) => term.length > 0)
    const unavailable: { server: string; reason: string }[] = []
    const found: ProxiedFound[] = []
    for (const server of Object.keys(options.servers()).sort()) {
      try {
        for (const tool of await serverTools(server)) if (matches(terms, tool)) found.push({ name: tool.name, description: tool.description })
      } catch (error) {
        unavailable.push({ server, reason: messageOf(error) })
      }
    }
    return { tools: found.slice(0, PROXIED_SEARCH_AT_MOST), unavailable }
  }

  const describe = async (name: string): Promise<ProxiedTool> => {
    const { server } = toolOf(name)
    return (await serverTools(server)).find((tool) => tool.name === name) ??
      speakably(`The proxied MCP server "${server}" has no tool "${name}"; find one with proxied.search.`)
  }

  const tools = async (names: readonly string[]): Promise<ProxiedTool[]> => {
    const servers = [...new Set(names.flatMap((name) => serverOf(name) ?? []))]
    const listedTools = await Promise.all(servers.map((server) => serverTools(server).catch(() => [])))
    return listedTools.flat().filter((tool) => names.includes(tool.name))
  }

  const call = async (name: string, args: Record<string, unknown>): Promise<ProxiedCallResult> => {
    const { server, tool } = toolOf(name)
    return withClient(server, async (client) => await client.callTool({ name: tool, arguments: args }) as ProxiedCallResult)
  }

  const listingKey = (): string => `${String(signIns)}\n${JSON.stringify(options.servers())}`

  return { machine: options.machine, rows, beginSignIn, completeSignIn, signOut, serverOf, search, describe, tools, call, listingKey }
}
