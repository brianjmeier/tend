import { expect, test } from "bun:test"

import type { ProxiedServers } from "../../../../packages/protocol/src/proxied-servers"
import { fakeOAuthMcpServer, memorySecrets, type FakeTool } from "../test-support/fake-oauth-mcp-server"
import { createProxiedMcp, PROXIED_LIST_PAGES_AT_MOST, PROXIED_SETTINGS_PRESS } from "./proxied-mcp"
import { openMacKeychain } from "./secret-store"

const REDIRECT = "http://127.0.0.1:7253/tend/proxied-mcp/signed-in"

const echo: FakeTool = {
  name: "run_query",
  description: "Run a Honeycomb query over a dataset.",
  inputSchema: { type: "object", properties: { dataset: { type: "string" } }, required: ["dataset"] },
  answer: (args) => ({ content: [{ type: "text", text: `rows of ${String(args.dataset)}` }] }),
}
const boards: FakeTool = {
  name: "list_boards",
  description: "List the team's boards.",
  inputSchema: { type: "object" },
  answer: () => ({ content: [{ type: "text", text: "no boards" }] }),
}

const world = () => {
  const remote = fakeOAuthMcpServer({ origin: "https://honeycomb.test", tools: [echo, boards] })
  const secrets = memorySecrets()
  let servers: ProxiedServers = { honeycomb: { url: remote.mcpUrl, pinned: [] } }
  let keys = 0
  const proxied = createProxiedMcp({
    machine: "brian@mac",
    servers: () => servers,
    secrets: secrets.store,
    fetch: remote.fetch,
    randomKey: () => `key-${String(++keys)}`,
    redirectUrl: REDIRECT,
    clientVersion: "test",
  })
  const signIn = async () => {
    const started = await proxied.beginSignIn("honeycomb")
    return proxied.completeSignIn(started.key, remote.approve(started.url))
  }
  return { remote, secrets, proxied, signIn, setServers: (next: ProxiedServers) => { servers = next } }
}

test("a configured server refuses calls until it is signed in, then a call reaches it and answers its result", async () => {
  const { proxied, signIn, remote } = world()
  expect(await proxied.rows()).toEqual([{ name: "honeycomb", url: remote.mcpUrl, pinned: [], signedIn: false }])
  await expect(proxied.call("honeycomb.run_query", { dataset: "prod" })).rejects.toThrow(`is signed out on brian@mac: sign in with ${PROXIED_SETTINGS_PRESS} › Sign in.`)
  expect(remote.counts.calls).toBe(0)

  expect(await signIn()).toEqual({ name: "honeycomb", url: remote.mcpUrl, pinned: [], signedIn: true })
  expect(remote.counts.registrations).toBe(1)
  expect(await proxied.call("honeycomb.run_query", { dataset: "prod" })).toEqual({ content: [{ type: "text", text: "rows of prod" }] })
})

test("the sign-in lands on the redirect Tend registered, and a landing from another sign-in is refused", async () => {
  const { proxied, remote } = world()
  const first = await proxied.beginSignIn("honeycomb")
  expect(new URL(first.url).searchParams.get("redirect_uri")).toBe(REDIRECT)
  const landing = new URL(remote.approve(first.url))
  landing.searchParams.set("state", "someone-else")
  await expect(proxied.completeSignIn(first.key, landing.href)).rejects.toThrow("belongs to another sign-in")
  expect((await proxied.rows())[0]!.signedIn).toBe(false)
})

test("the tokens are kept only through the secret store, keyed by machine and server, and never in a row", async () => {
  const { proxied, signIn, secrets, remote } = world()
  await signIn()
  expect([...secrets.kept.keys()]).toEqual(["brian@mac/honeycomb"])
  const kept = JSON.parse(secrets.kept.get("brian@mac/honeycomb")!) as { tokens: { access_token: string; refresh_token: string } }
  const { access_token: access, refresh_token: refresh } = kept.tokens
  expect(remote.seenAuthorizations()).toEqual([])
  await proxied.call("honeycomb.run_query", { dataset: "prod" })
  expect(remote.seenAuthorizations()).toContain(`Bearer ${access}`)
  const rows = JSON.stringify(await proxied.rows())
  expect(rows).not.toContain(access)
  expect(rows).not.toContain(refresh)
})

test("an expired access token is refreshed once and the call succeeds", async () => {
  const { proxied, signIn, remote } = world()
  await signIn()
  remote.expireAccessTokens()
  expect(await proxied.call("honeycomb.run_query", { dataset: "staging" })).toEqual({ content: [{ type: "text", text: "rows of staging" }] })
  expect(remote.counts.refreshes).toBe(1)
  expect(await proxied.call("honeycomb.run_query", { dataset: "staging" })).toEqual({ content: [{ type: "text", text: "rows of staging" }] })
  expect(remote.counts.refreshes).toBe(1)
})

test("a revoked refresh token marks the server signed out, and its calls say where to sign in", async () => {
  const { proxied, signIn, remote, secrets } = world()
  await signIn()
  remote.expireAccessTokens()
  remote.revokeRefreshTokens()
  await expect(proxied.call("honeycomb.run_query", { dataset: "prod" })).rejects.toThrow(`sign in with ${PROXIED_SETTINGS_PRESS} › Sign in.`)
  expect((await proxied.rows())[0]!.signedIn).toBe(false)
  expect(JSON.parse(secrets.kept.get("brian@mac/honeycomb")!)).not.toHaveProperty("tokens")
})

