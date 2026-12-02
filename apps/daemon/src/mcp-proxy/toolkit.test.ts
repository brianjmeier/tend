import { describe, expect, test } from "bun:test"

import type { Json, McpProxyServer, ProgramTools } from "../../../../packages/protocol/src/index"
import { done, refused } from "../../../../packages/tend/src/answers"
import { defineRole } from "../../../../packages/tend/src/role"
import { garden } from "../../../../packages/tend/src/testing/index"
import type { SecretStore } from "../settings/index"
import { fakeOAuthMcpServer, NO_SECRET_CARRIED, type FakeTool } from "./fake-server"
import { MCP_PROXY_REDIRECT_URL, mcpProxy } from "./index"
import { mcpProxyToolkit } from "./toolkit"

const role = (id: string, tools: readonly string[], programTools: ProgramTools) =>
  defineRole({ id, tools, listens: [], skills: [], settings: [], secrets: [], board: "board.garden", helpers: [], carries: [], worksIn: { kind: "folder" }, programTools, palette: "role-1", offeredFirst: false })

const runQuery: FakeTool = {
  name: "run_query",
  description: "Run a query over a dataset.",
  inputSchema: { type: "object", properties: { dataset: { type: "string" } }, required: ["dataset"] },
  answer: (args) => ({ content: [{ type: "text", text: `rows of ${String(args.dataset)}` }], isError: false }),
}

const keptSecrets = (): SecretStore => {
  const kept = new Map<string, string>()
  return {
    read: async (id) => kept.get(id) ?? null,
    keep: async (id, value) => {
      kept.set(id, value)
    },
    remove: async (id) => {
      kept.delete(id)
    },
  }
}

const planted = async (signIn: boolean) => {
  const remote = fakeOAuthMcpServer({ origin: "https://notes.example", tools: [runQuery], paging: { kind: "one page" }, clients: { kind: "registered" } })
  const servers: readonly McpProxyServer[] = [{ name: "notes", url: remote.mcpUrl, pinned: [], signIn: { kind: "registers" } }]
  let keys = 0
  const proxying = mcpProxy({ machine: "mac", servers: () => servers, secrets: keptSecrets(), fetch: remote.fetch, secretCarrier: NO_SECRET_CARRIED, randomKey: () => `key-${String(++keys)}`, redirectUrl: MCP_PROXY_REDIRECT_URL, clientVersion: "test" })
  if (signIn) {
    const started = await proxying.beginSignIn("notes")
    if (started.kind === "refused") throw new Error(started.why)
    await proxying.completeSignIn(started.value.key, remote.approve(started.value.url))
  }
  const toolkit = mcpProxyToolkit(proxying)
  return { g: garden({ toolkits: [toolkit], roles: [role("prober", [], "all"), role("reader", [], "none")] }), remote, tool: toolkit }
}

describe("mcp-proxy", () => {
  test("a role that holds none of its program's own tools holds none of the proxy's tools, and a call to one is refused before it reaches a server", async () => {
    const { g, remote } = await planted(true)
    const reader = g.wear("reader")
    const held = g.roster.roster().entries.flatMap((entry) => (entry.role === "reader" ? g.holds(entry).tools.map((one) => one.call) : []))
    const called = await reader.call("mcp_proxy.call", { target: "notes.run_query", arguments: '{"dataset":"prod"}' })
    expect([held, called.kind === "refused" ? called.refusal.kind.kind : called.kind, remote.counts.calls]).toEqual([[], "denied", 0])
  })

  test("search, describe and call each reach the machine's proxy, and the call's arguments are read from their JSON text", async () => {
    const { g, remote } = await planted(true)
    const prober = g.wear("prober")
    const searched = await prober.call("mcp_proxy.search", { query: "notes query" })
    const described = await prober.call("mcp_proxy.describe", { name: "notes.run_query" })
    const called = await prober.call("mcp_proxy.call", { target: "notes.run_query", arguments: '{"dataset":"prod"}' })
    expect([searched, described, called, remote.counts.calls]).toEqual([
      done("found", { tools: [{ name: "notes.run_query", description: runQuery.description }], unavailable: [] }),
      done("tool", { name: "notes.run_query", description: runQuery.description, input: runQuery.inputSchema as unknown as Json }),
      done("mcpProxyResult", { content: [{ type: "text", text: "rows of prod" }], isError: false }),
      1,
    ])
  })

  test("arguments that are not JSON text are refused before the proxy is asked", async () => {
    const { g, remote } = await planted(true)
    const answer = await g.wear("prober").call("mcp_proxy.call", { target: "notes.run_query", arguments: "{dataset" })
    const why = answer.kind === "refused" ? answer.refusal.why : answer.kind
    expect([answer.kind === "refused" ? answer.refusal.kind.kind : answer.kind, why.startsWith("the arguments of notes.run_query are a JSON object written out as text, and these do not read:"), remote.counts.calls]).toEqual(["invalid", true, 0])
  })

  test("it is a base toolkit: a role that picks nothing holds search, describe and call, and one that picks any of them is refused", async () => {
    const { g, tool: toolkit } = await planted(false)
    expect(g.role("prober" as never)?.tools).toEqual(["mcp_proxy.search", "mcp_proxy.describe", "mcp_proxy.call"] as never)
    expect(() => garden({ toolkits: [toolkit], roles: [role("prober", ["mcp_proxy.call"], "all")] })).toThrow("prober picks mcp_proxy.call, and mcp_proxy is a base toolkit: every role that holds its program's own tools holds all of it without picking it")
  })

  test("a refusal from the proxy is handed back as it came", async () => {
    const { g } = await planted(false)
    const signedOut = refused("unreachable", 'The MCP server "notes" is signed out on mac: sign in under MCP servers in mac\'s settings.')
    const answer: Json = (await g.wear("prober").call("mcp_proxy.call", { target: "notes.run_query", arguments: "{}" })) as unknown as Json
    expect(answer).toEqual(signedOut as unknown as Json)
  })
})
