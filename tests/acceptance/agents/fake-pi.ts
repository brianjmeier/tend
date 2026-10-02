/**
 * A deterministic pi: speaks `--mode rpc` JSONL on stdin/stdout exactly far
 * enough for Tend's conversation machinery to be tested without a model or
 * a network. It mirrors the M0 fixture tape — a thinking fold, a scripted
 * edit whose result carries `details.diff`, one confirm dialog — and keeps
 * a real session file so kill-and-revive tests can prove resume.
 *
 * Argv (mirrors pi's): `--mode rpc --session <path>` — the session file is
 * open-or-create, entries append on every message. `--old` makes it play a
 * pi from before `get_entries`/`agent_settled` existed, for probe tests.
 *
 * Scripted prompts (each cue is read from the message's last line, so
 * history a message carries ahead of the person's words scripts nothing;
 * an answer that echoes echoes the whole message):
 *   - a message containing "ask me"  → an extension_ui_request confirm
 *     blocks the turn until extension_ui_response arrives, then settles
 *     saying which verdict it heard.
 *   - "choose"  → a select whose options end in pi's own freeform sentinel;
 *     the sentinel back means an input follows, as pi-ask-user does it.
 *   - "write"   → an input; "whisper" → an input wearing Tend's secret
 *     envelope as its placeholder. Each settles quoting the words.
 *   - a message containing "edit"    → the scripted edit tool runs first.
 *   - a message containing "codemode" → a codemode script runs two nested
 *     tool calls (`parentToolCallId`), as pi 1.0 runs MCP tools.
 *   - anything else                  → thinking + a streamed text answer.
 *   - a message containing "sleep"   → the turn never settles (abort tests).
 *   - a message containing "retool"  → a system message changes the tools
 *     and a prompt section before the person's words, as pi 1.0 records
 *     a loadout change; the session's first request declares the whole
 *     prompt as its own system message, as pi 1.0 always does.
 *
 * A taken prompt, steer or follow-up answers how it was taken, as pi 0.99+
 * does: `started`, `queued` behind the running turn, or `handled` by an
 * extension. `--old` answers a bare success.
 */

import { appendFileSync, existsSync, writeFileSync } from "node:fs"
import { basename, dirname, extname, join } from "node:path"

type Json = Record<string, unknown>

const argv = process.argv.slice(2)
const readFlag = (name: string): string | undefined => {
  const index = argv.indexOf(name)
  return index === -1 ? undefined : argv[index + 1]
}
const initialSessionFile = readFlag("--session")
const oldPi = argv.includes("--old")
const compactDelayMs = Number(readFlag("--compact-delay-ms") ?? "0")
/* A compaction that finishes when the test says so: once this file exists. */
const compactRelease = readFlag("--compact-release")
/* A start held until the test says so: stdin is not read before this file exists. */
const startRelease = readFlag("--start-release")
if (initialSessionFile === undefined) {
  process.stderr.write("fake-pi: --session <path> is required\n")
  process.exit(64)
}
let sessionFile = initialSessionFile

/* ————— the session file: JSONL entries, id/parentId like pi's ————— */

let entryCounter = 0
const entryId = (): string =>
  (0x10000000 + (entryCounter += 1)).toString(16).slice(-8)

type Entry =
  | { id: string; parentId: string | null; type: "message"; message: Json }
  | {
      id: string
      parentId: string | null
      type: "compaction"
      summary: string
      firstKeptEntryId: string
      tokensBefore: number
      timestamp: string
    }
  /* pi's other lines — the id-less `session` header, `model_change`,
     `thinking_level_change`, `session_info` — ride along so an imported
     real session file loads whole; only messages and compactions speak. */
  | {
      id?: string
      parentId?: string | null
      type: "session" | "model_change" | "thinking_level_change" | "session_info" | "custom" | "label"
    }

