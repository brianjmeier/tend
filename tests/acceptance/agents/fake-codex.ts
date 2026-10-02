/**
 * A deterministic Codex: speaks `codex app-server` — JSON-RPC over stdio,
 * one object per line, no `"jsonrpc"` field — exactly far enough for
 * Tend's conversation machinery to be proven against the third program
 * without a model or a network, and keeps the rollout file the real one
 * keeps (`$CODEX_HOME/sessions/YYYY/MM/DD/rollout-<timestamp>-<thread
 * id>.jsonl`, lines of `{timestamp, type, payload}`), so resting reads and
 * revives can prove resume. Every shape here is one the protocol's sources
 * state (`codex-rs/app-server-protocol`, `codex-rs/history`) — NOT one a
 * recorded binary printed; `packages/tend/src/codex-transport.fixtures.ts`
 * says the same.
 *
 * Argv (mirrors codex's): `app-server` is expected and further arguments
 * are ignored; `--old` plays a build that refuses `initialize`, and
 * `--threadless` one that answers the handshake, `config/read` and
 * `model/list` but lacks `thread/start` and `thread/resume`.
 * `--without-skills` plays a build lacking `skills/extraRoots/set`.
 * `CODEX_HOME` is required, as the transport sets it. `config/read` answers
 * the `developer_instructions = "…"` line of `$CODEX_HOME/config.toml` (a
 * JSON-quoted string), and a thread started or resumed with
 * `developerInstructions` wears them in place of that value, as the real
 * one does.
 *
 * Scripted prompts (each cue is read from the message's last line, so
 * history a message carries ahead of the person's words scripts nothing;
 * an answer that echoes echoes the whole message):
 *   - "ask me now"   → a command behind `item/commandExecution/requestApproval`
 *                      (accept, acceptForSession, decline, cancel); settles
 *                      saying which decision it heard.
 *   - "change it"    → a file change behind `item/fileChange/requestApproval`.
 *   - "choose"       → `item/tool/requestUserInput` with one question and
 *                      two options, the person's own words allowed; settles
 *                      quoting the answer.
 *   - "write"        → two questions without options; settles quoting the
 *                      first answer.
 *   - "whisper"      → one secret question; settles quoting the answer.
 *   - "permit me"    → `item/permissions/requestApproval` for reading
 *                      /etc/hosts; settles saying what was granted, for
 *                      which scope.
 *   - "elicit"       → an MCP server's `mcpServer/elicitation/request`, a
 *                      form of a required title and a yes/no; settles
 *                      naming the action and each field it was given.
 *   - "call a tool"  → `item/tool/call`, which Tend does not serve; settles
 *                      saying how it was answered.
 *   - "instructions" → settles quoting the developer instructions the thread
 *                      wears ("Your developer instructions: …").
 *   - "sleep"        → the turn never settles (interrupt ends it).
 *   - "quit"         → exits 3.
 *   - anything else  → a reasoning item, then "You said: <message>"
 *                      streamed as agent message deltas.
 * `turn/steer` while a turn runs is heard as the program's next turn
 * ("You said: <words>"); `thread/compact/start` runs a compaction turn.
 */

import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync } from "node:fs"
import { join } from "node:path"

type Json = Record<string, unknown>

const argv = process.argv.slice(2)
const oldCodex = argv.includes("--old")
const threadless = argv.includes("--threadless")
const withoutSkills = argv.includes("--without-skills")
if (argv[0] !== "app-server") {
  process.stderr.write("fake-codex: expected `app-server`\n")
  process.exit(64)
}
const codexHome = process.env.CODEX_HOME
if (codexHome === undefined || codexHome === "") {
  process.stderr.write("fake-codex: CODEX_HOME is required\n")
  process.exit(64)
}
const cwd = process.cwd()