test("search finds a tool as <server>.<tool> and describe answers its schema", async () => {
  const { proxied, signIn } = world()
  expect(await proxied.search("query")).toEqual({ tools: [], unavailable: [{ server: "honeycomb", reason: expect.stringContaining("signed out") }] })
  await signIn()
  expect(await proxied.search("honeycomb query")).toEqual({ tools: [{ name: "honeycomb.run_query", description: echo.description }], unavailable: [] })
  expect(await proxied.describe("honeycomb.run_query")).toEqual({ name: "honeycomb.run_query", description: echo.description, input: echo.inputSchema })
  expect(await proxied.tools(["honeycomb.list_boards", "elsewhere.thing"])).toEqual([{ name: "honeycomb.list_boards", description: boards.description, input: boards.inputSchema }])
  await expect(proxied.describe("honeycomb.missing")).rejects.toThrow('has no tool "honeycomb.missing"')
})

test("an unreachable server answers a refusal naming the settings press", async () => {
  const { proxied, signIn, setServers } = world()
  await signIn()
  const unreachable = createProxiedMcp({
    machine: "brian@mac",
    servers: () => ({ honeycomb: { url: "https://honeycomb.test/mcp", pinned: [] } }),
    secrets: { read: async () => JSON.stringify({ url: "https://honeycomb.test/mcp", tokens: { access_token: "a", token_type: "Bearer" } }), write: async () => {}, remove: async () => {} },
    fetch: async () => { throw new Error("connection refused") },
    randomKey: () => "k",
    redirectUrl: REDIRECT,
    clientVersion: "test",
  })
  await expect(unreachable.call("honeycomb.run_query", {})).rejects.toThrow(`did not answer (connection refused); check it in ${PROXIED_SETTINGS_PRESS}.`)
  setServers({})
  await expect(proxied.call("honeycomb.run_query", {})).rejects.toThrow('"honeycomb.run_query" names no proxied MCP tool')
})

test("the macOS keychain keeps a sign-in through security, its value on stdin and never in an argument", async () => {
  const items = new Map<string, string>()
  const argvs: string[][] = []
  const keychain = openMacKeychain(async (argv, stdin) => {
    argvs.push([...argv])
    if (argv[1] === "-i") {
      const [, , , , , account, , hex] = stdin.trim().split(" ")
      items.set(account!, hex!)
      return { exitCode: 0, stdout: "" }
    }
    const account = argv[argv.indexOf("-a") + 1]!
    if (argv[1] === "delete-generic-password") return { exitCode: items.delete(account) ? 0 : 44, stdout: "" }
    const hex = items.get(account)
    return hex === undefined ? { exitCode: 44, stdout: "" } : { exitCode: 0, stdout: `${hex}\n` }
  })
  expect(await keychain.read("brian@mac/honeycomb")).toBeUndefined()
  await keychain.write("brian@mac/honeycomb", '{"tokens":{"access_token":"secret-access"}}')
  expect(await keychain.read("brian@mac/honeycomb")).toBe('{"tokens":{"access_token":"secret-access"}}')
  expect(JSON.stringify(argvs)).not.toContain("secret-access")
  expect(JSON.stringify(argvs)).not.toContain(Buffer.from("secret-access").toString("hex"))
  await keychain.remove("brian@mac/honeycomb")
  await keychain.remove("brian@mac/honeycomb")
  expect(await keychain.read("brian@mac/honeycomb")).toBeUndefined()
})

test("a keychain that does not keep the value refuses the sign-in rather than losing it", async () => {
  const keychain = openMacKeychain(async (argv) => ({ exitCode: argv[1] === "-i" ? 0 : 44, stdout: "" }))
  await expect(keychain.write("brian@mac/honeycomb", "{}")).rejects.toThrow("The keychain refused to keep a proxied MCP sign-in")
})

test("a refresh that finishes after sign-out does not put the tokens back", async () => {
  const { proxied, signIn, remote, secrets } = world()
  await signIn()
  remote.expireAccessTokens()
  const calling = proxied.call("honeycomb.run_query", { dataset: "prod" }).catch(() => undefined)
  await proxied.signOut("honeycomb")
  await calling
  expect(secrets.kept.size).toBe(0)
  expect((await proxied.rows())[0]!.signedIn).toBe(false)
})

test("a server whose tool pages never end is read up to the page limit and listed as unavailable", async () => {
  const remote = fakeOAuthMcpServer({ origin: "https://looping.test", tools: [echo], nextCursor: (page) => `c-${String(page)}` })
  const proxied = createProxiedMcp({
    machine: "brian@mac",
    servers: () => ({ looping: { url: remote.mcpUrl, pinned: [] } }),
    secrets: memorySecrets().store,
    fetch: remote.fetch,
    randomKey: () => "k",
    redirectUrl: REDIRECT,
    clientVersion: "test",
  })
  const started = await proxied.beginSignIn("looping")
  await proxied.completeSignIn(started.key, remote.approve(started.url))
  expect(await proxied.search("")).toEqual({ tools: [], unavailable: [{ server: "looping", reason: expect.stringContaining('"looping" refused the call') }] })
  expect(remote.counts.pages).toBe(PROXIED_LIST_PAGES_AT_MOST)
})