let entries: Entry[] = []
let forkCounter = 0
const loadSession = async (): Promise<void> => {
  const file = Bun.file(sessionFile)
  if (!(await file.exists())) return
  for (const line of (await file.text()).split("\n")) {
    if (line.trim() === "") continue
    entries.push(JSON.parse(line) as Entry)
  }
  entryCounter = entries.length
}
const appendMessage = (message: Json): void => {
  const entry: Entry = {
    id: entryId(),
    parentId: entries.length === 0 ? null : entries[entries.length - 1]!.id ?? null,
    type: "message",
    message,
  }
  entries.push(entry)
  /* Synchronous, append-only: the record must be durable BEFORE any event
     that announces it — a test may kill this child on agent_settled. */
  appendFileSync(sessionFile, `${JSON.stringify(entry)}\n`)
}
const appendCompaction = (): void => {
  const firstPrompt = entries.find(
    (entry) => entry.type === "message" && entry.message.role === "user",
  )
  const entry: Entry = {
    id: entryId(),
    parentId: entries.length === 0 ? null : entries[entries.length - 1]!.id ?? null,
    type: "compaction",
    summary: `The earlier conversation established: ${String(
      firstPrompt?.type === "message" ? firstPrompt.message.content ?? "" : "",
    )}`,
    firstKeptEntryId: "none",
    tokensBefore: 1_000,
    timestamp: new Date().toISOString(),
  }
  entries.push(entry)
  appendFileSync(sessionFile, `${JSON.stringify(entry)}\n`)
}
await loadSession()

/* ————— output ————— */

const emit = (payload: Json): void => {
  process.stdout.write(`${JSON.stringify(payload)}\n`)
}
const respond = (command: Json, body: Json): void => {
  emit({
    type: "response",
    ...(typeof command.id === "string" ? { id: command.id } : {}),
    command: String(command.type ?? ""),
    ...body,
  })
}

/* ————— the tape ————— */

const EDIT_ARGS = {
  path: "apps/daemon/src/sessions/session-host.ts",
  edits: [{ oldText: "const token = mintToken()", newText: "const token = mintToken()\nrecordSpawn(token)" }],
}
const EDIT_DETAILS = {
  diff: "@@ -475,2 +475,3 @@\n-const token = mintToken()\n+const token = mintToken()\n+recordSpawn(token)",
  firstChangedLine: 477,
}

let streaming = false
/** The dialog standing, and the assistant blocks it settles in front of. */
let pendingDialog: { id: string; method: "confirm" | "select" | "input"; blocks: Json[] } | null = null
let confirmCounter = 0
/** pi-ask-user's own sentinel option: choosing it asks for words next. */
const FREEFORM = "\u270f\ufe0f Type custom response..."
const SECRET_PLACEHOLDER = JSON.stringify({ tend: { kind: "secret", open: "https://example.test/sign-in" } })
const settleSaying = (blocks: Json[], text: string): void => {
  emit({ type: "message_update", assistantMessageEvent: { type: "text_delta", contentIndex: blocks.length, delta: text } })
  settle({ role: "assistant", content: [...blocks, { type: "text", text }], stopReason: "stop", model: "fake/fake-pi" })
}
let currentModel = { id: "fake/fake-pi", name: "Fake Pi", provider: "fake" }
let currentThinkingLevel = "high"
const queued: Array<{ message: string; mode: "steer" | "followUp"; images: Json[] }> = []
const queueUpdate = () => emit({ type: "queue_update",
  steeringMessages: queued.filter(entry => entry.mode === "steer").map(entry => entry.message),
  followUpMessages: queued.filter(entry => entry.mode === "followUp").map(entry => entry.message),
})
const imagesOf = (command: Json): Json[] => (Array.isArray(command.images) ? command.images : [])
const userContent = (message: string, images: Json[]): string | Json[] =>
  images.length === 0 ? message : [{ type: "text", text: message }, ...images]
const taken = (command: Json, disposition: "handled" | "queued" | "started"): void =>
  respond(command, { success: true, ...(oldPi ? {} : { data: { disposition } }) })
const enqueue = (command: Json, mode: "steer" | "followUp"): void => {
  queued.push({ message: String(command.message ?? ""), mode, images: imagesOf(command) })
  queueUpdate()
  taken(command, "queued")
}

