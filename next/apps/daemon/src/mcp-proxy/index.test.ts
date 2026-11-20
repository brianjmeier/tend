import { expect, test } from "bun:test"

import type { McpProxyServer, SettingId } from "../../../../packages/protocol/src/index"
import { fakeHttp } from "../../../../packages/world/src/fake"
import type { SecretStore } from "../settings/index"
import { fakeOAuthMcpServer, type FakeTool } from "./fake-server"
import { CallName } from "../../../../packages/tend/src/ids"
import { fetchOver, MCP_PROXY_CALL, MCP_PROXY_LIST_PAGES_AT_MOST, MCP_PROXY_REDIRECT_URL, mcpProxy, mcpProxyPress } from "./index"

const MACHINE = "mac"

const PRESS = mcpProxyPress(MACHINE)

const runQuery: FakeTool = {
  name: "run_query",
  description: "Run a query over a dataset.",
  inputSchema: { type: "object", properties: { dataset: { type: "string" } }, required: ["dataset"] },
  answer: (args) => ({ content: [{ type: "text", text: `rows of ${String(args.dataset)}` }], isError: false }),
}

const listBoards: FakeTool = {
  name: "list_boards",
  description: "List the team's boards.",
  inputSchema: { type: "object", properties: {}, required: [] },
  answer: () => ({ content: [{ type: "text", text: "no boards" }], isError: false }),
}

const keptSecrets = () => {
  const kept = new Map<string, string>()
  const store: SecretStore = {
    read: async (id) => kept.get(id) ?? null,
    keep: async (id, value) => {
      kept.set(id, value)
    },
    remove: async (id: SettingId) => {
      kept.delete(id)
    },
  }
  return { kept, store }
}

const answered = <T>(read: { readonly kind: "answered"; readonly value: T } | { readonly kind: "refused"; readonly why: string }): T => {
  if (read.kind === "refused") throw new Error(read.why)
  return read.value
}

const why = (read: { readonly kind: "answered" } | { readonly kind: "refused"; readonly why: string }): string => (read.kind === "refused" ? read.why : "answered")

const world = (tools: readonly FakeTool[] = [runQuery, listBoards]) => {
  const remote = fakeOAuthMcpServer({ origin: "https://notes.example", tools, paging: { kind: "one page" } })
  const secrets = keptSecrets()
  let servers: readonly McpProxyServer[] = [{ name: "notes", url: remote.mcpUrl, pinned: [] }]
  let keys = 0
  const proxying = mcpProxy({ machine: MACHINE, servers: () => servers, secrets: secrets.store, fetch: remote.fetch, randomKey: () => `key-${String(++keys)}`, redirectUrl: MCP_PROXY_REDIRECT_URL, clientVersion: "test" })
  const signIn = async () => {
    const started = answered(await proxying.beginSignIn("notes"))
    return answered(await proxying.completeSignIn(started.key, remote.approve(started.url)))
  }
  return { remote, secrets, proxying, signIn, setServers: (next: readonly McpProxyServer[]) => (servers = next) }
}

test("a configured server refuses calls until it is signed in, then a call reaches it and answers its result", async () => {
  const { proxying, signIn, remote } = world()
  expect(answered(await proxying.rows())).toEqual([{ name: "notes", url: remote.mcpUrl, pinned: [], signedIn: false }])
  expect(why(await proxying.call("notes.run_query", { dataset: "prod" }))).toBe(`The MCP server "notes" is signed out on mac: sign in under ${PRESS}.`)
  expect(remote.counts.calls).toBe(0)
  expect(await signIn()).toEqual({ name: "notes", url: remote.mcpUrl, pinned: [], signedIn: true })
  expect(remote.counts.registrations).toBe(1)
  expect(answered(await proxying.call("notes.run_query", { dataset: "prod" }))).toEqual({ content: [{ type: "text", text: "rows of prod" }], isError: false })
})

