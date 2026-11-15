#!/usr/bin/env bun
import { lines } from "../../packages/programs/src/claude-code/lines"

type Flags = {
  readonly mcpConfig: string
  readonly resume: string | null
  readonly fork: boolean
}

type Fields = { readonly [key: string]: unknown }

type Server = {
  readonly name: string
  readonly call: (method: string, params: Fields) => Promise<Fields>
  readonly tools: readonly string[]
  readonly end: () => void
}

const SWITCHES = new Set(["-p", "--verbose", "--replay-user-messages", "--strict-mcp-config", "--fork-session"])
const VALUED = new Set(["--input-format", "--output-format", "--append-system-prompt", "--mcp-config", "--allowedTools", "--model", "--effort", "--resume"])
const REQUIRED = ["-p", "--verbose", "--replay-user-messages", "--strict-mcp-config", "--append-system-prompt", "--mcp-config", "--allowedTools"]
const SHELF = /^put (.+) on the shelf$/i

const refuse = (why: string): never => {
  process.stderr.write(`stand-in: ${why}\n`)
  process.exit(2)
}

const isFields = (value: unknown): value is Fields => typeof value === "object" && value !== null && !Array.isArray(value)

const fieldsOf = (value: unknown): Fields => (isFields(value) ? value : {})

const flagsOf = (args: readonly string[]): Flags => {
  const seen = new Map<string, string>()
  let at = 0
  while (at < args.length) {
    const flag = args[at] ?? ""
    const value = args[at + 1] ?? null
    if (SWITCHES.has(flag)) seen.set(flag, "")
    else if (VALUED.has(flag) && value !== null) seen.set(flag, value)
    else refuse(`Claude Code takes no ${JSON.stringify(flag)} here`)
    at += VALUED.has(flag) ? 2 : 1
  }
  for (const flag of REQUIRED) if (!seen.has(flag)) refuse(`${flag} is missing`)
  if (seen.get("--input-format") !== "stream-json" || seen.get("--output-format") !== "stream-json") refuse("input and output are stream-json")
  return { mcpConfig: seen.get("--mcp-config") ?? "", resume: seen.get("--resume") ?? null, fork: seen.has("--fork-session") }
}

const say = (frame: Fields): void => {
  process.stdout.write(`${JSON.stringify(frame)}\n`)
}

const expanded = (env: Fields): Record<string, string> =>
  Object.fromEntries(Object.entries(env).map(([name, value]) => [name, String(value).replace(/\$\{(\w+)\}/g, (_, from: string) => process.env[from] ?? "")]))

const connect = async (config: string): Promise<Server | null> => {
  const servers = Object.entries(fieldsOf(fieldsOf(JSON.parse(config)).mcpServers))
  const [name, declared] = servers[0] ?? refuse("--mcp-config names no server")
  const server = fieldsOf(declared)
  const args = Array.isArray(server.args) ? server.args.map(String) : []
  let child: ReturnType<typeof Bun.spawn<"pipe", "pipe", "ignore">>
  try {
    child = Bun.spawn([String(server.command), ...args], { stdin: "pipe", stdout: "pipe", stderr: "ignore", env: { ...process.env, ...expanded(fieldsOf(server.env)) } })
  } catch {
    return null
  }
  const waiting = new Map<number, (answer: Fields) => void>()
  let ids = 0
  void (async () => {
    for await (const line of lines(child.stdout)) {
      const answer = fieldsOf(JSON.parse(line))
      if (typeof answer.id === "number") waiting.get(answer.id)?.(answer)
    }
    for (const settle of waiting.values()) settle({ error: { message: "Tend's MCP server ended" } })
  })().catch(() => null)
  const call = (method: string, params: Fields): Promise<Fields> => {
    ids += 1
    const id = ids
    const answered = new Promise<Fields>((resolve) => { waiting.set(id, resolve) })
    child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`)
    return answered
  }
  const started = await call("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "stand-in", version: "0" } })
  if (started.error !== undefined) return null
  child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" })}\n`)
  const listed = await call("tools/list", {})
  const offered = fieldsOf(listed.result).tools
  const tools = (Array.isArray(offered) ? offered : []).map((tool) => String(fieldsOf(tool).name))
  return { name, call, tools, end: () => child.kill() }
}

const textOf = (frame: Fields): string => {
  const content = fieldsOf(frame.message).content
  if (typeof content === "string") return content
  return (Array.isArray(content) ? content : []).map((block) => String(fieldsOf(block).text ?? "")).join("")
}

const main = async (): Promise<void> => {
  const flags = flagsOf(process.argv.slice(2))
  const conversation = flags.resume !== null && !flags.fork ? flags.resume : crypto.randomUUID()
  const server = await connect(flags.mcpConfig)
  let items = 0
  const mint = (prefix: string): string => {
    items += 1
    return `${prefix}${items}`
  }
  const tagged = (frame: Fields): Fields => ({ ...frame, session_id: conversation, uuid: mint("stand-in-") })
  say({ type: "system", subtype: "init", session_id: conversation, mcp_servers: server === null ? [] : [{ name: server.name, status: "connected" }], tools: server === null ? [] : server.tools.map((tool) => `mcp__${server.name}__${tool}`) })

  const shelved = async (thing: string): Promise<string> => {
    if (server === null || !server.tools.includes("shelf_put")) return `I have no shelf_put tool, so ${thing} is not on the shelf.`
    const id = mint("toolu_stand_in_")
    say(tagged({ type: "assistant", message: { role: "assistant", content: [{ type: "tool_use", id, name: `mcp__${server.name}__shelf_put`, input: { item: thing } }] } }))
    const answer = await server.call("tools/call", { name: "shelf_put", arguments: { item: thing } })
    const result = fieldsOf(answer.result)
    const failed = answer.error !== undefined || result.isError === true
    const content = answer.error === undefined ? (result.content ?? []) : String(fieldsOf(answer.error).message)
    say(tagged({ type: "user", message: { role: "user", content: [{ type: "tool_result", tool_use_id: id, content, is_error: failed }] }, tool_result_meta: [{ id, permission_decision: { decision: "accept" } }] }))
    return failed ? `I could not put ${thing} on the shelf.` : `I put ${thing} on the shelf.`
  }

  const turn = async (frame: Fields): Promise<void> => {
    const text = textOf(frame)
    say(tagged({ type: "user", message: fieldsOf(frame.message), parent_tool_use_id: null, isReplay: true }))
    const thing = SHELF.exec(text.trim())?.[1] ?? null
    const reply = thing === null ? `I heard: ${text}` : await shelved(thing)
    say(tagged({ type: "assistant", message: { role: "assistant", content: [{ type: "text", text: reply }] } }))
    say({ type: "result", subtype: "success", is_error: false, stop_reason: "end_turn", session_id: conversation, result: reply, usage: { input_tokens: 0, output_tokens: 0 } })
  }

  for await (const line of lines(Bun.stdin.stream())) {
    const frame = line.trim() === "" ? {} : fieldsOf(JSON.parse(line))
    if (frame.type === "user") await turn(frame)
    if (frame.type === "control_request") say({ type: "control_response", response: { subtype: "success", request_id: frame.request_id, response: {} } })
  }
  server?.end()
}

await main()