const MODELS = [
  { id: "gpt-5.3-codex", model: "gpt-5.3-codex", displayName: "gpt-5.3-codex", description: "Latest frontier agentic coding model.", hidden: false, supportedReasoningEfforts: [{ reasoningEffort: "low", description: "Fast" }, { reasoningEffort: "medium", description: "Balanced" }, { reasoningEffort: "high", description: "Deep" }, { reasoningEffort: "xhigh", description: "Deepest" }], defaultReasoningEffort: "medium", inputModalities: ["text", "image"], supportsPersonality: false, isDefault: true },
  { id: "gpt-5.3-codex-spark", model: "gpt-5.3-codex-spark", displayName: "gpt-5.3-codex-spark", description: "Fast, for quick edits.", hidden: false, supportedReasoningEfforts: [{ reasoningEffort: "low", description: "Fast" }, { reasoningEffort: "medium", description: "Balanced" }], defaultReasoningEffort: "low", inputModalities: ["text"], supportsPersonality: false, isDefault: false },
]

/* ————— output ————— */

const emit = (payload: Json): void => {
  process.stdout.write(`${JSON.stringify(payload)}\n`)
}
const notify = (method: string, params: Json): void => emit({ method, params })
const answer = (id: unknown, result: Json): void => emit({ id, result })
const refuse = (id: unknown, message: string, code = -32600): void => emit({ id, error: { code, message } })

/* ————— the thread and its rollout ————— */

let counter = 0
const next = (prefix: string): string => {
  counter += 1
  return `${prefix}_${counter.toString(16).padStart(8, "0")}`
}

type Item = Json
type Turn = { id: string; items: Item[]; status: string; error?: Json }
type Thread = { id: string; path: string; createdAt: number; turns: Turn[]; model: string; effort: string; approvalPolicy: string; sandbox: string; developerInstructions: string }
let thread: Thread | null = null
let initialized = false

/** The configured `developer_instructions`: the one JSON-quoted line of
 *  `$CODEX_HOME/config.toml` that names it, if any. */
const configuredInstructions = (): string | undefined => {
  const file = join(codexHome, "config.toml")
  if (!existsSync(file)) return undefined
  const line = readFileSync(file, "utf8").split("\n").find(entry => entry.startsWith("developer_instructions = "))
  return line === undefined ? undefined : JSON.parse(line.slice("developer_instructions = ".length)) as string
}

/** A thread's developer instructions: the request's override replaces the
 *  configured value outright (`developer_instructions.or(cfg…)`). */
const instructionsOf = (input: Json): string =>
  typeof input.developerInstructions === "string" ? input.developerInstructions : configuredInstructions() ?? ""

const record = (type: string, payload: Json): void => {
  if (thread === null) return
  appendFileSync(thread.path, `${JSON.stringify({ timestamp: new Date().toISOString(), type, payload })}\n`)
}

const rolloutPathFor = (threadId: string): string => {
  const now = new Date()
  const stamp = now.toISOString().replace(/\.\d+Z$/, "").replace(/:/g, "-")
  const directory = join(codexHome, "sessions", String(now.getUTCFullYear()), String(now.getUTCMonth() + 1).padStart(2, "0"), String(now.getUTCDate()).padStart(2, "0"))
  mkdirSync(directory, { recursive: true })
  return join(directory, `rollout-${stamp}-${threadId}.jsonl`)
}

const findRollout = (root: string, threadId: string): string | undefined => {
  if (!existsSync(root)) return undefined
  for (const entry of readdirSync(root)) {
    const path = join(root, entry)
    if (statSync(path).isDirectory()) {
      const found = findRollout(path, threadId)
      if (found !== undefined) return found
    } else if (entry.endsWith(`-${threadId}.jsonl`)) return path
  }
  return undefined
}

