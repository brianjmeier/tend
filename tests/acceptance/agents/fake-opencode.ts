/**
 * A deterministic OpenCode: speaks `opencode acp` — the Agent Client
 * Protocol, JSON-RPC one object per line on stdin/stdout — exactly far
 * enough for Tend's conversation machinery to be proven against the third
 * program without a model or a network, and keeps its sessions the way the
 * real one keeps them: in its own store, not in a file Tend reads, so a
 * revive is a `session/load` whose replay is the transcript. Every shape
 * here is one the installed binary (1.18.31) printed in
 * `packages/tend/src/opencode-transport.fixtures.ts`.
 *
 * Argv (mirrors opencode's): `acp` is required; `--home <dir>` names the
 * session store (else `$XDG_DATA_HOME/tend-fake-opencode`); `--old` plays
 * a build that refuses `initialize`. `OPENCODE_CONFIG_CONTENT` must be JSON
 * whose `instructions[0]` names a readable file (the guidance Tend ships),
 * and whose `model` and `default_agent`, when present, are the launch facts.
 *
 * Scripted prompts (each cue is read from the message's last line, so
 * history a message carries ahead of the person's words scripts nothing;
 * an answer that echoes echoes the whole message):
 *   - "ask me"    → a bash tool behind a `session/request_permission` (Allow
 *                   once, Always allow, Reject); the tool's output and the
 *                   settle say which verdict was heard; a rejection ends the
 *                   turn with the program's own sentence on the tool.
 *   - "write it"  → a write tool that asks the client to write the file
 *                   (`fs/write_text_file`), as the binary does; refused, it
 *                   writes the file itself and settles.
 *   - "sleep"     → the turn never settles (a cancel ends it with
 *                   `stopReason: "cancelled"`); a permission pending when
 *                   the turn is cancelled is answered by the client.
 *   - "/compact"  → the compaction: a summary spoken as an agent message,
 *                   the turn answered with no usage.
 *   - "quit"      → exits 3.
 *   - anything else → "You said: <message>" streamed as two chunks.
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"

type Json = Record<string, unknown>

const argv = process.argv.slice(2)
if (argv[0] !== "acp") {
  process.stderr.write("fake-opencode: only `acp` is played\n")
  process.exit(64)
}
const readFlag = (name: string): string | undefined => {
  const index = argv.indexOf(name)
  return index === -1 ? undefined : argv[index + 1]
}
const old = argv.includes("--old")
const layered = ((): Json => {
  try { return JSON.parse(process.env.OPENCODE_CONFIG_CONTENT ?? "") as Json } catch { return {} }
})()
const instructions = Array.isArray(layered.instructions) ? layered.instructions : []
if (typeof instructions[0] !== "string" || !existsSync(instructions[0])) {
  process.stderr.write("fake-opencode: OPENCODE_CONFIG_CONTENT.instructions[0] must name a readable file\n")
  process.exit(64)
}
const home = readFlag("--home") ?? join(process.env.XDG_DATA_HOME ?? join(process.env.HOME ?? "/tmp", ".local", "share"), "tend-fake-opencode")
mkdirSync(home, { recursive: true })
const cwd = process.cwd()

/* ————— the store: one JSON file per session, as the real one keeps a database ————— */

type Part = { type: "text"; text: string } | { type: "tool"; toolCallId: string; title: string; kind: string; status: string; rawInput: Json; content: string }
type Message = { messageId: string; role: "user" | "agent"; parts: Part[] }
type Session = { sessionId: string; cwd: string; title: string; updatedAt: string; model: string; mode: string; messages: Message[] }

const MODELS = [
  { value: "github-copilot/claude-fable-5", name: "GitHub Copilot/Claude Fable 5" },
  { value: "opencode/big-pickle", name: "OpenCode/Big Pickle" },
  { value: "tendfake/echo", name: "Tend Fake/Echo" },
  { value: "tendfake/echo2", name: "Tend Fake/Echo Two" },
]
const MODES = [
  { value: "build", name: "build", description: "The default agent. Executes tools based on configured permissions." },
  { value: "plan", name: "plan", description: "Plan mode. Disallows all edit tools." },
]
const COMMANDS = [
  { name: "init", description: "Create or update AGENTS.md" },
  { name: "review", description: "Review a pull request" },
]

