/**
 * A deterministic Claude Code: speaks `claude -p --input-format stream-json
 * --output-format stream-json` on stdin/stdout exactly far enough for Tend's
 * conversation machinery to be proven against the second program without a
 * model or a network, and keeps the session file the real one keeps —
 * `$CLAUDE_CONFIG_DIR` (else `$HOME/.claude`)/projects/<cwd slug>/<session
 * id>.jsonl`, lines chained on `parentUuid` — so resting reads and revives
 * can prove resume. Every
 * shape here is one the installed binary (2.1.273) printed in
 * `packages/tend/src/claude-code-transport.fixtures.ts`.
 *
 * Argv (mirrors claude's): the stream-json flags are accepted and ignored;
 * `--session-id <uuid>` names a new session, `--resume <uuid>` reopens one;
 * `--append-system-prompt-file <path>` must name a readable file (the
 * guidance Tend ships); `--permission-mode <mode>` and `--model <alias>` are
 * the launch facts. `--old` plays a build that refuses `initialize`.
 *
 * Resume is played as the recording showed it (`CLAUDE_RESUME_TAPE`): the
 * resumed process keeps the id, appends to the same file, and chains its
 * first line on the leaf it found there.
 *
 * Scripted prompts (each cue is read from the message's last line, so
 * history a message carries ahead of the person's words scripts nothing;
 * an answer that echoes echoes the whole message):
 *   - "ask me"    → a Bash tool use behind a `can_use_tool` permission
 *                   request (allow, allow-session, allow-always, deny); the turn settles
 *                   saying which verdict it heard.
 *   - "choose"    → an AskUserQuestion with one question and two options
 *                   (the person's own words allowed); settles quoting the
 *                   answer.
 *   - "write"     → an AskUserQuestion with two questions; settles quoting
 *                   the words.
 *   - "hook"      → a `hook_callback` control request, as a host-registered
 *                   hook would raise one; settles saying how it was answered
 *                   (an error-shaped response is "no opinion", as the binary
 *                   treats it).
 *   - "elicit"    → an MCP server's `elicitation` control request (the
 *                   Agent SDK's typed shape): a one-field form asking for a
 *                   title; settles naming the action and the title.
 *   - "delegate"  → a Task tool use whose subagent's frames carry
 *                   `parent_tool_use_id`, then the subagent's Bash behind a
 *                   `can_use_tool` carrying `agent_id` (no parent on the
 *                   frame, as recorded); settles with the subagent's report.
 *   - "sleep"     → the turn never settles (interrupt ends it with the
 *                   binary's own "[Request interrupted by user]").
 *   - "/compact"  → the compaction sequence: status, boundary, summary.
 *   - "quit"      → exits 3.
 *   - anything else → an empty thinking block, then "You said: <message>"
 *                   streamed as text deltas.
 */

import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs"
import { join, resolve } from "node:path"

type Json = Record<string, unknown>

const argv = process.argv.slice(2)
const readFlag = (name: string): string | undefined => {
  const index = argv.indexOf(name)
  return index === -1 ? undefined : argv[index + 1]
}
const oldClaude = argv.includes("--old")
const guidance = readFlag("--append-system-prompt-file")
if (guidance === undefined || !existsSync(guidance)) {
  process.stderr.write("fake-claude: --append-system-prompt-file must name a readable file\n")
  process.exit(64)
}
const explicitConfig = process.env.CLAUDE_CONFIG_DIR
const ambientHome = process.env.HOME
let rawConfigDir: string | undefined
if (explicitConfig !== undefined && explicitConfig !== "") {
  rawConfigDir = explicitConfig
} else if (ambientHome !== undefined && ambientHome !== "") {
  rawConfigDir = join(ambientHome, ".claude")
}
if (rawConfigDir === undefined) {
  process.stderr.write("fake-claude: HOME or CLAUDE_CONFIG_DIR is required\n")
  process.exit(64)
}
const configDir = resolve(process.cwd(), rawConfigDir)
const sessionId = readFlag("--resume") ?? readFlag("--session-id") ?? crypto.randomUUID()
const cwd = process.cwd()
let model = readFlag("--model") ?? "claude-sonnet-5"
let permissionMode = readFlag("--permission-mode") ?? "default"

/* ————— the session file: JSONL, uuid/parentUuid like claude's ————— */