/** The turns a rollout holds, as `thread/read` would hand them back. */
const turnsOfRollout = (path: string): Turn[] => {
  const turns: Turn[] = []
  const calls = new Map<string, Item>()
  let current: Turn | undefined
  for (const line of readFileSync(path, "utf8").split("\n")) {
    if (line.trim() === "") continue
    const entry = JSON.parse(line) as Json
    const payload = entry.payload as Json
    if (entry.type === "turn_context") {
      current = { id: String(payload.turn_id), items: [], status: "completed" }
      turns.push(current)
      continue
    }
    if (current === undefined) continue
    if (entry.type === "compacted") { current.items.push({ type: "contextCompaction", id: next("item") }); continue }
    if (entry.type === "event_msg" && payload.type === "turn_aborted") { current.status = "interrupted"; continue }
    if (entry.type !== "response_item") continue
    if (payload.type === "message") {
      const text = (payload.content as Json[]).map(block => String(block.text ?? "")).join("")
      current.items.push(payload.role === "user"
        ? { type: "userMessage", id: next("item"), content: [{ type: "text", text, textElements: [] }] }
        : { type: "agentMessage", id: next("item"), text })
    } else if (payload.type === "function_call") {
      const args = JSON.parse(String(payload.arguments)) as Json
      const item: Item = { type: "commandExecution", id: String(payload.call_id), command: String(args.command), cwd, status: "inProgress", commandActions: [], aggregatedOutput: null, exitCode: null }
      calls.set(String(payload.call_id), item)
      current.items.push(item)
    } else if (payload.type === "function_call_output") {
      const item = calls.get(String(payload.call_id))
      if (item !== undefined) { item.status = "completed"; item.aggregatedOutput = String(payload.output); item.exitCode = 0 }
    }
  }
  return turns
}

const threadObject = (): Json => ({
  id: thread!.id,
  sessionId: thread!.id,
  preview: "",
  ephemeral: false,
  historyMode: "legacy",
  modelProvider: "openai",
  model: thread!.model,
  reasoningEffort: thread!.effort,
  createdAt: thread!.createdAt,
  updatedAt: Math.floor(Date.now() / 1000),
  status: { type: running === null ? "idle" : "active", ...(running === null ? {} : { activeFlags: [] }) },
  path: thread!.path,
  cwd,
  cliVersion: "0.0.0-fake",
  source: "vscode",
  gitInfo: null,
  name: null,
  turns: [],
})
const heldTurns = (): Json[] =>
  thread!.turns.map(turn => ({ id: turn.id, items: turn.items, itemsView: "complete", status: turn.status, ...(turn.error === undefined ? {} : { error: turn.error }) }))
const threadAnswer = (): Json => ({
  thread: threadObject(),
  model: thread!.model,
  modelProvider: "openai",
  cwd,
  runtimeWorkspaceRoots: [],
  instructionSources: [],
  approvalPolicy: thread!.approvalPolicy,
  approvalsReviewer: "user",
  sandbox: { type: thread!.sandbox === "read-only" ? "readOnly" : "workspaceWrite" },
  reasoningEffort: thread!.effort,
  multiAgentMode: "disabled",
})

/* ————— turns ————— */

type Pending = { id: number; kind: "command" | "fileChange" | "questions" | "permissions" | "elicitation" | "toolCall"; itemId: string; questions?: { id: string; options?: string[] }[] }
let running: { turn: Turn; pending: Pending | null; streaming: string | null } | null = null
let requestCounter = 0
const queued: string[] = []
let contextTokens = 1_000

const userItem = (text: string): void => {
  const item: Item = { type: "userMessage", id: next("item"), content: [{ type: "text", text, textElements: [] }] }
  running!.turn.items.push(item)
  notify("item/started", { item, threadId: thread!.id, turnId: running!.turn.id, startedAtMs: Date.now() })
  notify("item/completed", { item, threadId: thread!.id, turnId: running!.turn.id, completedAtMs: Date.now() })
  record("response_item", { type: "message", role: "user", content: [{ type: "input_text", text }] })
}