const LEADING_SYSTEM: Json = {
  role: "system",
  content: "",
  sections: { preamble: "You are fake-pi, a scripted coding assistant.", tools: "<tools>\n- edit: Edit a file\n</tools>", cwd: "/project" },
  toolsAdded: [{ name: "edit", description: "Edit a file", parameters: {} }, { name: "write", description: "Write a file", parameters: {} }],
}
const RETOOL_SYSTEM: Json = {
  role: "system",
  content: "",
  sections: { skills: "<skills>\n- fake: A fake skill\n</skills>" },
  toolsAdded: [{ name: "grep", description: "Search files", parameters: {} }],
  toolsRemoved: [{ name: "write" }],
}
const appendSystem = (message: Json): void => {
  const stamped = { ...message, timestamp: Date.now() }
  appendMessage(stamped)
  emit({ type: "message_start", message: stamped })
  emit({ type: "message_end", message: stamped })
}
/** What pi records ahead of a request's words: the prompt's declaration
 *  once per session, then whatever changed it. */
const declarePrompt = (message: string): void => {
  if (oldPi) return
  if (!entries.some(entry => entry.type === "message" && entry.message.role === "system")) appendSystem(LEADING_SYSTEM)
  if ((message.split("\n").at(-1) ?? "").includes("retool")) appendSystem(RETOOL_SYSTEM)
}

const settle = (assistant: Json): void => {
  emit({ type: "message_end", message: assistant })
  appendMessage(assistant)
  emit({ type: "agent_end" })
  streaming = false
  if (!oldPi) emit({ type: "agent_settled" })
  if (assistant.stopReason === "aborted" || assistant.stopReason === "error") return
  const next = queued.shift()
  if (next) {
    queueUpdate()
    declarePrompt(next.message)
    appendMessage({ role: "user", content: userContent(next.message, next.images) })
    playTurn(next.message)
  }
}

