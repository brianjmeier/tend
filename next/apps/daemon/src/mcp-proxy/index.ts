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

import { MCP_PROXY_RESULT, SettingId, type Answer, type Json, type McpProxyServer, type McpProxyServerRow, type McpProxySignInStarted } from "../../../../packages/protocol/src/index"
import { done, refused } from "../../../../packages/tend/src/answers"
import type { ToolJsonSchema } from "../../../../packages/tend/src/action-schema"
import { CallName } from "../../../../packages/tend/src/ids"
import type { McpProxyAsk } from "../../../../packages/tend/src/tend"
import type { Listed } from "../registry/index"
import type { Http, Method } from "../../../../packages/world/src/index"
import type { SecretStore } from "../settings/index"

export const MCP_PROXY_SEARCH_AT_MOST = 50

export const MCP_PROXY_LIST_PAGES_AT_MOST = 20

export const MCP_PROXY_REDIRECT_URL = "http://127.0.0.1:7253/tend/mcp-proxy/signed-in"

export const mcpProxyPress = (machine: string): string => `MCP servers in ${machine}'s settings`

export type McpProxyTool = { readonly name: string; readonly description: string; readonly input: Json }

export type McpProxyFound = { readonly name: string; readonly description: string }

export type McpProxySearch = { readonly tools: readonly McpProxyFound[]; readonly unavailable: readonly { readonly server: string; readonly reason: string }[] }

export type Proxying<T> = { readonly kind: "answered"; readonly value: T } | { readonly kind: "refused"; readonly why: string }

export type McpProxy = {
  readonly machine: string
  rows(): Promise<Proxying<readonly McpProxyServerRow[]>>
  beginSignIn(server: string): Promise<Proxying<McpProxySignInStarted>>
  completeSignIn(key: string, landing: string): Promise<Proxying<McpProxyServerRow>>
  signOut(server: string): Promise<Proxying<string>>
  search(query: string): Promise<Proxying<McpProxySearch>>
  describe(name: string): Promise<Proxying<McpProxyTool>>
  tools(names: readonly string[]): Promise<readonly McpProxyTool[]>
  call(name: string, args: Json): Promise<Proxying<Json>>
}

export type McpProxyOptions = {
  readonly machine: string
  readonly servers: () => readonly McpProxyServer[]
  readonly secrets: SecretStore
  readonly fetch: FetchLike
  readonly randomKey: () => string
  readonly redirectUrl: string
  readonly clientVersion: string
}

const METHODS: readonly Method[] = ["GET", "POST", "PUT", "PATCH", "DELETE"]

export const fetchOver =
  (http: Http): FetchLike =>
  async (url, init) => {
    const request = new Request(url, init)
    const method = METHODS.find((one) => one === request.method) ?? null
    if (method === null) throw new TypeError(`Tend sends no ${request.method} request`)
    const sent = await http.send({ method, url: request.url, socket: null, headers: [...request.headers.entries()], body: new Uint8Array(await request.arrayBuffer()) }, request.signal)
    if (sent.kind !== "response") throw new TypeError(sent.why)
    return new Response(sent.status === 204 || sent.status === 304 ? null : new Uint8Array(sent.body), { status: sent.status, headers: sent.headers.map(([name, value]): [string, string] => [name, value]) })
  }

type Held = {
  readonly url: string
  readonly client: StoredOAuthClientInformation | null
  readonly tokens: StoredOAuthTokens | null
  readonly discovery: OAuthDiscoveryState | null
}

type Flow = {
  readonly key: string
  readonly server: string
  readonly url: string
  readonly state: string
  verifier: string | null
  authorizationUrl: URL | null
}

class Refused extends Error {}

const refuse = (why: string): never => {
  throw new Refused(why)
}

const wordsOf = (error: unknown): string => (error instanceof Error ? error.message : String(error))

const caught = async <T>(work: () => Promise<T>): Promise<Proxying<T>> => {
  try {
    return { kind: "answered", value: await work() }
  } catch (error) {
    if (error instanceof Refused) return { kind: "refused", why: error.message }
    throw error
  }
}

const splitName = (name: string): { readonly server: string; readonly tool: string } | null => {
  const dot = name.indexOf(".")
  return dot <= 0 || dot === name.length - 1 ? null : { server: name.slice(0, dot), tool: name.slice(dot + 1) }
}