let counter = 0
const mint = (prefix: string): string => `${prefix}_fake${String(++counter).padStart(6, "0")}${Math.random().toString(36).slice(2, 8)}`
const fileOf = (id: string): string => join(home, `${id}.json`)
const save = (session: Session): void => {
  session.updatedAt = new Date().toISOString()
  writeFileSync(fileOf(session.sessionId), JSON.stringify(session))
}
const loadSession = (id: string): Session | undefined => {
  if (!/^[A-Za-z0-9_-]+$/.test(id) || !existsSync(fileOf(id))) return undefined
  return JSON.parse(readFileSync(fileOf(id), "utf8")) as Session
}

/* ————— output ————— */

const emit = (payload: Json): void => {
  process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", ...payload })}\n`)
}
const respond = (id: unknown, result: Json): void => emit({ id, result })
const fail = (id: unknown, code: number, message: string, data?: Json): void => emit({ id, error: { code, message, ...(data === undefined ? {} : { data }) } })
const update = (sessionId: string, body: Json): void => emit({ method: "session/update", params: { sessionId, update: body } })

const configOptions = (session: Session): Json[] => [
  { id: "model", name: "Model", category: "model", type: "select", currentValue: session.model, options: MODELS },
  { id: "mode", name: "Session Mode", category: "mode", type: "select", currentValue: session.mode, options: MODES },
]
const commandsUpdate = (sessionId: string): void => update(sessionId, { sessionUpdate: "available_commands_update", availableCommands: COMMANDS })

let used = 0
const usage = (sessionId: string): void => update(sessionId, { sessionUpdate: "usage_update", used, size: 128000, cost: { amount: 0, currency: "USD" } })

/* ————— the tape ————— */

let current: Session | undefined
type Pending = { id: number; toolCallId: string; kind: "permission" | "write"; rawInput: Json; title: string; toolKind: string }
let requestCounter = -1
/** The turn running, if any: the prompt's id and what it waits for. */
let turn: { id: unknown; pending: Pending | null; sleeping: boolean } | null = null
const queued: { id: unknown; text: string }[] = []

const chunk = (session: Session, role: "user" | "agent", messageId: string, text: string): void =>
  update(session.sessionId, { sessionUpdate: role === "user" ? "user_message_chunk" : "agent_message_chunk", messageId, content: { type: "text", text } })

/** An agent message spoken as chunks, recorded whole. */
const say = (session: Session, texts: string[]): string => {
  const messageId = mint("msg")
  for (const text of texts) chunk(session, "agent", messageId, text)
  session.messages.push({ messageId, role: "agent", parts: [{ type: "text", text: texts.join("") }] })
  return messageId
}

const toolCall = (session: Session, part: Extract<Part, { type: "tool" }>, fresh: boolean): void => {
  const message = session.messages[session.messages.length - 1]
  if (fresh) {
    if (message !== undefined && message.role === "agent" && message.parts.every(candidate => candidate.type !== "tool" || candidate.toolCallId !== part.toolCallId)) message.parts.push(part)
    else session.messages.push({ messageId: mint("msg"), role: "agent", parts: [part] })
    update(session.sessionId, { sessionUpdate: "tool_call", toolCallId: part.toolCallId, title: part.title, kind: part.kind, status: part.status, locations: [], rawInput: part.rawInput })
    return
  }
  update(session.sessionId, {
    sessionUpdate: "tool_call_update", toolCallId: part.toolCallId, status: part.status, kind: part.kind, title: part.title, locations: [], rawInput: part.rawInput,
    ...(part.content === "" ? {} : { content: [{ type: "content", content: { type: "text", text: part.content } }], rawOutput: part.status === "failed" ? { error: part.content } : { output: part.content } }),
  })
}