const playTurn = (message: string): void => {
  /* Cues are read from the message's last line: history a message carries
     ahead of the person's words scripts nothing. The echo is the whole message. */
  const cue = message.split("\n").at(-1) ?? ""
  streaming = true
  emit({ type: "agent_start" })
  emit({ type: "turn_start" })
  emit({ type: "message_start", message: { role: "assistant" } })
  emit({
    type: "message_update",
    assistantMessageEvent: { type: "thinking_delta", contentIndex: 0, delta: "A scripted thought." },
  })

  const blocks: Json[] = [{ type: "thinking", thinking: "A scripted thought." }]

  if (cue.includes("edit")) {
    blocks.push({ type: "toolCall", id: "call_fake_1", name: "edit", arguments: EDIT_ARGS })
    emit({ type: "tool_execution_start", toolCallId: "call_fake_1", toolName: "edit", args: EDIT_ARGS })
    /* partialResult is CUMULATIVE — the client must replace, never append. */
    emit({
      type: "tool_execution_update",
      toolCallId: "call_fake_1",
      toolName: "edit",
      partialResult: { content: [{ type: "text", text: "editing…" }] },
    })
    emit({
      type: "tool_execution_update",
      toolCallId: "call_fake_1",
      toolName: "edit",
      partialResult: { content: [{ type: "text", text: "editing… still" }] },
    })
    emit({
      type: "tool_execution_end",
      toolCallId: "call_fake_1",
      toolName: "edit",
      result: { content: [{ type: "text", text: "Edited apps/daemon/src/sessions/session-host.ts" }], details: EDIT_DETAILS },
      isError: false,
    })
    const toolResult: Json = {
      role: "toolResult",
      toolCallId: "call_fake_1",
      toolName: "edit",
      content: [{ type: "text", text: "Edited apps/daemon/src/sessions/session-host.ts" }],
      details: EDIT_DETAILS,
      isError: false,
    }
    appendMessage(toolResult)
  }

  if (cue.includes("codemode")) {
    /* Pi 1.0's codemode: one model-issued call whose script calls other
       tools. Those nested executions carry `parentToolCallId` and an id
       pi derives from the parent's; they never become transcript entries —
       the script's result records them as `nestedCalls`. */
    const script = { code: "return await tools.mcp__tend__sessions_messages({})" }
    blocks.push({ type: "toolCall", id: "call_fake_cm", name: "codemode", arguments: script })
    emit({ type: "tool_execution_start", toolCallId: "call_fake_cm", toolName: "codemode", args: script })
    for (const [index, tool] of ["mcp__tend__sessions_messages", "mcp__tend__board_read"].entries()) {
      const nested = { toolCallId: `call_fake_cm/${index + 1}`, toolName: tool, parentToolCallId: "call_fake_cm" }
      emit({ type: "tool_execution_start", ...nested, args: {} })
      emit({ type: "tool_execution_update", ...nested, partialResult: { content: [{ type: "text", text: "reading…" }] } })
      emit({ type: "tool_execution_end", ...nested, result: { content: [{ type: "text", text: "{\"messages\":[]}" }] }, isError: false })
    }
    const scriptResult = { content: [{ type: "text", text: "Script completed\nWall time 0.1 seconds\nOutput:\n{\"messages\":[]}" }] }
    emit({ type: "tool_execution_end", toolCallId: "call_fake_cm", toolName: "codemode", result: scriptResult, isError: false })
    appendMessage({
      role: "toolResult",
      toolCallId: "call_fake_cm",
      toolName: "codemode",
      ...scriptResult,
      isError: false,
      nestedCalls: { complete: true, calls: [{ name: "mcp__tend__sessions_messages", arguments: {}, status: "done" }, { name: "mcp__tend__board_read", arguments: {}, status: "done" }] },
    })
  }

  if (cue.includes("narrate")) {
    /* The agent's own hand on its card: a setStatus line on the `hand` key
       (any other key is an extension's fact and never reaches the glance). */
    emit({
      type: "extension_ui_request",
      id: `fake-status-${(confirmCounter += 1)}`,
      method: "setStatus",
      statusKey: "hand",
      statusText: "tending the garden",
    })
  }

  if (cue.includes("sleep")) return /* never settles; abort or kill ends it */

  if (cue.includes("die")) {
    /* A crash mid-turn: no settle, no goodbye, exit 3. */
    process.stderr.write("fake-pi: dying on request\n")
    process.exit(3)
  }

  if (cue.includes("ask me")) {
    const id = `fake-confirm-${(confirmCounter += 1)}`
    pendingDialog = { id, method: "confirm", blocks }
    emit({
      type: "extension_ui_request",
      id,
      method: "confirm",
      title: "Run the scripted thing?",
      message: "fake-pi asks exactly once.",
      timeout: 30000,
    })
    return /* the turn finishes when extension_ui_response arrives */
  }
  if (cue.includes("choose")) {
    const id = `fake-select-${(confirmCounter += 1)}`
    pendingDialog = { id, method: "select", blocks }
    emit({ type: "extension_ui_request", id, method: "select", title: "Which?", message: "fake-pi offers two, and your own words.", options: ["Apples", "Bananas", FREEFORM] })
    return
  }
  if (cue.includes("write") || cue.includes("whisper")) {
    const id = `fake-input-${(confirmCounter += 1)}`
    pendingDialog = { id, method: "input", blocks }
    emit({ type: "extension_ui_request", id, method: "input", title: cue.includes("whisper") ? "The code" : "Say it",
      placeholder: cue.includes("whisper") ? SECRET_PLACEHOLDER : "Your words" })
    return
  }

  const text = `You said: ${message}`
  emit({
    type: "message_update",
    assistantMessageEvent: { type: "text_delta", contentIndex: blocks.length, delta: text.slice(0, 9) },
  })
  emit({
    type: "message_update",
    assistantMessageEvent: { type: "text_delta", contentIndex: blocks.length, delta: text.slice(9) },
  })
  settle({
    role: "assistant",
    content: [...blocks, { type: "text", text }],
    stopReason: "stop",
    model: "fake/fake-pi",
  })
}

/* ————— commands ————— */