const matches = (terms: readonly string[], tool: McpProxyFound): boolean => {
  const text = `${tool.name} ${tool.description}`.toLowerCase()
  return terms.every((term) => text.includes(term))
}

const parsedUrl = (text: string): URL | null => {
  try {
    return new URL(text)
  } catch {
    return null
  }
}

type Landing = { readonly code: string; readonly state: string | null; readonly iss: string | null }

const landingOf = (landing: string): Landing => {
  const trimmed = landing.trim()
  if (trimmed.length === 0) refuse("Paste the address the sign-in landed on, or its code.")
  const url = parsedUrl(trimmed)
  if (url === null) return { code: trimmed, state: null, iss: null }
  const code = url.searchParams.get("code")
  if (code === null) refuse(`The address the sign-in landed on carries no code${url.searchParams.has("error") ? `: ${url.searchParams.get("error") ?? ""}` : ""}.`)
  return { code: code ?? "", state: url.searchParams.get("state"), iss: url.searchParams.get("iss") }
}

const unheld = (url: string): Held => ({ url, client: null, tokens: null, discovery: null })

const heldOf = (text: string): Held => JSON.parse(text) as Held

export const mcpProxy = (options: McpProxyOptions): McpProxy => {
  const { machine } = options
  const press = mcpProxyPress(machine)
  const held = new Map<string, Held | null>()
  const generations = new Map<string, number>()
  const generationOf = (server: string): number => generations.get(server) ?? 0
  const flows = new Map<string, Flow>()

  const secretOf = (server: string): SettingId => SettingId.spelled(`mcpProxy:${machine}:${server}`)

  const serverNamed = (name: string): McpProxyServer | null => options.servers().find((server) => server.name === name) ?? null

  const urlOf = (server: string): string => serverNamed(server)?.url ?? refuse(`No MCP server is named "${server}" on ${machine}: add it under ${press}.`)

  const readHeld = async (server: string, url: string): Promise<Held> => {
    if (!held.has(server)) {
      const text = await options.secrets.read(secretOf(server))
      held.set(server, text === null ? null : heldOf(text))
    }
    const found = held.get(server) ?? null
    return found === null || found.url !== url ? unheld(url) : found
  }

  const writeHeld = async (server: string, next: Held, generation: number): Promise<void> => {
    if (generation !== generationOf(server)) return
    held.set(server, next)
    await options.secrets.keep(secretOf(server), JSON.stringify(next))
  }

  const isSignedIn = async (server: string, url: string): Promise<boolean> => (await readHeld(server, url)).tokens !== null

  const clientMetadata: OAuthClientMetadata = {
    client_name: "Tend",
    redirect_uris: [options.redirectUrl],
    grant_types: ["authorization_code", "refresh_token"],
    response_types: ["code"],
    token_endpoint_auth_method: "none",
  }

  const providerFor = (server: string, url: string, flow: Flow | null, generation: number): OAuthClientProvider => {
    const change = async (edit: (current: Held) => Held): Promise<void> => writeHeld(server, edit(await readHeld(server, url)), generation)
    return {
      get redirectUrl() {
        return options.redirectUrl
      },
      get clientMetadata() {
        return clientMetadata
      },
      state: () => flow?.state ?? options.randomKey(),
      clientInformation: async () => (await readHeld(server, url)).client ?? undefined,
      saveClientInformation: (client) => change((current) => ({ ...current, client })),
      tokens: async () => (await readHeld(server, url)).tokens ?? undefined,
      saveTokens: (tokens) => change((current) => ({ ...current, tokens })),
      redirectToAuthorization: (authorizationUrl) => {
        if (flow !== null) flow.authorizationUrl = authorizationUrl
      },
      saveCodeVerifier: (verifier) => {
        if (flow !== null) flow.verifier = verifier
      },
      codeVerifier: () => flow?.verifier ?? refuse("No sign-in is waiting for this server."),
      saveDiscoveryState: (discovery) => change((current) => ({ ...current, discovery })),
      discoveryState: async () => (await readHeld(server, url)).discovery ?? undefined,
      invalidateCredentials: (scope) =>
        change((current) => {
          if (scope === "all") return unheld(url)
          if (scope === "tokens") return { ...current, tokens: null }
          if (scope === "client") return { ...current, client: null, tokens: null }
          if (scope === "discovery") return { ...current, discovery: null }
          return current
        }),
    }
  }

  const signedOut = (server: string): never => refuse(`The MCP server "${server}" is signed out on ${machine}: sign in under ${press}.`)

  const silent = (server: string, url: string, error: unknown): never => refuse(`The MCP server "${server}" at ${url} did not answer (${wordsOf(error)}); check it under ${press}.`)

  const closed = async (client: Client): Promise<void> => {
    try {
      await client.close()
    } catch {
      return
    }
  }

  const withClient = async <T>(server: string, use: (client: Client) => Promise<T>): Promise<T> => {
    const url = urlOf(server)
    const generation = generationOf(server)
    if (!(await isSignedIn(server, url))) return signedOut(server)
    const transport = new StreamableHTTPClientTransport(new URL(url), { authProvider: providerFor(server, url, null, generation), fetch: options.fetch })
    const client = new Client({ name: "tend", version: options.clientVersion }, { listMaxPages: MCP_PROXY_LIST_PAGES_AT_MOST })
    const unauthorized = async (error: unknown): Promise<boolean> => error instanceof UnauthorizedError || !(await isSignedIn(server, url))
    try {
      try {
        await client.connect(transport)
      } catch (error) {
        if (error instanceof Refused) throw error
        return (await unauthorized(error)) ? signedOut(server) : silent(server, url, error)
      }
      try {
        return await use(client)
      } catch (error) {
        if (error instanceof Refused) throw error
        return (await unauthorized(error)) ? signedOut(server) : refuse(`The MCP server "${server}" refused the call: ${wordsOf(error)}`)
      }
    } finally {
      await closed(client)
    }
  }

  const listed = async (client: Client): Promise<readonly McpProxyTool[]> =>
    (await client.listTools()).tools.map((tool) => ({ name: tool.name, description: tool.description ?? "", input: tool.inputSchema as Json }))

  const serverTools = (server: string): Promise<readonly McpProxyTool[]> => withClient(server, async (client) => (await listed(client)).map((tool) => ({ ...tool, name: `${server}.${tool.name}` })))

  const rowOf = async (name: string): Promise<McpProxyServerRow> => {
    const server = serverNamed(name) ?? refuse(`No MCP server is named "${name}" on ${machine}.`)
    return { name, url: server.url, pinned: server.pinned, signedIn: await isSignedIn(name, server.url) }
  }

  const beginSignIn = async (server: string): Promise<McpProxySignInStarted> => {
    const url = urlOf(server)
    ;[...flows].filter(([, flow]) => flow.server === server).forEach(([key]) => flows.delete(key))
    const flow: Flow = { key: options.randomKey(), server, url, state: options.randomKey(), verifier: null, authorizationUrl: null }
    try {
      await auth(providerFor(server, url, flow, generationOf(server)), { serverUrl: url, fetchFn: options.fetch, forceReauthorization: true })
    } catch (error) {
      if (error instanceof Refused) throw error
      return silent(server, url, error)
    }
    if (flow.authorizationUrl === null) return refuse(`The MCP server "${server}" offered no sign-in address.`)
    flows.set(flow.key, flow)
    return { key: flow.key, url: flow.authorizationUrl.href }
  }

  const completeSignIn = async (key: string, landing: string): Promise<McpProxyServerRow> => {
    const flow = flows.get(key) ?? refuse("No MCP sign-in is waiting under that key: press Sign in again.")
    const { code, state, iss } = landingOf(landing)
    if (state !== null && state !== flow.state) refuse("That address belongs to another sign-in: press Sign in again.")
    if (serverNamed(flow.server)?.url !== flow.url) refuse(`The MCP server "${flow.server}" changed while it was signing in: press Sign in again.`)
    try {
      await auth(providerFor(flow.server, flow.url, flow, generationOf(flow.server)), { serverUrl: flow.url, authorizationCode: code, ...(iss === null ? {} : { iss }), fetchFn: options.fetch })
    } catch (error) {
      if (error instanceof Refused) throw error
      return refuse(`The MCP server "${flow.server}" refused the sign-in (${wordsOf(error)}): press Sign in again.`)
    } finally {
      flows.delete(key)
    }
    return rowOf(flow.server)
  }

  const signOut = async (server: string): Promise<string> => {
    generations.set(server, generationOf(server) + 1)
    ;[...flows].filter(([, flow]) => flow.server === server).forEach(([key]) => flows.delete(key))
    held.set(server, null)
    await options.secrets.remove(secretOf(server))
    return server
  }

  const toolOf = (name: string): { readonly server: string; readonly tool: string } => {
    const split = splitName(name)
    if (split === null || serverNamed(split.server) === null) return refuse(`"${name}" names no MCP tool: name it <server>.<tool>, with a server from ${press}.`)
    return split
  }

  const search = async (query: string): Promise<McpProxySearch> => {
    const terms = query.toLowerCase().split(/\s+/u).filter((term) => term.length > 0)
    const unavailable: { readonly server: string; readonly reason: string }[] = []
    const found: McpProxyFound[] = []
    for (const server of options.servers().map((one) => one.name).sort()) {
      const tools = await caught(() => serverTools(server))
      if (tools.kind === "refused") unavailable.push({ server, reason: tools.why })
      if (tools.kind === "answered") found.push(...tools.value.filter((tool) => matches(terms, tool)).map((tool) => ({ name: tool.name, description: tool.description })))
    }
    return { tools: found.slice(0, MCP_PROXY_SEARCH_AT_MOST), unavailable }
  }

  const describe = async (name: string): Promise<McpProxyTool> => {
    const { server } = toolOf(name)
    return (await serverTools(server)).find((tool) => tool.name === name) ?? refuse(`The MCP server "${server}" has no tool "${name}": find one with mcp_proxy.search.`)
  }

  const tools = async (names: readonly string[]): Promise<readonly McpProxyTool[]> => {
    const servers = [...new Set(names.flatMap((name) => splitName(name)?.server ?? []))].filter((server) => serverNamed(server) !== null)
    const read = await Promise.all(servers.map((server) => caught(() => serverTools(server))))
    return read.flatMap((one) => (one.kind === "answered" ? one.value : [])).filter((tool) => names.includes(tool.name))
  }

  const call = async (name: string, args: Json): Promise<Json> => {
    const { server, tool } = toolOf(name)
    const argumentsOf = typeof args === "object" && args !== null && !Array.isArray(args) ? (args as Record<string, unknown>) : refuse(`The arguments of ${name} are an object.`)
    return withClient(server, async (client) => (await client.callTool({ name: tool, arguments: argumentsOf })) as Json)
  }

  return {
    machine,
    rows: () => caught(() => Promise.all(options.servers().map((one) => one.name).sort().map(rowOf))),
    beginSignIn: (server) => caught(() => beginSignIn(server)),
    completeSignIn: (key, landing) => caught(() => completeSignIn(key, landing)),
    signOut: (server) => caught(() => signOut(server)),
    search: (query) => caught(() => search(query)),
    describe: (name) => caught(() => describe(name)),
    tools,
    call: (name, args) => caught(() => call(name, args)),
  }
}