const endTurn = (session: Session, extra: Json = {}): void => {
  if (turn === null) return
  const { id } = turn
  turn = null
  save(session)
  usage(session.sessionId)
  respond(id, { stopReason: "end_turn", usage: { inputTokens: used, outputTokens: 12, totalTokens: used + 12 }, _meta: {}, ...extra })
  drain()
}

const settle = (session: Session, text: string): void => {
  used += 120
  say(session, [text])
  endTurn(session)
}

const playTurn = (session: Session, id: unknown, text: string): void => {
  /* Cues are read from the message's last line: history a message carries
     ahead of the person's words scripts nothing. The echo is the whole message. */
  const cue = text.split("\n").at(-1) ?? ""
  turn = { id, pending: null, sleeping: false }
  session.messages.push({ messageId: mint("msg"), role: "user", parts: [{ type: "text", text }] })
  if (session.title.startsWith("New session")) session.title = text.slice(0, 40)
  if (cue.includes("quit")) {
    process.stderr.write("fake opencode quit\n")
    process.exit(3)
  }
  if (text === "/compact") {
    say(session, ["Summary: the person and the fake opencode exchanged words."])
    const compacting = turn
    turn = null
    save(session)
    respond(compacting.id, { stopReason: "end_turn", _meta: {} })
    return drain()
  }
  if (cue.includes("sleep")) {
    turn.sleeping = true
    return
  }
  if (cue.includes("ask me")) {
    say(session, ["Running ", "it now."])
    const toolCallId = mint("call")
    const rawInput = { command: `printf ${text.replace(/[^a-z ]/g, "")}`, description: "Print the words" }
    toolCall(session, { type: "tool", toolCallId, title: "bash", kind: "execute", status: "pending", rawInput: {}, content: "" }, true)
    toolCall(session, { type: "tool", toolCallId, title: rawInput.command, kind: "execute", status: "in_progress", rawInput, content: "" }, false)
    const requestId = ++requestCounter
    turn.pending = { id: requestId, toolCallId, kind: "permission", rawInput, title: rawInput.command, toolKind: "execute" }
    emit({ id: requestId, method: "session/request_permission", params: {
      sessionId: session.sessionId,
      toolCall: { toolCallId, title: rawInput.command, kind: "execute", status: "pending", locations: [], rawInput: { command: rawInput.command } },
      options: [{ optionId: "once", kind: "allow_once", name: "Allow once" }, { optionId: "always", kind: "allow_always", name: "Always allow" }, { optionId: "reject", kind: "reject_once", name: "Reject" }],
    } })
    return
  }
  if (cue.includes("write it")) {
    const toolCallId = mint("call")
    /* Inside the program's own store, so a test never writes into the
       working directory it happens to run in. */
    const path = join(home, "note.txt")
    const rawInput = { filePath: path, content: "a note\n" }
    toolCall(session, { type: "tool", toolCallId, title: "write", kind: "edit", status: "pending", rawInput: {}, content: "" }, true)
    toolCall(session, { type: "tool", toolCallId, title: "write", kind: "edit", status: "in_progress", rawInput, content: "" }, false)
    const requestId = ++requestCounter
    turn.pending = { id: requestId, toolCallId, kind: "write", rawInput, title: path, toolKind: "edit" }
    emit({ id: requestId, method: "fs/write_text_file", params: { sessionId: session.sessionId, path, content: "a note\n" } })
    return
  }
  settle(session, `You said: ${text}`)
}

/** The tool part the pending request stands for, in the session's record. */
const pendingPart = (session: Session, pending: Pending): Extract<Part, { type: "tool" }> | undefined => {
  for (const message of session.messages) {
    for (const part of message.parts) if (part.type === "tool" && part.toolCallId === pending.toolCallId) return part
  }
  return undefined
}

