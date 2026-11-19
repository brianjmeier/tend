import { describe, expect, test } from "bun:test"

import { defineRole, done, refused, type Answer, type Hand, type Json, type McpProxyAsk } from "tend"
import { garden } from "tend/testing"

import mcpProxy from "./index"

const role = (id: string, tools: readonly string[]) =>
  defineRole({ id, tools, listens: [], skills: [], settings: [], secrets: [], template: "garden", helpers: [], worksIn: { kind: "folder" } })

type Seen = { readonly asked: McpProxyAsk; readonly by: Hand }

const planted = () => {
  const g = garden({ tools: [mcpProxy], roles: [role("prober", [])] })
  const seen: Seen[] = []
  g.proxy(async (asked, by) => {
    seen.push({ asked, by })
    if (asked.kind === "call") return done("mcpProxyResult", { content: [{ type: "text", text: "rows" }], isError: false })
    return done("found", { tools: [], unavailable: [] })
  })
  return { g, seen }
}

const whyOf = (answer: Answer): string => (answer.kind === "refused" ? answer.refusal.why : answer.kind)

describe("mcp-proxy", () => {
  test("search, describe and call each reach the machine's proxy as the caller, and the call's arguments are read from their JSON text", async () => {
    const { g, seen } = planted()
    const prober = g.wear("prober")
    await prober.call("mcp_proxy.search", { query: "notes query" })
    await prober.call("mcp_proxy.describe", { name: "notes.run_query" })
    const called = await prober.call("mcp_proxy.call", { target: "notes.run_query", arguments: '{"dataset":"prod"}' })
    expect(called).toEqual(done("mcpProxyResult", { content: [{ type: "text", text: "rows" }], isError: false }))
    expect(seen).toEqual([
      { asked: { kind: "search", query: "notes query" }, by: prober.caller.who },
      { asked: { kind: "describe", name: "notes.run_query" }, by: prober.caller.who },
      { asked: { kind: "call", name: "notes.run_query", arguments: { dataset: "prod" } }, by: prober.caller.who },
    ] as never)
  })

  test("arguments that are not JSON text are refused before the proxy is asked", async () => {
    const { g, seen } = planted()
    const answer = await g.wear("prober").call("mcp_proxy.call", { target: "notes.run_query", arguments: "{dataset" })
    expect([answer.kind === "refused" ? answer.refusal.kind.kind : answer.kind, whyOf(answer).startsWith("the arguments of notes.run_query are a JSON object written out as text, and these do not read:"), seen]).toEqual(["invalid", true, []])
  })

  test("it is a base tool: a role that picks nothing holds search, describe and call, and one that picks any of them is refused", () => {
    expect(planted().g.role("prober" as never)?.tools).toEqual(["mcp_proxy.search", "mcp_proxy.describe", "mcp_proxy.call"] as never)
    expect(() => garden({ tools: [mcpProxy], roles: [role("prober", ["mcp_proxy.call"])] })).toThrow("prober picks mcp_proxy.call, and mcp_proxy is a base tool: every role holds all of it without picking it")
  })

  test("a refusal from the proxy is handed back as it came", async () => {
    const g = garden({ tools: [mcpProxy], roles: [role("prober", [])] })
    const signedOut = refused("unreachable", 'The MCP server "notes" is signed out on mac: sign in under MCP servers in mac\'s settings.')
    g.proxy(async () => signedOut)
    const answer: Json = (await g.wear("prober").call("mcp_proxy.call", { target: "notes.run_query", arguments: "{}" })) as unknown as Json
    expect(answer).toEqual(signedOut as unknown as Json)
  })
})