const answerOf = <T>(read: Proxying<T>, field: string, value: (answer: T) => Json): Answer => (read.kind === "refused" ? refused("unreachable", read.why) : done(field, value(read.value)))

export const mcpProxyAnswer = async (proxying: McpProxy, asked: McpProxyAsk): Promise<Answer> => {
  if (asked.kind === "search") return answerOf(await proxying.search(asked.query), "found", (found) => found as unknown as Json)
  if (asked.kind === "describe") return answerOf(await proxying.describe(asked.name), "tool", (tool) => tool as unknown as Json)
  return answerOf(await proxying.call(asked.name, asked.arguments), MCP_PROXY_RESULT, (result) => result)
}

export const MCP_PROXY_CALL = CallName.spelled("mcp_proxy.call")

export const mcpProxyNamesFor = (held: readonly CallName[], pinned: readonly string[]): readonly string[] => (held.includes(MCP_PROXY_CALL) ? pinned : [])

export const mcpProxyListed = (tools: readonly McpProxyTool[]): readonly Listed[] =>
  tools.map((tool) => ({ call: MCP_PROXY_CALL, target: tool.name, mcp: tool.name.replaceAll(".", "_"), says: tool.description, input: tool.input as unknown as ToolJsonSchema }))

export const targetedInput = (listed: Listed, input: Json): Json => (listed.target === null ? input : { target: listed.target, arguments: JSON.stringify(input) })