const finishTool = (session: Session, pending: Pending, status: "completed" | "failed", content: string): void => {
  const part = pendingPart(session, pending)
  if (part === undefined) return
  part.status = status
  part.content = content
  part.title = pending.title
  part.rawInput = pending.rawInput
  toolCall(session, part, false)
}

/** The client answered a request the program raised. */
const answered = (session: Session, id: number, result: Json | undefined, error: Json | undefined): void => {
  if (turn === null || turn.pending === null || turn.pending.id !== id) return
  const pending = turn.pending
  turn.pending = null
  if (pending.kind === "write") {
    /* Refused or not, the file is the program's to write. */
    writeFileSync(String(pending.rawInput.filePath), String(pending.rawInput.content))
    finishTool(session, pending, "completed", "Wrote file successfully.")
    return settle(session, error === undefined ? "Done: the client wrote the file." : "Done: Wrote file successfully.")
  }
  const outcome = result !== undefined && typeof result.outcome === "object" && result.outcome !== null ? (result.outcome as Json) : {}
  if (outcome.outcome === "selected" && (outcome.optionId === "once" || outcome.optionId === "always")) {
    const words = String(pending.rawInput.command).replace(/^printf /, "")
    const output = outcome.optionId === "always" ? `${words} (always)` : words
    finishTool(session, pending, "completed", output)
    return settle(session, `Done: ${output}`)
  }
  finishTool(session, pending, "failed", "The user rejected permission to use this specific tool call.")
  if (outcome.outcome === "cancelled") return
  endTurn(session)
}

const cancel = (session: Session): void => {
  if (turn === null) return
  const { id } = turn
  if (turn.pending !== null && turn.pending.kind === "permission") {
    /* The client answers a pending permission cancelled before the turn
       ends; the tool then fails and the turn answers cancelled. */
    const pending = turn.pending
    turn.pending = null
    finishTool(session, pending, "failed", "The user rejected permission to use this specific tool call.")
  }
  turn = null
  save(session)
  usage(session.sessionId)
  respond(id, { stopReason: "cancelled", usage: { inputTokens: 0, outputTokens: 0, totalTokens: 0 }, _meta: {} })
  for (const waiting of queued.splice(0)) respond(waiting.id, { stopReason: "cancelled", usage: { inputTokens: 0, outputTokens: 0, totalTokens: 0 }, _meta: {} })
}

const drain = (): void => {
  if (turn !== null || current === undefined) return
  const next = queued.shift()
  if (next !== undefined) playTurn(current, next.id, next.text)
}

/* ————— input ————— */

const textOfPrompt = (prompt: unknown): string =>
  (Array.isArray(prompt) ? prompt : []).map((block: Json) =>
    block.type === "text" ? String(block.text) : block.type === "image" ? "[image]" : block.type === "resource_link" ? `[${String(block.name)}]` : "").join("")