test("the sign-in lands on the redirect Tend registered, and a landing from another sign-in is refused", async () => {
  const { proxying, remote } = world()
  const first = answered(await proxying.beginSignIn("notes"))
  expect(new URL(first.url).searchParams.get("redirect_uri")).toBe(MCP_PROXY_REDIRECT_URL)
  const landing = new URL(remote.approve(first.url))
  landing.searchParams.set("state", "someone-else")
  expect(why(await proxying.completeSignIn(first.key, landing.href))).toBe("That address belongs to another sign-in: press Sign in again.")
  expect(answered(await proxying.rows())[0]!.signedIn).toBe(false)
})

test("the code alone, pasted without its address, signs in", async () => {
  const { proxying, remote } = world()
  const started = answered(await proxying.beginSignIn("notes"))
  const code = new URL(remote.approve(started.url)).searchParams.get("code")!
  expect(answered(await proxying.completeSignIn(started.key, code)).signedIn).toBe(true)
})

test("the tokens are kept only through the secret store, keyed by machine and server, and never in a row", async () => {
  const { proxying, signIn, secrets, remote } = world()
  await signIn()
  expect([...secrets.kept.keys()]).toEqual(["mcpProxy:mac:notes"])
  const kept = JSON.parse(secrets.kept.get("mcpProxy:mac:notes")!) as { tokens: { access_token: string; refresh_token: string } }
  const { access_token: access, refresh_token: refresh } = kept.tokens
  expect(remote.seenAuthorizations()).toEqual([])
  await proxying.call("notes.run_query", { dataset: "prod" })
  expect(remote.seenAuthorizations()).toContain(`Bearer ${access}`)
  const rows = JSON.stringify(await proxying.rows())
  expect([rows.includes(access), rows.includes(refresh)]).toEqual([false, false])
})

test("an expired access token is refreshed once and the call succeeds", async () => {
  const { proxying, signIn, remote } = world()
  await signIn()
  remote.expireAccessTokens()
  expect(answered(await proxying.call("notes.run_query", { dataset: "staging" }))).toEqual({ content: [{ type: "text", text: "rows of staging" }], isError: false })
  expect(remote.counts.refreshes).toBe(1)
  expect(answered(await proxying.call("notes.run_query", { dataset: "staging" }))).toEqual({ content: [{ type: "text", text: "rows of staging" }], isError: false })
  expect(remote.counts.refreshes).toBe(1)
})

test("a revoked refresh token marks the server signed out, and its calls say where to sign in", async () => {
  const { proxying, signIn, remote, secrets } = world()
  await signIn()
  remote.expireAccessTokens()
  remote.revokeRefreshTokens()
  expect(why(await proxying.call("notes.run_query", { dataset: "prod" }))).toBe(`The MCP server "notes" is signed out on mac: sign in under ${PRESS}.`)
  expect(answered(await proxying.rows())[0]!.signedIn).toBe(false)
  expect(JSON.parse(secrets.kept.get("mcpProxy:mac:notes")!).tokens).toBeNull()
})

test("search finds a tool as <server>.<tool> and describe answers its schema", async () => {
  const { proxying, signIn } = world()
  expect(answered(await proxying.search("query"))).toEqual({ tools: [], unavailable: [{ server: "notes", reason: `The MCP server "notes" is signed out on mac: sign in under ${PRESS}.` }] })
  await signIn()
  expect(answered(await proxying.search("notes query"))).toEqual({ tools: [{ name: "notes.run_query", description: runQuery.description }], unavailable: [] })
  expect(answered(await proxying.describe("notes.run_query"))).toEqual({ name: "notes.run_query", description: runQuery.description, input: runQuery.inputSchema })
  expect(await proxying.tools(["notes.list_boards", "elsewhere.thing"])).toEqual([{ name: "notes.list_boards", description: listBoards.description, input: listBoards.inputSchema }])
  expect(why(await proxying.describe("notes.missing"))).toBe('The MCP server "notes" has no tool "notes.missing": find one with mcp_proxy.search.')
})

