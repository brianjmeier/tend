#!/usr/bin/env bun
import { existsSync, mkdirSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"

import { lines } from "../lines"

type Fields = { readonly [key: string]: unknown }

const APP_SERVER = "app-server"
const GATED = { approval_policy: "untrusted", sandbox_mode: "read-only" }
const SERVER = /^mcp_servers\.(tend_[0-9a-f]{16})\.(command|args|env_vars)$/
const LINGER_MS = 400
const PAUSE_MS = 30
const MCP_ENV = ["HOME", "LOGNAME", "PATH", "SHELL", "USER", "LANG", "LC_ALL", "TERM", "TMPDIR", "TZ"]
const KEPT = `${tmpdir()}/tend-codex-stand-in`
const MODELS = [
  { id: "stand-in-large", model: "stand-in-large", displayName: "Stand-in Large", hidden: false, supportedReasoningEfforts: [{ reasoningEffort: "low" }, { reasoningEffort: "medium" }, { reasoningEffort: "high" }], defaultReasoningEffort: "medium" },
  { id: "stand-in-small", model: "stand-in-small", displayName: "Stand-in Small", hidden: false, supportedReasoningEfforts: [], defaultReasoningEffort: null },
  { id: "stand-in-hidden", model: "stand-in-hidden", displayName: "Stand-in Hidden", hidden: true, supportedReasoningEfforts: [], defaultReasoningEffort: null },
  { id: "stand-in-deep", model: "stand-in-deep", displayName: "Stand-in Deep", hidden: false, supportedReasoningEfforts: [{ reasoningEffort: "high" }, { reasoningEffort: "xhigh" }], defaultReasoningEffort: "xhigh" },
]
const COMMAND = /\brun (?:the shell command )?`([^`]+)`/i
const SHELF = /\bput (.+) on the shelf\b/i
const ASKS = /\bask the person\b/i

const refuse = (why: string): never => {
  process.stderr.write(`stand-in codex: ${why}\n`)
  process.exit(2)
}

const isFields = (value: unknown): value is Fields => typeof value === "object" && value !== null && !Array.isArray(value)

const fieldsOf = (value: unknown): Fields => (isFields(value) ? value : {})

const say = (frame: Fields): void => {
  process.stdout.write(`${JSON.stringify(frame)}\n`)
}

const paused = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, PAUSE_MS))

type Reach = { readonly server: string; readonly command: string; readonly args: readonly string[]; readonly envVars: readonly string[] }

const configOf = (args: readonly string[]): Reach | null => {
  if (args[0] !== APP_SERVER) refuse(`the first argument is ${APP_SERVER}`)
  if (args.length === 1) return null
  const set = new Map<string, unknown>()
  for (let at = 1; at < args.length; at += 2) {
    const value = args[at + 1]
    if (args[at] !== "-c" || value === undefined) refuse(`Codex takes -c key=value here, not ${JSON.stringify(args[at])}`)
    const equals = value!.indexOf("=")
    if (equals < 0) refuse(`${value} sets no value`)
    set.set(value!.slice(0, equals), JSON.parse(value!.slice(equals + 1)))
  }
  for (const [key, wanted] of Object.entries(GATED)) if (set.get(key) !== wanted) refuse(`${key} is ${JSON.stringify(wanted)}`)
  const servers = new Set([...set.keys()].flatMap((key) => SERVER.exec(key)?.[1] ?? []))
  const strays = [...set.keys()].filter((key) => !Object.hasOwn(GATED, key) && SERVER.exec(key) === null)
  if (strays.length > 0) refuse(`Codex is not set ${strays.join(", ")} here`)
  if (servers.size !== 1) refuse(`one MCP server is named, not ${servers.size}`)
  const [server] = [...servers]
  const command = set.get(`mcp_servers.${server}.command`)
  const reachArgs = set.get(`mcp_servers.${server}.args`)
  const envVars = set.get(`mcp_servers.${server}.env_vars`)
  if (typeof command !== "string" || !Array.isArray(reachArgs) || !Array.isArray(envVars)) refuse("the MCP server needs its command, args and env_vars")
  return { server: server!, command: command as string, args: (reachArgs as unknown[]).map(String), envVars: (envVars as unknown[]).map(String) }
}

type Server = { readonly name: string; readonly call: (method: string, params: Fields) => Promise<Fields>; readonly tools: readonly string[] }

const connect = async (reach: Reach): Promise<Server | null> => {
  const named = reach.envVars.map((name) => [name, process.env[name] ?? refuse(`${name} is named for the MCP server but not in Codex's environment`)])
  const env = Object.fromEntries([...MCP_ENV.flatMap((name) => (process.env[name] === undefined ? [] : [[name, process.env[name]!]])), ...named])
  let child: ReturnType<typeof Bun.spawn<"pipe", "pipe", "ignore">>
  try {
    child = Bun.spawn([reach.command, ...reach.args], { stdin: "pipe", stdout: "pipe", stderr: "ignore", env })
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
  const started = await call("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "stand-in-codex", version: "0" } })
  if (started.error !== undefined) return null
  child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" })}\n`)
  const offered = fieldsOf((await call("tools/list", {})).result).tools
  return { name: reach.server, call, tools: (Array.isArray(offered) ? offered : []).map((tool) => String(fieldsOf(tool).name)) }
}

const keptPath = (thread: string): string => `${KEPT}/${thread}`

const main = async (): Promise<void> => {
  const reach = configOf(process.argv.slice(2))
  const asked = new Map<number, (answer: Fields) => void>()
  let asks = 0
  let initialized = false
  let thread: string | null = null
  let server: Server | null = null
  let turns = 0
  let items = 0
  type Turn = { readonly id: string; interrupted: boolean; readonly steered: string[]; wake: () => void }
  let running: Turn | null = null

  const mint = (prefix: string): string => {
    items += 1
    return `${prefix}${items}`
  }
  const ask = (method: string, params: Fields): Promise<Fields> => {
    asks += 1
    const id = 1_000 + asks
    const answered = new Promise<Fields>((resolve) => { asked.set(id, resolve) })
    say({ id, method, params })
    return answered
  }
  const note = (method: string, params: Fields): void => say({ method, params: { threadId: thread, ...params } })

  const spoken = async (turn: string, type: "agentMessage" | "reasoning", words: string): Promise<void> => {
    const id = mint(type === "agentMessage" ? "msg_" : "rs_")
    const item = type === "agentMessage" ? { type, id, text: "" } : { type, id, summary: [], content: [] }
    note("item/started", { turnId: turn, item })
    const method = type === "agentMessage" ? "item/agentMessage/delta" : "item/reasoning/summaryTextDelta"
    if (type === "reasoning") note("item/reasoning/summaryPartAdded", { turnId: turn, itemId: id, summaryIndex: 0 })
    for (const word of words.split(/(?<= )/)) {
      note(method, { turnId: turn, itemId: id, delta: word, summaryIndex: 0 })
      await paused()
    }
    note("item/completed", { turnId: turn, item: type === "agentMessage" ? { ...item, text: words } : { ...item, summary: [words] } })
  }

  const ran = async (turn: string, line: string): Promise<string> => {
    const id = mint("item_")
    const item = { type: "commandExecution", id, command: line, cwd: process.cwd(), status: "inProgress", exitCode: null, aggregatedOutput: null }
    note("item/started", { turnId: turn, item })
    const answer = await ask("item/commandExecution/requestApproval", { threadId: thread, turnId: turn, itemId: id, command: line, cwd: process.cwd(), reason: "The stand-in asks before every command.", availableDecisions: ["accept", "acceptForSession", "decline", "cancel"] })
    if (fieldsOf(answer.result).decision !== "accept") {
      note("item/completed", { turnId: turn, item: { ...item, status: "declined" } })
      return `I could not run \`${line}\`: Tend's gate declined it.`
    }
    const child = Bun.spawn(["/bin/sh", "-c", line], { stdin: "ignore", stdout: "pipe", stderr: "pipe" })
    let output = ""
    const decoder = new TextDecoder()
    for await (const chunk of child.stdout) {
      const text = decoder.decode(chunk, { stream: true })
      output += text
      if (text !== "") note("item/commandExecution/outputDelta", { turnId: turn, itemId: id, delta: text })
      await paused()
    }
    const [err, code] = await Promise.all([new Response(child.stderr).text(), child.exited])
    note("item/completed", { turnId: turn, item: { ...item, status: "completed", exitCode: code, aggregatedOutput: `${output}${err}` } })
    return code === 0 ? `I ran \`${line}\`.` : `I ran \`${line}\`, and it failed.`
  }

  const shelved = async (turn: string, thing: string): Promise<string> => {
    if (server === null || !server.tools.includes("shelf_put")) return `I have no shelf_put tool, so ${thing} is not on the shelf.`
    const id = mint("call_")
    const item = { type: "mcpToolCall", id, server: server.name, tool: "shelf_put", arguments: { item: thing }, status: "inProgress", result: null, error: null }
    note("item/started", { turnId: turn, item })
    const answer = await server.call("tools/call", { name: "shelf_put", arguments: { item: thing } })
    const failed = answer.error !== undefined || fieldsOf(answer.result).isError === true
    note("item/completed", { turnId: turn, item: { ...item, status: failed ? "failed" : "completed", result: answer.result ?? null, error: failed ? { message: "the shelf refused it" } : null } })
    return failed ? `I could not put ${thing} on the shelf.` : `I put ${thing} on the shelf.`
  }

  const questioned = async (turn: string): Promise<string> => {
    const question = { id: "go_on", header: "Asked", question: "Go on?", isOther: true, isSecret: false, options: [{ label: "Yes", description: "Go on" }, { label: "No", description: "Stop" }] }
    const answer = await ask("item/tool/requestUserInput", { threadId: thread, turnId: turn, itemId: mint("item_"), questions: [question] })
    const said = fieldsOf(fieldsOf(fieldsOf(fieldsOf(answer.result).answers).go_on)).answers
    const words = Array.isArray(said) ? said.map(String) : []
    return words.length === 0 ? "The person gave no answer." : `The person answered: ${words.join(", ")}`
  }

  const step = async (turn: string, words: string): Promise<void> => {
    if (ASKS.test(words)) {
      await spoken(turn, "agentMessage", await questioned(turn))
      return
    }
    const line = COMMAND.exec(words)?.[1] ?? null
    const thing = SHELF.exec(words)?.[1] ?? null
    await spoken(turn, "reasoning", `Reading what was asked: ${words.trim().split("\n")[0]!.slice(0, 60)}`)
    let reply = "done"
    if (line !== null) reply = await ran(turn, line)
    if (thing !== null) reply = await shelved(turn, thing)
    await spoken(turn, "agentMessage", reply)
    note("thread/tokenUsage/updated", { turnId: turn, tokenUsage: { last: { totalTokens: 3, inputTokens: 2, cachedInputTokens: 0, outputTokens: 1, reasoningOutputTokens: 0 }, modelContextWindow: 1000 } })
  }

  const lingered = (now: Turn): Promise<void> =>
    new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, LINGER_MS)
      now.wake = () => {
        clearTimeout(timer)
        resolve()
      }
    })

  const turn = async (words: string): Promise<void> => {
    const now = running!
    note("turn/started", { turn: { id: now.id, status: "inProgress", items: [], error: null } })
    now.steered.push(words)
    while (now.steered.length > 0 && !now.interrupted) {
      await step(now.id, now.steered.shift()!)
      if (now.steered.length === 0 && !now.interrupted) await lingered(now)
    }
    running = null
    note("turn/completed", { turn: { id: now.id, status: now.interrupted ? "interrupted" : "completed", items: [], error: null } })
  }

  const answer = (id: unknown, result: Fields): void => say({ id, result })
  const fault = (id: unknown, message: string): void => say({ id, error: { code: -32600, message } })
  const words = (params: Fields): string => (Array.isArray(params.input) ? params.input.map((part) => String(fieldsOf(part).text ?? "")).join("\n") : "")

  const opened = async (id: unknown, method: string, params: Fields): Promise<void> => {
    if (reach === null) return fault(id, "a run with no MCP server lists models and opens no thread")
    if (typeof params.developerInstructions !== "string" || !params.developerInstructions.startsWith("Keep answers short.\n\n")) return fault(id, "the configured developer instructions were dropped")
    if (method === "thread/resume") {
      const named = String(params.threadId ?? "")
      if (!/^thr_[0-9a-f-]{36}$/.test(named) || !existsSync(keptPath(named))) return fault(id, `no rollout found for thread id ${named}`)
      thread = named
    } else {
      thread = `thr_${crypto.randomUUID()}`
    }
    server = await connect(reach)
    answer(id, { thread: { id: thread, preview: "", modelProvider: "stand-in", createdAt: 0 }, model: params.model ?? "stand-in-large" })
    note("thread/started", { thread: { id: thread } })
  }

  const handle = async (frame: Fields): Promise<void> => {
    const { id, method } = frame
    const params = fieldsOf(frame.params)
    if (typeof method !== "string") {
      if (typeof id === "number") asked.get(id)?.(frame)
      return
    }
    if (method === "initialize") {
      initialized = true
      return answer(id, { userAgent: "codex_cli_rs/0.200.0 (stand-in) tend", codexHome: process.env.CODEX_HOME ?? null })
    }
    if (!initialized) return fault(id, "not initialized")
    if (method === "initialized") return
    if (method === "skills/extraRoots/set") {
      const roots = Array.isArray(params.extraRoots) ? params.extraRoots.map(String) : []
      return roots.every((root) => root.startsWith("/") && existsSync(root)) ? answer(id, {}) : fault(id, `a skills root is not a folder: ${roots.join(", ")}`)
    }
    if (method === "config/read") {
      if (params.cwd !== ".") return fault(id, `config/read is asked for ".", not ${JSON.stringify(params.cwd)}`)
      return answer(id, { config: { model: "stand-in-large", model_reasoning_effort: "high", developer_instructions: "Keep answers short." } })
    }
    if (method === "model/list") {
      const page = params.cursor === "p2" ? { data: MODELS.slice(2), nextCursor: null } : { data: MODELS.slice(0, 2), nextCursor: "p2" }
      return answer(id, page)
    }
    if (method === "thread/start" || method === "thread/resume") return opened(id, method, params)
    if (thread === null || params.threadId !== thread) return fault(id, "no such thread")
    if (method === "turn/start") {
      if (running !== null) return fault(id, "a turn is already running")
      if (params.model !== undefined && !MODELS.some((model) => model.id === params.model)) return fault(id, `unknown model ${String(params.model)}`)
      turns += 1
      running = { id: `turn_${turns}`, interrupted: false, steered: [], wake: () => {} }
      mkdirSync(KEPT, { recursive: true })
      writeFileSync(keptPath(thread), "")
      answer(id, { turn: { id: running.id, status: "inProgress", items: [], error: null } })
      void turn(words(params))
      return
    }
    if (method === "thread/compact/start") {
      if (running !== null) return fault(id, "a turn is already running")
      turns += 1
      const now = `turn_${turns}`
      const item = mint("cc_")
      answer(id, {})
      note("turn/started", { turn: { id: now, status: "inProgress", items: [], error: null } })
      note("item/started", { turnId: now, item: { type: "contextCompaction", id: item } })
      await paused()
      note("item/completed", { turnId: now, item: { type: "contextCompaction", id: item } })
      note("turn/completed", { turn: { id: now, status: "completed", items: [], error: null } })
      return
    }
    if (method === "turn/steer") {
      if (running === null || params.expectedTurnId !== running.id) return fault(id, "no active turn to steer")
      running.steered.push(words(params))
      running.wake()
      return answer(id, { turnId: running.id })
    }
    if (method === "turn/interrupt") {
      if (running !== null && params.turnId === running.id) {
        running.interrupted = true
        running.wake()
        answer(id, {})
        for (const [open, settle] of [...asked.entries()]) {
          asked.delete(open)
          note("serverRequest/resolved", { requestId: open })
          settle({ result: { answers: {} } })
        }
        return
      }
      return fault(id, "no active turn to interrupt")
    }
    return fault(id, `the stand-in does not know ${method}`)
  }

  for await (const line of lines(Bun.stdin.stream())) {
    if (line.trim() !== "") void handle(fieldsOf(JSON.parse(line)))
  }
}

await main()
