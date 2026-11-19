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

import { PROXIED_RESULT, SettingId, type Answer, type Json, type ProxiedServer, type ProxiedServerRow, type ProxiedSignInStarted } from "../../../../packages/protocol/src/index"
import { done, refused } from "../../../../packages/tend/src/answers"
import type { ToolJsonSchema } from "../../../../packages/tend/src/action-schema"
import { CallName, pickedCall, pickedTarget, type ToolPick } from "../../../../packages/tend/src/ids"
import type { ProxiedAsk } from "../../../../packages/tend/src/tend"
import type { Listed } from "../registry/index"
import type { Http, Method } from "../../../../packages/world/src/index"
import type { SecretStore } from "../settings/index"

export const PROXIED_SEARCH_AT_MOST = 50

export const PROXIED_LIST_PAGES_AT_MOST = 20

export const PROXIED_REDIRECT_URL = "http://127.0.0.1:7253/tend/proxied-mcp/signed-in"

export const proxiedPress = (machine: string): string => `Proxied servers in ${machine}'s settings`

export type ProxiedTool = { readonly name: string; readonly description: string; readonly input: Json }

export type ProxiedFound = { readonly name: string; readonly description: string }

export type ProxiedSearch = { readonly tools: readonly ProxiedFound[]; readonly unavailable: readonly { readonly server: string; readonly reason: string }[] }

export type Proxying<T> = { readonly kind: "answered"; readonly value: T } | { readonly kind: "refused"; readonly why: string }

export type Proxied = {
  readonly machine: string
  rows(): Promise<Proxying<readonly ProxiedServerRow[]>>
  beginSignIn(server: string): Promise<Proxying<ProxiedSignInStarted>>
  completeSignIn(key: string, landing: string): Promise<Proxying<ProxiedServerRow>>
  signOut(server: string): Promise<Proxying<string>>
  search(query: string): Promise<Proxying<ProxiedSearch>>
  describe(name: string): Promise<Proxying<ProxiedTool>>
  tools(names: readonly string[]): Promise<readonly ProxiedTool[]>
  call(name: string, args: Json): Promise<Proxying<Json>>
}