const projectDirectory = join(configDir, "projects", cwd.replace(/[^A-Za-z0-9-]/g, "-"))
mkdirSync(projectDirectory, { recursive: true })
const sessionFile = join(projectDirectory, `${sessionId}.jsonl`)
let leaf: string | null = null
let counter = 0
const uuid = (): string => {
  counter += 1
  const hex = counter.toString(16).padStart(12, "0")
  return `00000000-0000-4000-8000-${hex}`
}
if (existsSync(sessionFile)) {
  for (const line of readFileSync(sessionFile, "utf8").split("\n")) {
    if (line.trim() === "") continue
    const entry = JSON.parse(line) as Json
    if (typeof entry.uuid === "string") {
      leaf = entry.uuid
      const tail = Number.parseInt(entry.uuid.slice(-12), 16)
      if (Number.isFinite(tail)) counter = Math.max(counter, tail)
    }
  }
}
/** One line on the file, chained on the leaf; answers its uuid. */
const record = (entry: Json): string => {
  const id = uuid()
  const line = { parentUuid: leaf, isSidechain: false, ...entry, uuid: id, timestamp: new Date().toISOString(), sessionId, cwd }
  appendFileSync(sessionFile, `${JSON.stringify(line)}\n`)
  leaf = id
  return id
}

/* ————— output ————— */

const emit = (payload: Json): void => {
  process.stdout.write(`${JSON.stringify(payload)}\n`)
}
const stream = (event: Json): void => emit({ type: "stream_event", event, session_id: sessionId, parent_tool_use_id: null, uuid: uuid() })

const COMMANDS = [{ name: "compact", description: "Clear conversation history but keep a summary in context", argumentHint: "" }, { name: "review", description: "Review a pull request", argumentHint: "" }]
const MODELS = [
  { value: "default", resolvedModel: "claude-sonnet-5", displayName: "Default (recommended)", description: "Sonnet 5 · Efficient for routine tasks" },
  { value: "sonnet", resolvedModel: "claude-sonnet-5", displayName: "Sonnet", description: "Sonnet 5 · Efficient for routine tasks" },
  { value: "opus", resolvedModel: "claude-opus-5", displayName: "Opus", description: "Opus 5 · Best for everyday, complex tasks" },
]
const init = (): void => emit({
  type: "system", subtype: "init", cwd, session_id: sessionId, tools: ["Task", "AskUserQuestion", "Bash", "Write"], mcp_servers: [],
  model, permissionMode, slash_commands: COMMANDS.map(command => command.name), claude_code_version: "2.1.273", output_style: "default", uuid: uuid(),
})

let cost = 0
const result = (extra: Json): void => {
  cost += 0.01
  emit({
    type: "result", subtype: "success", is_error: false, duration_ms: 10, duration_api_ms: 5, num_turns: 1, stop_reason: "end_turn", session_id: sessionId,
    total_cost_usd: cost, usage: { input_tokens: 2, cache_creation_input_tokens: 100, cache_read_input_tokens: 900, output_tokens: 20 },
    modelUsage: { [model === "sonnet" ? "claude-sonnet-5" : model]: { inputTokens: 2, outputTokens: 20, cacheReadInputTokens: 900, cacheCreationInputTokens: 100, contextWindow: 200000, costUSD: 0.01 } },
    result: "", uuid: uuid(), ...extra,
  })
}

/* ————— the tape ————— */

let streaming = false
/** The request standing, and what settles once it is answered. */
let pending: { requestId: string; toolUseId: string; kind: "permission" | "question" | "hook" | "delegate" | "elicitation"; questions?: string[]; subToolId?: string } | null = null
let requestCounter = 0

const startTurn = (message: string, replay: string): void => {
  streaming = true
  init()
  emit({ type: "system", subtype: "status", status: "requesting", session_id: sessionId, uuid: uuid() })
  const userId = record({ type: "user", message: { role: "user", content: message } })
  emit({ type: "user", message: { role: "user", content: replay }, session_id: sessionId, parent_tool_use_id: null, uuid: userId, timestamp: new Date().toISOString(), isReplay: true })
}

const messageId = (): string => `msg_fake_${String(counter)}`

