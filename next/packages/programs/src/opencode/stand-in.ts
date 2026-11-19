#!/usr/bin/env bun
import { existsSync, mkdirSync, realpathSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"

import { lines } from "../lines"

type Fields = { readonly [key: string]: unknown }

const COMMANDS = [
  { name: "init", description: "guided AGENTS.md setup" },
  { name: "review", description: "review changes [commit|branch|pr], defaults to uncommitted" },
]
const GATED = { edit: "ask", bash: "ask", webfetch: "ask", external_directory: "ask" }
const LINGER_MS = 400
const PAUSE_MS = 30
const MCP_ENV = ["HOME", "LOGNAME", "PATH", "SHELL", "USER", "LANG", "LC_ALL", "TERM", "TMPDIR", "TZ"]
const KEPT = `${tmpdir()}/tend-opencode-stand-in`
const MODELS = ["stand-in/large", "stand-in/small", "other/echo"]
const COMMAND = /\brun (?:the shell command )?`([^`]+)`/i
const SHELF = /\bput (.+) on the shelf\b/i
const ASKS = /\bask the person\b/i
const OPTIONS = [{ optionId: "once", kind: "allow_once", name: "Allow once" }, { optionId: "always", kind: "allow_always", name: "Always allow" }, { optionId: "reject", kind: "reject_once", name: "Reject" }]
const REJECTED = "The user rejected permission to use this specific tool call."
const ABORTED = "Tool execution aborted"

const refuse = (why: string): never => {
  process.stderr.write(`stand-in opencode: ${why}\n`)
  process.exit(2)
}

const isFields = (value: unknown): value is Fields => typeof value === "object" && value !== null && !Array.isArray(value)

const fieldsOf = (value: unknown): Fields => (isFields(value) ? value : {})

const say = (frame: Fields): void => {
  process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", ...frame })}\n`)
}

const paused = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, PAUSE_MS))

const configOf = (): Fields => {
  const raw = process.env.OPENCODE_CONFIG_CONTENT ?? refuse("OPENCODE_CONFIG_CONTENT is not set")
  const config = fieldsOf(JSON.parse(raw))
  for (const [key, wanted] of Object.entries(GATED)) if (fieldsOf(config.permission)[key] !== wanted) refuse(`permission.${key} is ${JSON.stringify(wanted)}`)
  const instructions = Array.isArray(config.instructions) ? config.instructions.map(String) : refuse("instructions is a list")
  if (!instructions.some((path) => path.endsWith("/tend-opencode.md") && existsSync(path))) refuse("Tend's guidance is not among the instructions")
  const paths = Array.isArray(fieldsOf(config.skills).paths) ? (fieldsOf(config.skills).paths as unknown[]).map(String) : []
  for (const path of paths) if (!existsSync(path)) refuse(`the skills path ${path} is not a folder`)
  for (const kept of ["agent", "mode"]) {
    for (const entry of Object.values(fieldsOf(config[kept]))) if (Object.hasOwn(fieldsOf(entry), "permission")) refuse(`an ${kept} keeps its own permissions`)
  }
  return config
}

type Server = { readonly name: string; readonly call: (method: string, params: Fields) => Promise<Fields>; readonly tools: readonly string[] }