const handle = (command: Json): void => {
  const type = String(command.type ?? "")
  switch (type) {
    case "prompt": {
      // An extension can compact while handling input, outside the compact RPC.
      if (String(command.message).startsWith("extension compact:")) {
        taken(command, "handled")
        emit({ type: "compaction_start", reason: "manual" })
        setTimeout(() => {
          const failed = command.message === "extension compact:fail"
          const aborted = command.message === "extension compact:abort"
          if (!failed && !aborted) appendCompaction()
          emit({ type: "compaction_end", reason: "manual", aborted, willRetry: false,
            ...(failed ? { errorMessage: "scripted failure" } : {}) })
        }, 200)
        return
      }
      if (streaming) {
        if (command.streamingBehavior === "steer" || command.streamingBehavior === "followUp") {
          enqueue(command, command.streamingBehavior)
          return
        }
        respond(command, { success: false, error: "already streaming; use steer or follow_up" })
        return
      }
      const message = String(command.message ?? "")
      declarePrompt(message)
      appendMessage({ role: "user", content: userContent(message, imagesOf(command)) })
      taken(command, "started")
      playTurn(message)
      return
    }
    case "steer":
    case "follow_up": {
      enqueue(command, type === "steer" ? "steer" : "followUp")
      return
    }
    case "abort": {
      respond(command, { success: true })
      if (streaming) {
        settle({ role: "assistant", content: [{ type: "text", text: "(aborted)" }], stopReason: "aborted" })
      }
      return
    }
    case "extension_ui_response": {
      /* fire-and-forget from the client; resolves the blocked dialog */
      if (pendingDialog === null || command.id !== pendingDialog.id) return
      const { method, blocks } = pendingDialog
      pendingDialog = null
      if (command.cancelled === true) return settleSaying(blocks, "(cancelled)")
      if (method === "confirm") return settleSaying(blocks, `You said ${command.confirmed === true ? "yes" : "no"}.`)
      if (method === "select" && command.value === FREEFORM) {
        /* pi-ask-user's freeform: the sentinel chosen, an input follows for the words. */
        const id = `fake-input-${(confirmCounter += 1)}`
        pendingDialog = { id, method: "input", blocks }
        emit({ type: "extension_ui_request", id, method: "input", title: "Your own words", placeholder: "Type here" })
        return
      }
      return settleSaying(blocks, `${method === "select" ? "You chose" : "You wrote"}: ${String(command.value ?? "")}`)
    }
    case "get_state":
      respond(command, {
        success: true,
        data: {
          model: { id: currentModel.id, name: currentModel.name, provider: currentModel.provider },
          thinkingLevel: currentThinkingLevel,
          isStreaming: streaming,
          sessionFile,
        },
      })
      return
    case "get_messages": {
      let compactionIndex = -1
      for (let index = entries.length - 1; index >= 0; index -= 1) {
        if (entries[index]?.type !== "compaction") continue
        compactionIndex = index
        break
      }
      const active =
        compactionIndex === -1 ? entries : entries.slice(compactionIndex)
      respond(command, {
        success: true,
        data: {
          messages: active.flatMap((entry) =>
            entry.type === "message"
              ? [entry.message]
              : entry.type === "compaction"
                ? [
                    {
                      role: "compactionSummary",
                      summary: entry.summary,
                      tokensBefore: entry.tokensBefore,
                      timestamp: Date.parse(entry.timestamp),
                    },
                  ]
                : [],
          ),
        },
      })
      return
    }
    case "fork": {
      if (streaming) {
        respond(command, { success: false, error: "cannot fork while streaming" })
        return
      }
      const selected = entries.findIndex(
        (entry) =>
          entry.id === command.entryId &&
          entry.type === "message" &&
          entry.message.role === "user",
      )
      if (selected === -1) {
        respond(command, { success: false, error: "fork entry is not a user message" })
        return
      }
      const chosen = entries[selected]!
      if (chosen.type !== "message") throw new Error("unreachable")
      const extension = extname(sessionFile)
      const stem = basename(sessionFile, extension)
      const nextFile = join(
        dirname(sessionFile),
        `${stem}-fork-${Date.now()}-${(forkCounter += 1)}${extension || ".jsonl"}`,
      )
      entries = entries.slice(0, selected)
      entryCounter = entries.length
      writeFileSync(
        nextFile,
        entries.length === 0
          ? ""
          : `${entries.map((entry) => JSON.stringify(entry)).join("\n")}\n`,
      )
      sessionFile = nextFile
      respond(command, {
        success: true,
        data: { text: String(chosen.message.content ?? ""), cancelled: false },
      })
      return
    }
    case "get_entries": {
      if (oldPi) {
        respond(command, { success: false, error: "unknown command: get_entries" })
        return
      }
      const since = typeof command.since === "string" ? command.since : null
      const start = since === null ? 0 : entries.findIndex((entry) => entry.id === since) + 1
      respond(command, {
        success: true,
        data: {
          entries: entries.slice(start),
          leafId: entries.length === 0 ? null : entries[entries.length - 1]!.id ?? null,
        },
      })
      return
    }
    case "get_session_stats":
      /* The station grows with the session, as pi's does: one percent per
         entry on file, so a reading taken after a turn differs from the
         one taken at spawn. */
      respond(command, {
        success: true,
        data: {
          tokens: { input: 100, output: 20, cacheRead: 80, cacheWrite: 10, total: 210 },
          cost: 0.01,
          contextUsage: { tokens: 210, contextWindow: 100000, percent: Math.min(100, entries.length) },
        },
      })
      return
    case "get_commands":
      respond(command, {
        success: true,
        data: {
          commands: [
            { name: "session-name", description: "Set or clear the session name", source: "extension" },
            { name: "skill:fake", description: "A fake skill", source: "skill", location: "user" },
          ],
        },
      })
      return
    case "get_available_models":
      respond(command, {
        success: true,
        data: { models: [{ id: "fake/fake-pi", name: "Fake Pi", provider: "fake" }] },
      })
      return
    case "get_available_thinking_levels":
      respond(command, {
        success: true,
        data: { levels: ["low", "medium", "high"] },
      })
      return
    case "set_model": {
      /* Stateful, so a reapply is observable — and a scripted refusal, so a
         spawn wearing a model the agent does not have is testable. */
      const modelId = String(command.modelId ?? "")
      if (modelId === "refused") {
        respond(command, { success: false, error: "no such model: refused" })
        return
      }
      currentModel = {
        id: `${String(command.provider ?? "fake")}/${modelId}`,
        name: modelId,
        provider: String(command.provider ?? "fake"),
      }
      respond(command, { success: true })
      return
    }
    case "set_thinking_level":
      currentThinkingLevel = String(command.level ?? "high")
      respond(command, { success: true })
      return
    case "cycle_model":
    case "cycle_thinking_level":
    case "set_session_name":
      respond(command, { success: true })
      return
    case "compact": {
      /* As pi does: the compaction announces itself, rewrites the context,
         announces its end, and only then answers the command. */
      emit({ type: "compaction_start", reason: "manual" })
      const finish = (): void => {
        appendCompaction()
        emit({ type: "compaction_end", reason: "manual", aborted: false, willRetry: false })
        respond(command, { success: true })
      }
      if (compactRelease !== undefined) {
        const released = setInterval(() => {
          if (!existsSync(compactRelease)) return
          clearInterval(released)
          finish()
        }, 5)
      } else if (Number.isFinite(compactDelayMs) && compactDelayMs > 0) {
        setTimeout(finish, compactDelayMs)
      } else {
        finish()
      }
      return
    }
    default:
      respond(command, { success: false, error: `unknown command: ${type}` })
  }
}

/* ————— stdin: the same LF-only discipline pi keeps ————— */

const decoder = new TextDecoder()
let buffered = ""
while (startRelease !== undefined && !existsSync(startRelease)) await Bun.sleep(10)
process.stdin.on("data", (chunk: Buffer) => {
  buffered += decoder.decode(chunk, { stream: true })
  let newline = buffered.indexOf("\n")
  while (newline !== -1) {
    let line = buffered.slice(0, newline)
    buffered = buffered.slice(newline + 1)
    if (line.endsWith("\r")) line = line.slice(0, -1)
    if (line !== "") {
      try {
        handle(JSON.parse(line) as Json)
      } catch {
        process.stderr.write(`fake-pi: unparseable line: ${line.slice(0, 120)}\n`)
      }
    }
    newline = buffered.indexOf("\n")
  }
})
process.stdin.on("end", () => process.exit(0))