const think = (): void => {
  const item: Item = { type: "reasoning", id: next("item"), summary: [], content: [] }
  notify("item/started", { item, threadId: thread!.id, turnId: running!.turn.id, startedAtMs: Date.now() })
  notify("item/reasoning/summaryPartAdded", { threadId: thread!.id, turnId: running!.turn.id, itemId: item.id, summaryIndex: 0 })
  notify("item/reasoning/summaryTextDelta", { threadId: thread!.id, turnId: running!.turn.id, itemId: item.id, delta: "Considering.", summaryIndex: 0 })
  const done = { ...item, summary: ["Considering."] }
  running!.turn.items.push(done)
  notify("item/completed", { item: done, threadId: thread!.id, turnId: running!.turn.id, completedAtMs: Date.now() })
  record("response_item", { type: "reasoning", summary: [{ type: "summary_text", text: "Considering." }], content: null, encrypted_content: null })
}

/** One agent message, streamed then spoken whole. */
const say = (text: string): void => {
  const item: Item = { type: "agentMessage", id: next("item"), text: "" }
  notify("item/started", { item, threadId: thread!.id, turnId: running!.turn.id, startedAtMs: Date.now() })
  notify("item/agentMessage/delta", { threadId: thread!.id, turnId: running!.turn.id, itemId: item.id, delta: text.slice(0, 9) })
  notify("item/agentMessage/delta", { threadId: thread!.id, turnId: running!.turn.id, itemId: item.id, delta: text.slice(9) })
  const done = { ...item, text }
  running!.turn.items.push(done)
  notify("item/completed", { item: done, threadId: thread!.id, turnId: running!.turn.id, completedAtMs: Date.now() })
  record("response_item", { type: "message", role: "assistant", content: [{ type: "output_text", text }] })
}

const complete = (status: string, error?: Json): void => {
  const turn = running!.turn
  turn.status = status
  if (error !== undefined) turn.error = error
  running = null
  contextTokens += 250
  notify("thread/tokenUsage/updated", { threadId: thread!.id, turnId: turn.id, tokenUsage: {
    total: { totalTokens: contextTokens * 3, inputTokens: contextTokens * 2, cachedInputTokens: 0, cacheWriteInputTokens: 0, outputTokens: contextTokens, reasoningOutputTokens: 0 },
    last: { totalTokens: contextTokens, inputTokens: contextTokens - 100, cachedInputTokens: 0, cacheWriteInputTokens: 0, outputTokens: 100, reasoningOutputTokens: 20 },
    modelContextWindow: 258_000,
  } })
  notify("turn/completed", { threadId: thread!.id, turn: { id: turn.id, items: [], itemsView: "complete", status, ...(error === undefined ? {} : { error }), startedAt: null, completedAt: null, durationMs: null } })
  drain()
}

const settle = (text: string): void => {
  say(text)
  complete("completed")
}

const startTurn = (text: string, facts: Json): void => {
  const turn: Turn = { id: next("turn"), items: [], status: "inProgress" }
  thread!.turns.push(turn)
  running = { turn, pending: null, streaming: null }
  if (typeof facts.model === "string") thread!.model = facts.model
  if (typeof facts.effort === "string") thread!.effort = facts.effort
  if (typeof facts.approvalPolicy === "string") thread!.approvalPolicy = facts.approvalPolicy
  record("turn_context", { turn_id: turn.id, cwd, approval_policy: thread!.approvalPolicy, model: thread!.model })
  notify("turn/started", { threadId: thread!.id, turn: { id: turn.id, items: [], itemsView: "complete", status: "inProgress", error: null, startedAt: null, completedAt: null, durationMs: null } })
  userItem(text)
}