/** One assistant text block, streamed then spoken whole. */
const say = (text: string, index = 0): void => {
  const id = messageId()
  if (index === 0) stream({ type: "message_start", message: { model, id, type: "message", role: "assistant", content: [], stop_reason: null, usage: { input_tokens: 2, cache_creation_input_tokens: 100, cache_read_input_tokens: 900, output_tokens: 1 } } })
  stream({ type: "content_block_start", index, content_block: { type: "text", text: "" } })
  stream({ type: "content_block_delta", index, delta: { type: "text_delta", text: text.slice(0, 9) } })
  stream({ type: "content_block_delta", index, delta: { type: "text_delta", text: text.slice(9) } })
  const assistantId = record({ type: "assistant", message: { model, id, type: "message", role: "assistant", content: [{ type: "text", text }], stop_reason: null } })
  emit({ type: "assistant", message: { model, id, type: "message", role: "assistant", content: [{ type: "text", text }], stop_reason: null, usage: { input_tokens: 2, output_tokens: 20 } }, parent_tool_use_id: null, session_id: sessionId, uuid: assistantId })
  stream({ type: "content_block_stop", index })
  stream({ type: "message_delta", delta: { stop_reason: "end_turn", stop_sequence: null }, usage: { input_tokens: 2, cache_creation_input_tokens: 100, cache_read_input_tokens: 900, output_tokens: 20 } })
  stream({ type: "message_stop" })
}

const settle = (text: string): void => {
  say(text)
  emit({ type: "system", subtype: "post_turn_summary", status_category: "completed", status_detail: text.slice(0, 40), needs_action: "", uuid: uuid(), session_id: sessionId })
  result({})
  streaming = false
}

/** One tool use block, streamed (after an empty thinking block when the
 *  model "thought" first, as the binary streams a Bash call), recorded and
 *  spoken whole; answers the tool use id. */
const speakToolUse = (name: string, input: Json, thoughtFirst = false): string => {
  const id = messageId()
  const toolUseId = `toolu_fake_${String(counter)}`
  const index = thoughtFirst ? 1 : 0
  stream({ type: "message_start", message: { model, id, type: "message", role: "assistant", content: [], stop_reason: null, usage: { input_tokens: 2, cache_creation_input_tokens: 100, cache_read_input_tokens: 900, output_tokens: 1 } } })
  if (thoughtFirst) {
    stream({ type: "content_block_start", index: 0, content_block: { type: "thinking", thinking: "", signature: "" } })
    stream({ type: "content_block_delta", index: 0, delta: { type: "thinking_delta", thinking: "" } })
    stream({ type: "content_block_stop", index: 0 })
  }
  stream({ type: "content_block_start", index, content_block: { type: "tool_use", id: toolUseId, name, input: {} } })
  stream({ type: "content_block_delta", index, delta: { type: "input_json_delta", partial_json: JSON.stringify(input) } })
  const assistantId = record({ type: "assistant", message: { model, id, type: "message", role: "assistant", content: [{ type: "tool_use", id: toolUseId, name, input }], stop_reason: null } })
  emit({ type: "assistant", message: { model, id, type: "message", role: "assistant", content: [{ type: "tool_use", id: toolUseId, name, input }], stop_reason: null, usage: { input_tokens: 2, output_tokens: 20 } }, parent_tool_use_id: null, session_id: sessionId, uuid: assistantId })
  stream({ type: "content_block_stop", index })
  return toolUseId
}

const nextRequestId = (): string => `fake-request-${String(requestCounter += 1)}`

/** A tool use held behind a permission request. */
const askPermission = (command: string): void => {
  const input = { command, description: "Echo the words" }
  const toolUseId = speakToolUse("Bash", input, true)
  const requestId = nextRequestId()
  pending = { requestId, toolUseId, kind: "permission" }
  emit({ type: "control_request", request_id: requestId, request: {
    subtype: "can_use_tool", tool_name: "Bash", display_name: "Bash", input, description: "Echo the words",
    permission_suggestions: [{ type: "addRules", rules: [{ toolName: "Bash", ruleContent: command }], behavior: "allow", destination: "localSettings" }],
    tool_use_id: toolUseId,
  } })
}

const askQuestion = (questions: { question: string; header: string; options: { label: string; description: string }[] }[]): void => {
  const input = { questions: questions.map(question => ({ ...question, multiSelect: false })) }
  const toolUseId = speakToolUse("AskUserQuestion", input)
  const requestId = nextRequestId()
  pending = { requestId, toolUseId, kind: "question", questions: questions.map(question => question.question) }
  emit({ type: "control_request", request_id: requestId, request: { subtype: "can_use_tool", tool_name: "AskUserQuestion", display_name: "AskUserQuestion", input, tool_use_id: toolUseId, requires_user_interaction: true } })
}