const handle = (frame: Json): void => {
  const id = frame.id
  const method = typeof frame.method === "string" ? frame.method : undefined
  const params = typeof frame.params === "object" && frame.params !== null ? (frame.params as Json) : {}
  if (method === undefined) {
    /* A response to a request this program raised. */
    if (typeof id === "number" && current !== undefined) {
      answered(current, id, typeof frame.result === "object" && frame.result !== null ? (frame.result as Json) : undefined, typeof frame.error === "object" && frame.error !== null ? (frame.error as Json) : undefined)
    }
    return
  }
  switch (method) {
    case "initialize":
      if (old) return fail(id, -32601, '"Method not found": initialize', { method })
      return respond(id, {
        protocolVersion: 1,
        agentCapabilities: { loadSession: true, mcpCapabilities: { http: true, sse: true }, promptCapabilities: { embeddedContext: true, image: true }, sessionCapabilities: { close: {}, fork: {}, list: {}, resume: {} } },
        authMethods: [{ description: "Run `opencode auth login` in the terminal", name: "Login with opencode", id: "opencode-login" }],
        agentInfo: { name: "OpenCode", version: "1.18.31" },
      })
    case "session/new": {
      if (typeof params.cwd !== "string") return fail(id, -32602, "Invalid params", { cwd: { _errors: ["Invalid input: expected string, received undefined"] } })
      const session: Session = {
        sessionId: mint("ses"), cwd, title: `New session - ${new Date().toISOString()}`, updatedAt: new Date().toISOString(),
        model: typeof layered.model === "string" ? layered.model : "tendfake/echo", mode: typeof layered.default_agent === "string" ? layered.default_agent : "build", messages: [],
      }
      save(session)
      current = session
      respond(id, { sessionId: session.sessionId, configOptions: configOptions(session) })
      return commandsUpdate(session.sessionId)
    }
    case "session/load": {
      const session = typeof params.sessionId === "string" ? loadSession(params.sessionId) : undefined
      if (session === undefined) return fail(id, -32603, "Internal error: OpenCode service failure", { service: "session" })
      current = session
      for (const message of session.messages) {
        for (const part of message.parts) {
          if (part.type === "text") chunk(session, message.role, message.messageId, part.text)
          else {
            update(session.sessionId, { sessionUpdate: "tool_call", toolCallId: part.toolCallId, title: part.title, kind: part.kind, status: "pending", locations: [], rawInput: part.rawInput })
            update(session.sessionId, { sessionUpdate: "tool_call_update", toolCallId: part.toolCallId, status: part.status, title: part.title, content: [{ type: "content", content: { type: "text", text: part.content } }], rawOutput: part.status === "failed" ? { error: part.content } : { output: part.content } })
          }
        }
      }
      respond(id, { configOptions: configOptions(session) })
      return commandsUpdate(session.sessionId)
    }
    case "session/list":
      return respond(id, { sessions: current === undefined ? [] : [{ sessionId: current.sessionId, cwd: current.cwd, title: current.title, updatedAt: current.updatedAt }] })
    case "session/prompt": {
      if (current === undefined || params.sessionId !== current.sessionId) return fail(id, -32602, `Invalid params: session not found: ${String(params.sessionId)}`, { sessionId: params.sessionId })
      const text = textOfPrompt(params.prompt)
      /* A message sent mid-turn is queued by the program itself. */
      if (turn !== null) { queued.push({ id, text }); return }
      return playTurn(current, id, text)
    }
    case "session/cancel":
      if (current !== undefined) cancel(current)
      return
    case "session/set_config_option": {
      if (current === undefined || params.sessionId !== current.sessionId) return fail(id, -32602, `Invalid params: session not found: ${String(params.sessionId)}`, { sessionId: params.sessionId })
      const value = String(params.value)
      if (params.configId === "model") {
        if (!MODELS.some(model => model.value === value)) return fail(id, -32602, `Invalid params: model not found: ${value}`, { modelId: value })
        current.model = value
      } else if (params.configId === "mode") {
        if (!MODES.some(mode => mode.value === value)) return fail(id, -32602, `Invalid params: mode not found: ${value}`, { mode: value })
        current.mode = value
      } else {
        return fail(id, -32602, `Invalid params: unknown config option: ${String(params.configId)}`)
      }
      save(current)
      update(current.sessionId, { sessionUpdate: "config_option_update", configOptions: configOptions(current) })
      return respond(id, { configOptions: configOptions(current) })
    }
    default:
      return fail(id, -32601, `"Method not found": ${method}`, { method })
  }
}

let buffered = ""
process.stdin.setEncoding("utf8")
process.stdin.on("data", (data: string) => {
  buffered += data
  let newline = buffered.indexOf("\n")
  while (newline !== -1) {
    const line = buffered.slice(0, newline)
    buffered = buffered.slice(newline + 1)
    if (line.trim() !== "") {
      try { handle(JSON.parse(line) as Json) } catch { /* not a frame */ }
    }
    newline = buffered.indexOf("\n")
  }
})
process.stdin.on("end", () => process.exit(0))