const askCommand = (command: string): void => {
  const item: Item = { type: "commandExecution", id: next("item"), command, cwd, processId: null, source: "agent", status: "inProgress", commandActions: [], aggregatedOutput: null, exitCode: null, durationMs: null }
  notify("item/started", { item, threadId: thread!.id, turnId: running!.turn.id, startedAtMs: Date.now() })
  record("response_item", { type: "function_call", name: "shell", arguments: JSON.stringify({ command }), call_id: item.id })
  const id = (requestCounter += 1)
  running!.pending = { id, kind: "command", itemId: item.id as string }
  emit({ id, method: "item/commandExecution/requestApproval", params: {
    kind: "command", threadId: thread!.id, turnId: running!.turn.id, itemId: item.id, startedAtMs: Date.now(), approvalId: null, environmentId: null,
    reason: "Echo the words", command, cwd, commandActions: [], availableDecisions: ["accept", "acceptForSession", "decline", "cancel"],
  } })
}

const askFileChange = (): void => {
  const changes = [{ path: join(cwd, "note.txt"), kind: "add", diff: "+hello\n" }]
  const item: Item = { type: "fileChange", id: next("item"), changes, status: "inProgress" }
  notify("item/started", { item, threadId: thread!.id, turnId: running!.turn.id, startedAtMs: Date.now() })
  record("response_item", { type: "function_call", name: "apply_patch", arguments: JSON.stringify({ paths: changes.map(change => change.path) }), call_id: item.id })
  const id = (requestCounter += 1)
  running!.pending = { id, kind: "fileChange", itemId: item.id as string }
  emit({ id, method: "item/fileChange/requestApproval", params: { threadId: thread!.id, turnId: running!.turn.id, itemId: item.id, startedAtMs: Date.now(), reason: "Write the note", grantRoot: null } })
}

const askQuestions = (questions: { id: string; header: string; question: string; isOther: boolean; isSecret: boolean; options: { label: string; description: string }[] | null }[]): void => {
  const id = (requestCounter += 1)
  running!.pending = { id, kind: "questions", itemId: "", questions: questions.map(question => ({ id: question.id, ...(question.options === null ? {} : { options: question.options.map(option => option.label) }) })) }
  emit({ id, method: "item/tool/requestUserInput", params: { threadId: thread!.id, turnId: running!.turn.id, itemId: next("item"), questions, isBlocking: true, autoResolutionMs: null } })
}

const askPermissions = (): void => {
  const id = (requestCounter += 1)
  running!.pending = { id, kind: "permissions", itemId: next("item") }
  emit({ id, method: "item/permissions/requestApproval", params: {
    threadId: thread!.id, turnId: running!.turn.id, itemId: running!.pending.itemId, environmentId: null, startedAtMs: Date.now(), cwd,
    reason: "Read outside the workspace", permissions: { network: null, fileSystem: { read: ["/etc/hosts"], write: null } },
  } })
}

const askElicitation = (): void => {
  const id = (requestCounter += 1)
  running!.pending = { id, kind: "elicitation", itemId: "" }
  emit({ id, method: "mcpServer/elicitation/request", params: {
    threadId: thread!.id, turnId: running!.turn.id, serverName: "tracker", mode: "form", _meta: null, message: "File a bug?",
    requestedSchema: { type: "object", properties: { title: { type: "string", title: "Title" }, urgent: { type: "boolean", title: "Urgent" } }, required: ["title"] },
  } })
}

const callTool = (): void => {
  const id = (requestCounter += 1)
  running!.pending = { id, kind: "toolCall", itemId: "" }
  emit({ id, method: "item/tool/call", params: { threadId: thread!.id, turnId: running!.turn.id, callId: next("call"), tool: "lookup", arguments: {} } })
}