/** A hook the host registered, called back through the pipe. */
const askHook = (): void => {
  const requestId = nextRequestId()
  pending = { requestId, toolUseId: "", kind: "hook" }
  emit({ type: "control_request", request_id: requestId, request: { subtype: "hook_callback", callback_id: "fake-hook-1", input: { hook_event_name: "PreToolUse", tool_name: "Bash" }, tool_use_id: "toolu_fake_hooked" } })
}

/** An MCP server asking the host for input, relayed on the same pipe. */
const askElicitation = (): void => {
  const requestId = nextRequestId()
  pending = { requestId, toolUseId: "", kind: "elicitation" }
  emit({ type: "control_request", request_id: requestId, request: { subtype: "elicitation", mcp_server_name: "tracker", message: "Name the bug.", mode: "form", requested_schema: { type: "object", properties: { title: { type: "string", title: "Title" } }, required: ["title"] } } })
}

/** A Task whose subagent's frames are its own, and whose Bash approval is
 *  raised on the same pipe with the subagent's id on the request. */
const delegate = (): void => {
  const input = { description: "Run printf sub", prompt: "Run `printf sub > sub.txt && cat sub.txt` and report the output.", subagent_type: "general-purpose" }
  const taskId = speakToolUse("Task", input)
  emit({ type: "system", subtype: "task_started", task_id: "fakeagent0000001", task_type: "local_agent", description: "Run printf sub", uuid: uuid(), session_id: sessionId })
  /* The subagent speaks under the parent tool use: its own lines. */
  emit({ type: "user", message: { role: "user", content: [{ type: "text", text: input.prompt }] }, parent_tool_use_id: taskId, session_id: sessionId, uuid: uuid(), subagent_type: "general-purpose", task_description: "Run printf sub" })
  const subToolId = `toolu_fake_sub_${String(counter)}`
  emit({ type: "assistant", message: { model, id: messageId(), type: "message", role: "assistant", content: [{ type: "tool_use", id: subToolId, name: "Bash", input: { command: "printf sub > sub.txt && cat sub.txt" } }], stop_reason: null }, parent_tool_use_id: taskId, session_id: sessionId, uuid: uuid(), subagent_type: "general-purpose", task_description: "Run printf sub" })
  const requestId = nextRequestId()
  pending = { requestId, toolUseId: taskId, subToolId, kind: "delegate" }
  emit({ type: "control_request", request_id: requestId, request: {
    subtype: "can_use_tool", tool_name: "Bash", display_name: "Bash", input: { command: "printf sub > sub.txt && cat sub.txt", description: "Write and print sub.txt content" },
    description: "Write and print sub.txt content",
    permission_suggestions: [{ type: "addRules", rules: [{ toolName: "Bash", ruleContent: "printf sub *" }], behavior: "allow", destination: "localSettings" }],
    tool_use_id: subToolId, agent_id: "fakeagent0000001",
  } })
}

const toolResult = (toolUseId: string, content: string, isError: boolean): void => {
  const userId = record({ type: "user", message: { role: "user", content: [{ tool_use_id: toolUseId, type: "tool_result", content, is_error: isError }] } })
  emit({ type: "user", message: { role: "user", content: [{ tool_use_id: toolUseId, type: "tool_result", content, is_error: isError }] }, parent_tool_use_id: null, session_id: sessionId, uuid: userId, timestamp: new Date().toISOString() })
}

const compact = (): void => {
  emit({ type: "system", subtype: "status", status: "compacting", session_id: sessionId, uuid: uuid() })
  emit({ type: "system", subtype: "status", status: null, compact_result: "success", session_id: sessionId, uuid: uuid() })
  init()
  const boundaryId = uuid()
  appendFileSync(sessionFile, `${JSON.stringify({ parentUuid: null, logicalParentUuid: leaf, isSidechain: false, type: "system", subtype: "compact_boundary", isMeta: false, timestamp: new Date().toISOString(), uuid: boundaryId, sessionId, cwd })}\n`)
  leaf = boundaryId
  emit({ type: "system", subtype: "compact_boundary", session_id: sessionId, uuid: boundaryId, compact_metadata: { trigger: "manual", pre_tokens: 1000, post_tokens: 100 } })
  const summary = "This session is being continued from a previous conversation that ran out of context. The summary: the person and the fake claude exchanged words."
  const summaryId = record({ type: "user", message: { role: "user", content: summary }, isCompactSummary: true, isVisibleInTranscriptOnly: true })
  emit({ type: "user", message: { role: "user", content: summary }, session_id: sessionId, parent_tool_use_id: null, uuid: summaryId, timestamp: new Date().toISOString() })
  const echoId = record({ type: "user", message: { role: "user", content: "<local-command-stdout>Compacted </local-command-stdout>" } })
  emit({ type: "user", message: { role: "user", content: "<local-command-stdout>Compacted </local-command-stdout>" }, session_id: sessionId, parent_tool_use_id: null, uuid: echoId, timestamp: new Date().toISOString() })
  result({ num_turns: 0, stop_reason: null, local_command: "compact" })
}

