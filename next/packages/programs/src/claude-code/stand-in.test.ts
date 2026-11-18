import { afterEach, describe, expect, test } from "bun:test"
import { mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { resolve } from "node:path"

import { lines } from "../lines"
import { tendGuidance, type LaunchPlan } from "../index"
import { CLAUDE_CODE } from "./index"
import { launchArgs } from "./launch"

const STAND_IN = resolve(import.meta.dir, "../../../../tests/tracer/stand-in.ts")
const SERVER = "tend_0011223344556677"
const TOKEN = "fedcba9876543210fedcba9876543210"

const FAKE_MCP = `
const decoder = new TextDecoder()
let held = ""
for await (const chunk of Bun.stdin.stream()) {
  held += decoder.decode(chunk)
  let end = held.indexOf("\\n")
  while (end >= 0) {
    const message = JSON.parse(held.slice(0, end))
    held = held.slice(end + 1)
    end = held.indexOf("\\n")
    const answer = (result) => process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: message.id, result }) + "\\n")
    if (message.method === "initialize") answer({ protocolVersion: "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: "fake", version: "0" } })
    if (message.method === "tools/list") answer({ tools: [{ name: "shelf_put", inputSchema: { type: "object" } }] })
    if (message.method === "tools/call") answer({ content: [{ type: "text", text: "shelved " + message.params.arguments.item + " as " + process.env.TEND_TENDY_TOKEN }], isError: false })
  }
}
`

const folders: string[] = []

afterEach(async () => {
  for (const folder of folders.splice(0)) await rm(folder, { recursive: true, force: true })
})

const planIn = (folder: string, server: string): LaunchPlan => ({
  cwd: folder,
  folder: `${folder}-run`,
  guidance: tendGuidance(),
  skills: [],
  route: { program: CLAUDE_CODE, credential: { kind: "own" }, model: null, effort: null },
  mcp: { command: process.execPath, args: [server], env: { TEND_TENDY_TOKEN: TOKEN } },
  hook: null,
  resume: null,
})

type Line = { readonly [key: string]: unknown }

const turnOf = async (said: string): Promise<readonly Line[]> => {
  const folder = await mkdtemp(`${tmpdir()}/tend-stand-in-`)
  folders.push(folder)
  const server = `${folder}/fake-mcp.ts`
  await writeFile(server, FAKE_MCP)
  const child = Bun.spawn([process.execPath, STAND_IN, ...launchArgs(planIn(folder, server), SERVER)], {
    cwd: folder,
    stdin: "pipe",
    stdout: "pipe",
    stderr: "inherit",
    env: { PATH: process.env.PATH ?? "", TEND_TENDY_TOKEN: TOKEN },
  })
  child.stdin.write(`${JSON.stringify({ type: "user", message: { role: "user", content: [{ type: "text", text: said }] } })}\n`)
  child.stdin.write(`${JSON.stringify({ type: "control_request", request_id: "tend-stop-1", request: { subtype: "interrupt" } })}\n`)
  child.stdin.end()
  const out: Line[] = []
  for await (const line of lines(child.stdout)) out.push(JSON.parse(line) as Line)
  expect(await child.exited).toBe(0)
  return out
}

const shapeOf = (line: Line): string => {
  const content = (line.message as { readonly content?: readonly { readonly type: string }[] } | undefined)?.content ?? []
  return [line.type, line.subtype ?? content.map((block) => block.type).join("+")].join(":")
}

describe("the stand-in speaks Claude Code's lines", () => {
  test("one 'put jam on the shelf' turn, in order, calling shelf_put through its MCP server", async () => {
    const out = await turnOf("put jam on the shelf")
    expect(out.map(shapeOf)).toEqual([
      "system:init",
      "user:text",
      "assistant:tool_use",
      "user:tool_result",
      "assistant:text",
      "result:success",
      "control_response:",
    ])
    const conversation = out[0]?.session_id
    expect(typeof conversation).toBe("string")
    expect(out.slice(0, 6).every((line) => line.session_id === conversation)).toBe(true)
    expect(out[1]).toMatchObject({ isReplay: true, message: { content: [{ type: "text", text: "put jam on the shelf" }] } })
    expect(out[2]).toMatchObject({ message: { content: [{ type: "tool_use", name: `mcp__${SERVER}__shelf_put`, input: { item: "jam" } }] } })
    expect(out[3]).toMatchObject({ message: { content: [{ type: "tool_result", is_error: false, content: [{ type: "text", text: `shelved jam as ${TOKEN}` }] }] } })
    expect(out[4]).toMatchObject({ message: { content: [{ type: "text", text: "I put jam on the shelf." }] } })
    expect(out[6]).toEqual({ type: "control_response", response: { subtype: "success", request_id: "tend-stop-1", response: {} } })
  })

  test("other words are replayed and answered with one line of text, and no tool", async () => {
    const out = await turnOf("hello")
    expect(out.map(shapeOf).slice(0, 4)).toEqual(["system:init", "user:text", "assistant:text", "result:success"])
  })

  test("'wait until stopped' stays in its turn until an interrupt, which ends the turn as Claude Code does", async () => {
    const out = await turnOf("wait until stopped")
    expect(out.map(shapeOf)).toEqual(["system:init", "user:text", "control_response:", "result:error_during_execution"])
    expect(out[3]).toMatchObject({ is_error: true, session_id: out[0]?.session_id })
  })
})