const compact = (): void => {
  const turn: Turn = { id: next("turn"), items: [], status: "inProgress" }
  thread!.turns.push(turn)
  running = { turn, pending: null, streaming: null }
  record("turn_context", { turn_id: turn.id, cwd, approval_policy: thread!.approvalPolicy, model: thread!.model })
  notify("turn/started", { threadId: thread!.id, turn: { id: turn.id, items: [], itemsView: "complete", status: "inProgress", error: null, startedAt: null, completedAt: null, durationMs: null } })
  const item: Item = { type: "contextCompaction", id: next("item") }
  turn.items.push(item)
  notify("item/started", { item, threadId: thread!.id, turnId: turn.id, startedAtMs: Date.now() })
  notify("item/completed", { item, threadId: thread!.id, turnId: turn.id, completedAtMs: Date.now() })
  record("compacted", { message: "The person and the fake codex exchanged words.", replacement_history: null })
  contextTokens = 200
  complete("completed")
}

/** One turn: started, then acknowledged to whoever asked for it (the
 *  `turn/start` answer names the turn), then played out. */
const playTurn = (text: string, facts: Json, acknowledge?: (turn: Turn) => void): void => {
  /* Cues are read from the message's last line: history a message carries
     ahead of the person's words scripts nothing. The echo is the whole message. */
  const cue = text.split("\n").at(-1) ?? ""
  startTurn(text, facts)
  acknowledge?.(running!.turn)
  if (cue.includes("quit")) {
    process.stderr.write("fake codex quit\n")
    process.exit(3)
  }
  if (cue.includes("sleep")) {
    const item: Item = { type: "agentMessage", id: next("item"), text: "" }
    running!.streaming = item.id as string
    notify("item/started", { item, threadId: thread!.id, turnId: running!.turn.id, startedAtMs: Date.now() })
    notify("item/agentMessage/delta", { threadId: thread!.id, turnId: running!.turn.id, itemId: item.id, delta: "one\n" })
    return
  }
  if (cue.includes("instructions")) return settle(`Your developer instructions: ${thread!.developerInstructions}`)
  if (cue.includes("ask me")) return askCommand(`echo ${text}`)
  if (cue.includes("change it")) return askFileChange()
  if (cue.includes("permit me")) return askPermissions()
  if (cue.includes("elicit")) return askElicitation()
  if (cue.includes("call a tool")) return callTool()
  if (cue.includes("choose")) {
    return askQuestions([{ id: "fruit", header: "Fruit", question: "Which fruit do you prefer?", isOther: true, isSecret: false, options: [{ label: "Apples", description: "Crisp" }, { label: "Bananas", description: "Soft" }] }])
  }
  if (cue.includes("write")) {
    return askQuestions([
      { id: "words", header: "Words", question: "What should the note say?", isOther: false, isSecret: false, options: null },
      { id: "title", header: "Title", question: "And its title?", isOther: false, isSecret: false, options: null },
    ])
  }
  if (cue.includes("whisper")) return askQuestions([{ id: "secret", header: "Secret", question: "Say it quietly.", isOther: false, isSecret: true, options: null }])
  think()
  settle(`You said: ${text}`)
}

const drain = (): void => {
  if (running !== null) return
  const text = queued.shift()
  if (text !== undefined) playTurn(text, {})
}

const interrupt = (): void => {
  if (running === null) return
  if (running.pending !== null) {
    notify("serverRequest/resolved", { threadId: thread!.id, requestId: running.pending.id })
    running.pending = null
  }
  record("event_msg", { type: "turn_aborted", turn_id: running.turn.id, reason: "interrupted" })
  complete("interrupted")
}