const connect = async (reach: Fields): Promise<Server | null> => {
  const named = (Array.isArray(reach.env) ? reach.env : []).map((one) => [String(fieldsOf(one).name), String(fieldsOf(one).value)])
  const env = Object.fromEntries([...MCP_ENV.flatMap((name) => (process.env[name] === undefined ? [] : [[name, process.env[name]!]])), ...named])
  const args = Array.isArray(reach.args) ? reach.args.map(String) : []
  let child: ReturnType<typeof Bun.spawn<"pipe", "pipe", "ignore">>
  try {
    child = Bun.spawn([String(reach.command), ...args], { stdin: "pipe", stdout: "pipe", stderr: "ignore", env })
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
  const started = await call("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "stand-in-opencode", version: "0" } })
  if (started.error !== undefined) return null
  child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" })}\n`)
  const offered = fieldsOf((await call("tools/list", {})).result).tools
  return { name: String(reach.name), call, tools: (Array.isArray(offered) ? offered : []).map((tool) => String(fieldsOf(tool).name)) }
}

const keptPath = (named: string): string => `${KEPT}/${named}`

const main = async (): Promise<void> => {
  const argv = process.argv.slice(2)
  if (argv.join(" ") === "--pure models") {
    process.stdout.write(`${MODELS.join("\n")}\n`)
    return
  }
  if (argv.join(" ") !== "acp") refuse(`OpenCode is run as \`acp\` or \`--pure models\` here, not ${JSON.stringify(argv)}`)
  configOf()
  const asked = new Map<number, (answer: Fields) => void>()
  let asks = -1
  let initialized = false
  let conversation: string | null = null
  let server: Server | null = null
  let items = 0
  type Turn = { readonly id: unknown; cancelled: boolean; wake: () => void }
  let running: Turn | null = null

  const mint = (prefix: string): string => {
    items += 1
    return `${prefix}${items}`
  }
  const ask = (method: string, params: Fields): Promise<Fields> => {
    asks += 1
    const id = asks
    const answered = new Promise<Fields>((resolve) => { asked.set(id, resolve) })
    say({ id, method, params })
    return answered
  }
  const update = (change: Fields): void => say({ method: "session/update", params: { sessionId: conversation, update: change } })

  const spoken = async (sessionUpdate: "agent_message_chunk" | "agent_thought_chunk", words: string): Promise<void> => {
    const messageId = mint("msg_")
    for (const word of words.split(/(?<= )/)) {
      update({ sessionUpdate, messageId, content: { type: "text", text: word } })
      await paused()
    }
  }

  const ran = async (now: Turn, line: string): Promise<string> => {
    const toolCallId = mint("call_")
    const rawInput = { command: line, description: "Run what was asked", cwd: process.cwd() }
    update({ sessionUpdate: "tool_call", toolCallId, title: "bash", kind: "execute", status: "pending", locations: [{ path: process.cwd() }], rawInput: { cwd: process.cwd() } })
    update({ sessionUpdate: "tool_call_update", toolCallId, status: "in_progress", kind: "execute", title: line, rawInput })
    const answer = fieldsOf(fieldsOf(await ask("session/request_permission", { sessionId: conversation, toolCall: { toolCallId, title: line, kind: "execute", status: "pending", locations: [], rawInput: { command: line } }, options: OPTIONS })).result).outcome
    if (fieldsOf(answer).outcome === "cancelled" || now.cancelled) {
      update({ sessionUpdate: "tool_call_update", toolCallId, status: "failed", kind: "execute", title: line, content: [{ type: "content", content: { type: "text", text: ABORTED } }], rawOutput: { error: ABORTED, metadata: { interrupted: true } } })
      return `I stopped before \`${line}\`.`
    }
    if (fieldsOf(answer).optionId !== "once") {
      update({ sessionUpdate: "tool_call_update", toolCallId, status: "failed", kind: "execute", title: line, rawInput, content: [{ type: "content", content: { type: "text", text: REJECTED } }], rawOutput: { error: REJECTED } })
      return `I could not run \`${line}\`: Tend's gate declined it.`
    }
    const child = Bun.spawn(["/bin/sh", "-c", line], { stdin: "ignore", stdout: "pipe", stderr: "pipe" })
    let output = ""
    const decoder = new TextDecoder()
    for await (const chunk of child.stdout) {
      const text = decoder.decode(chunk, { stream: true })
      output += text
      if (text !== "") update({ sessionUpdate: "tool_call_update", toolCallId, status: "in_progress", kind: "execute", title: line, content: [{ type: "content", content: { type: "text", text: output } }] })
      await paused()
    }
    const [err, code] = await Promise.all([new Response(child.stderr).text(), child.exited])
    const whole = `${output}${err}`
    update({ sessionUpdate: "tool_call_update", toolCallId, status: "completed", title: line, content: [{ type: "content", content: { type: "text", text: whole } }], rawOutput: { output: whole, metadata: { output: whole, exit: code, truncated: false } } })
    return code === 0 ? `I ran \`${line}\`.` : `I ran \`${line}\`, and it failed.`
  }

  const shelved = async (thing: string): Promise<string> => {
    if (server === null || !server.tools.includes("shelf_put")) return `I have no shelf_put tool, so ${thing} is not on the shelf.`
    const toolCallId = mint("call_")
    const title = `${server.name}_shelf_put`
    update({ sessionUpdate: "tool_call", toolCallId, title, kind: "other", status: "pending", locations: [], rawInput: {} })
    update({ sessionUpdate: "tool_call_update", toolCallId, status: "in_progress", kind: "other", title, rawInput: { item: thing } })
    const answer = await server.call("tools/call", { name: "shelf_put", arguments: { item: thing } })
    const failed = answer.error !== undefined || fieldsOf(answer.result).isError === true
    const text = JSON.stringify(answer.result ?? answer.error ?? null)
    update({ sessionUpdate: "tool_call_update", toolCallId, status: failed ? "failed" : "completed", title, content: [{ type: "content", content: { type: "text", text } }], rawOutput: failed ? { error: text } : { output: text } })
    return failed ? `I could not put ${thing} on the shelf.` : `I put ${thing} on the shelf.`
  }

  const lingered = (now: Turn): Promise<void> =>
    new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, LINGER_MS)
      now.wake = () => {
        clearTimeout(timer)
        resolve()
      }
    })

  const compacted = async (now: Turn): Promise<void> => {
    await spoken("agent_message_chunk", "Summary: the person asked the stand-in to do things.")
    running = null
    say({ id: now.id, result: { stopReason: "end_turn", usage: { inputTokens: 120, outputTokens: 12, totalTokens: 132 }, _meta: {} } })
  }

  const turn = async (now: Turn, words: string): Promise<void> => {
    if (words.trim() === "/compact") return compacted(now)
    const line = COMMAND.exec(words)?.[1] ?? null
    const thing = SHELF.exec(words)?.[1] ?? null
    await spoken("agent_thought_chunk", `Reading what was asked: ${words.trim().split("\n")[0]!.slice(0, 60)}`)
    let reply = "done"
    if (ASKS.test(words) && !now.cancelled) {
      const heard = await ask("_opencode/question", { sessionId: conversation, question: "Go on?" })
      reply = heard.error === undefined ? "The person answered." : `The person did not answer: ${String(fieldsOf(heard.error).message)}`
    }
    if (line !== null && !now.cancelled) reply = await ran(now, line)
    if (thing !== null && !now.cancelled) reply = await shelved(thing)
    if (!now.cancelled) await spoken("agent_message_chunk", reply)
    if (!now.cancelled) await lingered(now)
    update({ sessionUpdate: "usage_update", used: 120, size: 128000, cost: { amount: 0, currency: "USD" } })
    running = null
    say({ id: now.id, result: now.cancelled ? { stopReason: "cancelled", usage: { inputTokens: 0, outputTokens: 0, totalTokens: 0 }, _meta: {} } : { stopReason: "end_turn", usage: { inputTokens: 120, outputTokens: 12, totalTokens: 132 }, _meta: {} } })
  }

  const answer = (id: unknown, result: Fields): void => say({ id, result })
  const fault = (id: unknown, message: string): void => say({ id, error: { code: -32603, message } })
  const words = (params: Fields): string => (Array.isArray(params.prompt) ? params.prompt.map((part) => String(fieldsOf(part).text ?? "")).join("\n") : "")

  const opened = async (id: unknown, method: string, params: Fields): Promise<void> => {
    if (typeof params.cwd !== "string" || !existsSync(params.cwd) || realpathSync(params.cwd) !== realpathSync(process.cwd())) return fault(id, `the conversation's folder is ${process.cwd()}, not ${JSON.stringify(params.cwd)}`)
    const servers = Array.isArray(params.mcpServers) ? params.mcpServers.map(fieldsOf) : []
    if (servers.length !== 1 || !/^tend_[0-9a-f]{16}$/.test(String(servers[0]!.name))) return fault(id, "one MCP server named tend_<hex> rides the conversation")
    if (method === "session/load") {
      const named = String(params.sessionId ?? "")
      if (!/^ses_[0-9a-f]{32}$/.test(named) || !existsSync(keptPath(named))) return fault(id, "Internal error: OpenCode service failure")
      conversation = named
    } else {
      conversation = `ses_${crypto.randomUUID().replaceAll("-", "")}`
    }
    server = await connect(servers[0]!)
    answer(id, method === "session/new" ? { sessionId: conversation, configOptions: [] } : { configOptions: [] })
    update({ sessionUpdate: "available_commands_update", availableCommands: COMMANDS })
  }

  const handle = async (frame: Fields): Promise<void> => {
    const { id, method } = frame
    const params = fieldsOf(frame.params)
    if (frame.jsonrpc !== "2.0") return fault(id, "a frame says jsonrpc 2.0")
    if (typeof method !== "string") {
      if (typeof id === "number") asked.get(id)?.(frame)
      return
    }
    if (method === "initialize") {
      initialized = true
      return answer(id, { protocolVersion: 1, agentCapabilities: { loadSession: true }, authMethods: [], agentInfo: { name: "OpenCode", version: "1.18.31" } })
    }
    if (!initialized) return fault(id, "not initialized")
    if (method === "session/new" || method === "session/load") return opened(id, method, params)
    if (conversation === null || params.sessionId !== conversation) return fault(id, "no such conversation")
    if (method === "session/prompt") {
      if (running !== null) return fault(id, "a turn is already running")
      running = { id, cancelled: false, wake: () => {} }
      mkdirSync(KEPT, { recursive: true })
      writeFileSync(keptPath(conversation), "")
      void turn(running, words(params))
      return
    }
    if (method === "session/cancel") {
      if (running !== null) {
        running.cancelled = true
        running.wake()
      }
      return
    }
    return fault(id, `the stand-in does not know ${method}`)
  }

  for await (const line of lines(Bun.stdin.stream())) {
    if (line.trim() !== "") void handle(fieldsOf(JSON.parse(line)))
  }
}

await main()