test("search answers at most fifty tools", async () => {
  const many = Array.from({ length: 60 }, (_, at): FakeTool => ({ ...listBoards, name: `board_${String(at)}` }))
  const { proxying, signIn } = world(many)
  await signIn()
  expect(answered(await proxying.search("board")).tools.length).toBe(50)
})

test("an unreachable server answers a refusal naming the settings press", async () => {
  const { proxying, signIn, setServers } = world()
  await signIn()
  const http = fakeHttp()
  http.respond("POST", "https://notes.example/mcp", { kind: "unreachable", why: "connection refused" })
  const held = JSON.stringify({ url: "https://notes.example/mcp", client: null, tokens: { access_token: "a", token_type: "Bearer" }, discovery: null })
  const secrets: SecretStore = { read: async () => held, keep: async () => {}, remove: async () => {} }
  const unreachable = mcpProxy({ machine: MACHINE, servers: () => [{ name: "notes", url: "https://notes.example/mcp", pinned: [] }], secrets, fetch: fetchOver(http), randomKey: () => "k", redirectUrl: MCP_PROXY_REDIRECT_URL, clientVersion: "test" })
  expect(why(await unreachable.call("notes.run_query", {}))).toBe(`The MCP server "notes" at https://notes.example/mcp did not answer (connection refused); check it under ${PRESS}.`)
  setServers([])
  expect(why(await proxying.call("notes.run_query", {}))).toBe(`"notes.run_query" names no MCP tool: name it <server>.<tool>, with a server from ${PRESS}.`)
})

test("a refresh that finishes after sign-out does not put the tokens back", async () => {
  const { proxying, signIn, remote, secrets } = world()
  await signIn()
  remote.expireAccessTokens()
  const calling = proxying.call("notes.run_query", { dataset: "prod" })
  await proxying.signOut("notes")
  await calling
  expect(secrets.kept.size).toBe(0)
  expect(answered(await proxying.rows())[0]!.signedIn).toBe(false)
})

test("a server whose tool pages never end is read up to the page limit and listed as unavailable", async () => {
  const remote = fakeOAuthMcpServer({ origin: "https://looping.example", tools: [runQuery], paging: { kind: "never ends" } })
  const proxying = mcpProxy({ machine: MACHINE, servers: () => [{ name: "looping", url: remote.mcpUrl, pinned: [] }], secrets: keptSecrets().store, fetch: remote.fetch, randomKey: () => "k", redirectUrl: MCP_PROXY_REDIRECT_URL, clientVersion: "test" })
  const started = answered(await proxying.beginSignIn("looping"))
  await proxying.completeSignIn(started.key, remote.approve(started.url))
  const searched = answered(await proxying.search(""))
  expect([searched.tools, searched.unavailable.map((one) => one.server), searched.unavailable[0]!.reason.startsWith('The MCP server "looping" refused the call:')]).toEqual([[], ["looping"], true])
  expect(remote.counts.pages).toBe(MCP_PROXY_LIST_PAGES_AT_MOST)
})

test("a role that holds mcp_proxy.call is listed each pinned tool as one of its own, aimed at the call; one that does not, and one with nothing pinned, is listed none", async () => {
  const { proxying, signIn, setServers, remote } = world()
  await signIn()
  const unpinned = await proxying.listedFor([MCP_PROXY_CALL])
  setServers([{ name: "notes", url: remote.mcpUrl, pinned: ["list_boards"] }])
  const pinned = await proxying.listedFor([CallName.spelled("mcp_proxy.search"), MCP_PROXY_CALL])
  const without = await proxying.listedFor([CallName.spelled("mcp_proxy.search")])
  expect([unpinned, pinned, without]).toEqual([[], [{ call: MCP_PROXY_CALL, target: "notes.list_boards", mcp: "notes_list_boards", says: listBoards.description, input: listBoards.inputSchema as never }], []])
})