/** The reply to a server request: what the person decided. */
const replied = (id: unknown, result: Json | undefined, error: Json | undefined): void => {
  if (running === null || running.pending === null || running.pending.id !== id) return
  const pending = running.pending
  running.pending = null
  if (pending.kind === "permissions") {
    if (error !== undefined) return settle(`Permissions refused: ${String(error.message)}`)
    const files = ((result?.permissions as Json | undefined)?.fileSystem ?? {}) as { read?: string[] }
    const read = files.read ?? []
    return settle(read.length === 0 ? "No permissions granted." : `Permissions granted for this ${String(result?.scope)}: read ${read.join(", ")}.`)
  }
  if (pending.kind === "toolCall") return settle(error === undefined ? "Tool answered." : `Tool call refused: ${String(error.message)}`)
  if (pending.kind === "elicitation") {
    if (error !== undefined) return settle(`Elicitation refused: ${String(error.message)}`)
    const content = (result?.content ?? {}) as Json
    return settle(`Elicitation ${String(result?.action)}: ${Object.entries(content).map(([key, value]) => `${key}=${String(value)}`).join(", ")}`)
  }
  if (pending.kind === "questions") {
    const answers = (result?.answers ?? {}) as Record<string, { answers: string[] }>
    const first = pending.questions![0]!
    const text = answers[first.id]?.answers[0] ?? ""
    if (text === "") return settle("You declined the question.")
    return settle(first.options?.includes(text) ? `You chose: ${text}` : `You wrote: ${text}`)
  }
  const decision = String(result?.decision ?? "decline")
  if (pending.kind === "fileChange") {
    const accepted = decision === "accept" || decision === "acceptForSession"
    const item: Item = { type: "fileChange", id: pending.itemId, changes: [{ path: join(cwd, "note.txt"), kind: "add", diff: "+hello\n" }], status: accepted ? "completed" : "declined" }
    running.turn.items.push(item)
    notify("item/completed", { item, threadId: thread!.id, turnId: running.turn.id, completedAtMs: Date.now() })
    record("response_item", { type: "function_call_output", call_id: pending.itemId, output: accepted ? "Success." : "declined" })
    return settle(accepted ? "You accepted the change." : "You declined the change.")
  }
  if (decision === "cancel") return interrupt()
  const accepted = decision === "accept" || decision === "acceptForSession"
  const item: Item = { type: "commandExecution", id: pending.itemId, command: "echo ask me now", cwd, processId: null, source: "agent", status: accepted ? "completed" : "declined", commandActions: [], aggregatedOutput: accepted ? "ask me now\n" : null, exitCode: accepted ? 0 : null, durationMs: 1 }
  running.turn.items.push(item)
  notify("item/completed", { item, threadId: thread!.id, turnId: running.turn.id, completedAtMs: Date.now() })
  record("response_item", { type: "function_call_output", call_id: pending.itemId, output: accepted ? "ask me now\n" : "declined" })
  settle(decision === "accept" ? "You accepted it." : decision === "acceptForSession" ? "You accepted it for the session." : "You declined it.")
}

/* ————— input ————— */