export type ProxiedOptions = {
  readonly machine: string
  readonly servers: () => readonly ProxiedServer[]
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

const matches = (terms: readonly string[], tool: ProxiedFound): boolean => {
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

export const proxied = (options: ProxiedOptions): Proxied => {
  const { machine } = options
  const press = proxiedPress(machine)
  const held = new Map<string, Held | null>()
  const generations = new Map<string, number>()
  const generationOf = (server: string): number => generations.get(server) ?? 0
  const flows = new Map<string, Flow>()

  const secretOf = (server: string): SettingId => SettingId.spelled(`proxied:${machine}:${server}`)

  const serverNamed = (name: string): ProxiedServer | null => options.servers().find((server) => server.name === name) ?? null

  const urlOf = (server: string): string => serverNamed(server)?.url ?? refuse(`No proxied server is named "${server}" on ${machine}: add it under ${press}.`)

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

  const signedOut = (server: string): never => refuse(`The proxied server "${server}" is signed out on ${machine}: sign in under ${press}.`)

  const silent = (server: string, url: string, error: unknown): never => refuse(`The proxied server "${server}" at ${url} did not answer (${wordsOf(error)}); check it under ${press}.`)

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
    const client = new Client({ name: "tend", version: options.clientVersion }, { listMaxPages: PROXIED_LIST_PAGES_AT_MOST })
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
        return (await unauthorized(error)) ? signedOut(server) : refuse(`The proxied server "${server}" refused the call: ${wordsOf(error)}`)
      }
    } finally {
      await closed(client)
    }
  }

  const listed = async (client: Client): Promise<readonly ProxiedTool[]> =>
    (await client.listTools()).tools.map((tool) => ({ name: tool.name, description: tool.description ?? "", input: tool.inputSchema as Json }))

  const serverTools = (server: string): Promise<readonly ProxiedTool[]> => withClient(server, async (client) => (await listed(client)).map((tool) => ({ ...tool, name: `${server}.${tool.name}` })))

  const rowOf = async (name: string): Promise<ProxiedServerRow> => {
    const server = serverNamed(name) ?? refuse(`No proxied server is named "${name}" on ${machine}.`)
    return { name, url: server.url, pinned: server.pinned, signedIn: await isSignedIn(name, server.url) }
  }

  const beginSignIn = async (server: string): Promise<ProxiedSignInStarted> => {
    const url = urlOf(server)
    ;[...flows].filter(([, flow]) => flow.server === server).forEach(([key]) => flows.delete(key))
    const flow: Flow = { key: options.randomKey(), server, url, state: options.randomKey(), verifier: null, authorizationUrl: null }
    try {
      await auth(providerFor(server, url, flow, generationOf(server)), { serverUrl: url, fetchFn: options.fetch, forceReauthorization: true })
    } catch (error) {
      if (error instanceof Refused) throw error
      return silent(server, url, error)
    }
    if (flow.authorizationUrl === null) return refuse(`The proxied server "${server}" offered no sign-in address.`)
    flows.set(flow.key, flow)
    return { key: flow.key, url: flow.authorizationUrl.href }
  }

  const completeSignIn = async (key: string, landing: string): Promise<ProxiedServerRow> => {
    const flow = flows.get(key) ?? refuse("No proxied sign-in is waiting under that key: press Sign in again.")
    const { code, state, iss } = landingOf(landing)
    if (state !== null && state !== flow.state) refuse("That address belongs to another sign-in: press Sign in again.")
    if (serverNamed(flow.server)?.url !== flow.url) refuse(`The proxied server "${flow.server}" changed while it was signing in: press Sign in again.`)
    try {
      await auth(providerFor(flow.server, flow.url, flow, generationOf(flow.server)), { serverUrl: flow.url, authorizationCode: code, ...(iss === null ? {} : { iss }), fetchFn: options.fetch })
    } catch (error) {
      if (error instanceof Refused) throw error
      return refuse(`The proxied server "${flow.server}" refused the sign-in (${wordsOf(error)}): press Sign in again.`)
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
    if (split === null || serverNamed(split.server) === null) return refuse(`"${name}" names no proxied tool: name it <server>.<tool>, with a server from ${press}.`)
    return split
  }

  const search = async (query: string): Promise<ProxiedSearch> => {
    const terms = query.toLowerCase().split(/\s+/u).filter((term) => term.length > 0)
    const unavailable: { readonly server: string; readonly reason: string }[] = []
    const found: ProxiedFound[] = []
    for (const server of options.servers().map((one) => one.name).sort()) {
      const tools = await caught(() => serverTools(server))
      if (tools.kind === "refused") unavailable.push({ server, reason: tools.why })
      if (tools.kind === "answered") found.push(...tools.value.filter((tool) => matches(terms, tool)).map((tool) => ({ name: tool.name, description: tool.description })))
    }
    return { tools: found.slice(0, PROXIED_SEARCH_AT_MOST), unavailable }
  }

  const describe = async (name: string): Promise<ProxiedTool> => {
    const { server } = toolOf(name)
    return (await serverTools(server)).find((tool) => tool.name === name) ?? refuse(`The proxied server "${server}" has no tool "${name}": find one with proxied.search.`)
  }

  const tools = async (names: readonly string[]): Promise<readonly ProxiedTool[]> => {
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

export const proxiedAnswer = async (proxying: Proxied, asked: ProxiedAsk): Promise<Answer> => {
  if (asked.kind === "search") return answerOf(await proxying.search(asked.query), "found", (found) => found as unknown as Json)
  if (asked.kind === "describe") return answerOf(await proxying.describe(asked.name), "tool", (tool) => tool as unknown as Json)
  return answerOf(await proxying.call(asked.name, asked.arguments), PROXIED_RESULT, (result) => result)
}

export const PROXIED_CALL = CallName.spelled("proxied.call")

export const proxiedNamesFor = (picks: readonly ToolPick[], pinned: readonly string[]): readonly string[] => {
  const called = picks.filter((pick) => pickedCall(pick) === PROXIED_CALL)
  const whole = called.some((pick) => pickedTarget(pick) === null)
  const targets = called.flatMap((pick) => pickedTarget(pick) ?? [])
  return [...new Set([...(whole ? pinned : []), ...targets])]
}

export const proxiedListed = (tools: readonly ProxiedTool[]): readonly Listed[] =>
  tools.map((tool) => ({ call: PROXIED_CALL, target: tool.name, mcp: tool.name.replaceAll(".", "_"), says: tool.description, input: tool.input as unknown as ToolJsonSchema }))

export const targetedInput = (listed: Listed, input: Json): Json => (listed.target === null ? input : { target: listed.target, arguments: JSON.stringify(input) })