const playTurn = (message: string): void => {
  /* Cues are read from the message's last line: history a message carries
     ahead of the person's words scripts nothing. The echo is the whole message. */
  const cue = message.split("\n").at(-1) ?? ""
  startTurn(message, message)
  if (cue.includes("quit")) {
    process.stderr.write("fake claude quit\n")
    process.exit(3)
  }
  if (cue.includes("sleep")) {
    /* The model starts speaking and never stops: an interrupt ends it. */
    const id = messageId()
    stream({ type: "message_start", message: { model, id, type: "message", role: "assistant", content: [], stop_reason: null, usage: { input_tokens: 2, cache_creation_input_tokens: 100, cache_read_input_tokens: 900, output_tokens: 1 } } })
    stream({ type: "content_block_start", index: 0, content_block: { type: "text", text: "" } })
    stream({ type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "one\n" } })
    return
  }
  if (cue.includes("ask me")) return askPermission(`echo ${message}`)
  if (cue.includes("hook")) return askHook()
  if (cue.includes("elicit")) return askElicitation()
  if (cue.includes("delegate")) return delegate()
  if (cue.includes("choose")) return askQuestion([{ question: "Which fruit do you prefer?", header: "Fruit", options: [{ label: "Apples", description: "Crisp" }, { label: "Bananas", description: "Soft" }] }])
  if (cue.includes("write")) return askQuestion([
    { question: "What should the note say?", header: "Words", options: [{ label: "Nothing", description: "Leave it empty" }] },
    { question: "And its title?", header: "Title", options: [{ label: "Untitled", description: "No title" }] },
  ])
  settle(`You said: ${message}`)
}

const queued: string[] = []

const interrupt = (): void => {
  if (!streaming) return
  if (pending !== null) {
    emit({ type: "control_cancel_request", request_id: pending.requestId })
    pending = null
  }
  const userId = record({ type: "user", message: { role: "user", content: [{ type: "text", text: "[Request interrupted by user]" }] } })
  emit({ type: "user", message: { role: "user", content: [{ type: "text", text: "[Request interrupted by user]" }] }, parent_tool_use_id: null, session_id: sessionId, uuid: userId, timestamp: new Date().toISOString() })
  result({ subtype: "error_during_execution", is_error: true, terminal_reason: "aborted_streaming", stop_reason: null, errors: ["[ede_diagnostic] result_type=user"] })
  streaming = false
}