const handle = (frame: Json): void => {
  const { id, method, params } = frame as { id?: unknown; method?: unknown; params?: Json }
  if (typeof method !== "string") {
    if (id !== undefined) replied(id, frame.result as Json | undefined, frame.error as Json | undefined)
    return
  }
  if (id === undefined) return
  if (method === "initialize") {
    if (oldCodex) return refuse(id, "Method not found: initialize", -32601)
    initialized = true
    return answer(id, { userAgent: "codex-fake/0.0.0", codexHome, platformFamily: "unix", platformOs: "linux" })
  }
  if (!initialized) return refuse(id, "Not initialized.", -32002)
  const input = params ?? {}
  if (threadless && (method === "thread/start" || method === "thread/resume")) return refuse(id, `Method not found: ${method}`, -32601)
  if (withoutSkills && method === "skills/extraRoots/set") return refuse(id, `Method not found: ${method}`, -32601)
  switch (method) {
    case "skills/extraRoots/set":
      if (!Array.isArray(input.extraRoots) || input.extraRoots.some((root) => typeof root !== "string" || !root.startsWith("/"))) return refuse(id, "Invalid request: extraRoots", -32602)
      return answer(id, {})
    case "model/list":
      return answer(id, { data: MODELS, nextCursor: null })
    case "config/read": {
      /* Only an absolute cwd, or a relative one resolved against the
         server's own directory, as the real server resolves it. */
      if (input.cwd !== undefined && typeof input.cwd !== "string") return refuse(id, "Invalid request: cwd")
      const configured = configuredInstructions()
      return answer(id, { config: { developer_instructions: configured ?? null }, origins: {} })
    }
    case "thread/start": {
      /* Unique across processes, as the real program's are: two fakes
         sharing one CODEX_HOME (a conversation and its fork) must never
         mint the same thread, or a resume finds the other's rollout. */
      const threadId = `thr_${crypto.randomUUID().replaceAll("-", "")}`
      thread = { id: threadId, path: rolloutPathFor(threadId), createdAt: Math.floor(Date.now() / 1000), turns: [], model: String(input.model ?? MODELS[0]!.id), effort: "medium", approvalPolicy: String(input.approvalPolicy ?? "on-request"), sandbox: String(input.sandbox ?? "workspace-write"), developerInstructions: instructionsOf(input) }
      record("session_meta", { id: threadId, timestamp: new Date().toISOString(), cwd, originator: "fake", cli_version: "0.0.0-fake", source: "vscode" })
      notify("thread/started", { thread: threadObject() })
      return answer(id, threadAnswer())
    }
    case "thread/resume": {
      const threadId = String(input.threadId ?? "")
      const path = findRollout(join(codexHome, "sessions"), threadId)
      if (path === undefined) return refuse(id, `Thread not found: ${threadId}`)
      thread = { id: threadId, path, createdAt: Math.floor(statSync(path).mtimeMs / 1000), turns: turnsOfRollout(path), model: String(input.model ?? MODELS[0]!.id), effort: "medium", approvalPolicy: String(input.approvalPolicy ?? "on-request"), sandbox: String(input.sandbox ?? "workspace-write"), developerInstructions: instructionsOf(input) }
      notify("thread/started", { thread: threadObject() })
      return answer(id, { ...threadAnswer(), thread: { ...threadObject(), turns: heldTurns() } })
    }
    case "thread/read": {
      if (thread === null || input.threadId !== thread.id) return refuse(id, "Thread not found.")
      if (input.includeTurns === true && thread.turns.length === 0) return refuse(id, "list_turns is not supported yet", -32601)
      return answer(id, { thread: { ...threadObject(), turns: input.includeTurns === true ? heldTurns() : [] } })
    }
    case "turn/start": {
      if (thread === null || input.threadId !== thread.id) return refuse(id, "Thread not found.")
      if (running !== null) return refuse(id, "A turn is already running; steer it or wait for it to complete.")
      const text = (Array.isArray(input.input) ? input.input : []).map((part: Json) => (part.type === "text" ? String(part.text) : part.type === "localImage" ? "[image]" : "")).join("")
      return playTurn(text, input, turn => answer(id, { turn: { id: turn.id, items: [], itemsView: "complete", status: "inProgress", error: null, startedAt: null, completedAt: null, durationMs: null } }))
    }
    case "turn/steer": {
      if (running === null || input.expectedTurnId !== running.turn.id) return refuse(id, "No turn is running to steer.")
      const text = (Array.isArray(input.input) ? input.input : []).map((part: Json) => (part.type === "text" ? String(part.text) : "")).join("")
      queued.push(text)
      return answer(id, { turnId: running.turn.id })
    }
    case "turn/interrupt": {
      if (running === null || input.turnId !== running.turn.id) return refuse(id, "No such turn is running.")
      answer(id, {})
      return interrupt()
    }
    case "thread/compact/start": {
      if (thread === null || input.threadId !== thread.id) return refuse(id, "Thread not found.")
      if (running !== null) return refuse(id, "A turn is already running.")
      answer(id, {})
      return compact()
    }
    default:
      return refuse(id, `Method not found: ${method}`, -32601)
  }
}

let buffered = ""
process.stdin.setEncoding("utf8")
process.stdin.on("data", (chunk: string) => {
  buffered += chunk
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