const answered = (requestId: string, response: Json, error?: string): void => {
  if (pending === null || pending.requestId !== requestId) return
  const standing = pending
  pending = null
  if (standing.kind === "hook") {
    /* An error-shaped answer is no opinion: the hook ran, the turn went on. */
    return settle(error === undefined ? "Hook answered." : `Hook refused: ${error}`)
  }
  if (standing.kind === "elicitation") {
    if (error !== undefined) return settle(`Elicitation refused: ${error}`)
    const content = (response.content ?? {}) as Json
    return settle(`Elicitation ${String(response.action)}: ${String(content.title ?? "")}`)
  }
  if (standing.kind === "delegate") {
    if (response.behavior !== "allow") {
      toolResult(standing.toolUseId, `The subagent was denied: ${String(response.message ?? "")}`, true)
      return settle(`The subagent was denied: ${String(response.message ?? "")}`)
    }
    /* The subagent's own result rides under the parent; the Task's is the turn's. */
    emit({ type: "user", message: { role: "user", content: [{ tool_use_id: standing.subToolId, type: "tool_result", content: "sub", is_error: false }] }, parent_tool_use_id: standing.toolUseId, session_id: sessionId, uuid: uuid(), subagent_type: "general-purpose", task_description: "Run printf sub" })
    const userId = record({ type: "user", message: { role: "user", content: [{ tool_use_id: standing.toolUseId, type: "tool_result", content: [{ type: "text", text: "sub" }] }] } })
    emit({ type: "user", message: { role: "user", content: [{ tool_use_id: standing.toolUseId, type: "tool_result", content: [{ type: "text", text: "sub" }] }] }, parent_tool_use_id: null, session_id: sessionId, uuid: userId, timestamp: new Date().toISOString(), tool_use_result: { status: "completed" } })
    return settle("The subagent said: sub")
  }
  if (standing.kind === "question") {
    const answers = typeof response.updatedInput === "object" && response.updatedInput !== null ? (response.updatedInput as Json).answers as Record<string, string> | undefined : undefined
    if (response.behavior !== "allow" || answers === undefined) {
      toolResult(standing.toolUseId, String(response.message ?? "The person declined."), true)
      return settle("You declined the question.")
    }
    toolResult(standing.toolUseId, `Your questions have been answered: ${Object.entries(answers).map(([question, answer]) => `"${question}"="${answer}"`).join(", ")}.`, false)
    const first = answers[standing.questions![0]!] ?? ""
    const chosen = standing.questions!.length === 1 && ["Apples", "Bananas"].includes(first)
    return settle(chosen ? `You chose: ${first}` : `You wrote: ${first}`)
  }
  if (response.behavior === "allow") {
    toolResult(standing.toolUseId, "ask me now", false)
    return settle(Array.isArray(response.updatedPermissions) ? "You allowed it, and every request like it." : "You allowed it.")
  }
  toolResult(standing.toolUseId, String(response.message ?? "The person declined."), true)
  settle(`You denied it: ${String(response.message ?? "")}`)
}

const drain = (): void => {
  if (streaming) return
  const next = queued.shift()
  if (next !== undefined) playTurn(next)
}

/* ————— input ————— */

const handle = (frame: Json): void => {
  if (frame.type === "user") {
    const message = typeof frame.message === "object" && frame.message !== null ? (frame.message as Json) : {}
    const content = message.content
    const text = typeof content === "string" ? content : Array.isArray(content) ? content.map((block: Json) => (block.type === "text" ? String(block.text) : block.type === "image" ? "[image]" : "")).join("") : ""
    if (text === "/compact") {
      if (streaming) { queued.push(text); return }
      streaming = true
      compact()
      streaming = false
      return drain()
    }
    /* A message sent mid-turn is queued by the program itself. */
    if (streaming) { queued.push(text); return }
    playTurn(text)
    return drain()
  }
  if (frame.type === "control_response") {
    const response = typeof frame.response === "object" && frame.response !== null ? (frame.response as Json) : {}
    if (typeof response.request_id === "string" && response.subtype === "error") {
      answered(response.request_id, {}, String(response.error ?? "error"))
      drain()
    } else if (typeof response.request_id === "string" && typeof response.response === "object" && response.response !== null) {
      answered(response.request_id, response.response as Json)
      drain()
    }
    return
  }
  if (frame.type !== "control_request" || typeof frame.request_id !== "string") return
  const requestId = frame.request_id
  const request = typeof frame.request === "object" && frame.request !== null ? (frame.request as Json) : {}
  const ok = (body?: Json) => emit({ type: "control_response", response: { subtype: "success", request_id: requestId, ...(body === undefined ? {} : { response: body }) } })
  const no = (error: string) => emit({ type: "control_response", response: { subtype: "error", request_id: requestId, error } })
  switch (request.subtype) {
    case "initialize":
      if (oldClaude) return no("Unsupported control request subtype: initialize")
      return ok({ commands: COMMANDS, output_style: "default", available_output_styles: ["default", "Concise"], models: MODELS, current_permission_mode: permissionMode, session_state: streaming ? "running" : "idle" })
    case "interrupt":
      ok({ still_queued: [] })
      return interrupt()
    case "set_permission_mode":
      if (typeof request.mode !== "string") return no("set_permission_mode needs a mode")
      permissionMode = request.mode
      ok({ mode: permissionMode })
      return emit({ type: "system", subtype: "status", status: null, permissionMode, uuid: uuid(), session_id: sessionId })
    case "set_model":
      if (!MODELS.some(candidate => candidate.value === request.model || candidate.resolvedModel === request.model)) return no(`Model '${String(request.model)}' not found`)
      model = String(request.model)
      return ok()
    default:
      return no(`Unsupported control request subtype: ${String(request.subtype)}`)
  }
}

emit({ type: "active_goal", value: null, uuid: uuid(), session_id: sessionId })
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
