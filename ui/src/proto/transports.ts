/**
 * Two transports behind one interface: the real bridge (fetch + NDJSON over
 * the Vite proxy) and a scripted fixture tape for design iteration without
 * spending a model call. `?fixture` on the page picks the tape.
 */

import type { BridgeLine, BridgeState, ChatTransport, Json } from "./protocol"

/* ————— the real bridge ————— */

export const createBridgeTransport = (): ChatTransport => ({
  subscribe: (onLine, onClosed) => {
    let cancelled = false
    let reader: ReadableStreamDefaultReader<Uint8Array> | undefined
    void (async () => {
      try {
        const response = await fetch("/proto/stream")
        if (!response.ok || response.body === null) throw new Error(`${response.status}`)
        reader = response.body.getReader()
        const decoder = new TextDecoder()
        let buffered = ""
        for (;;) {
          const { done, value } = await reader.read()
          if (done || cancelled) break
          buffered += decoder.decode(value, { stream: true })
          let newline = buffered.indexOf("\n")
          while (newline !== -1) {
            const line = buffered.slice(0, newline)
            buffered = buffered.slice(newline + 1)
            if (line.trim() !== "") onLine(JSON.parse(line) as BridgeLine)
            newline = buffered.indexOf("\n")
          }
        }
      } catch {
        /* fall through to closed */
      }
      if (!cancelled) onClosed()
    })()
    return () => {
      cancelled = true
      void reader?.cancel().catch(() => {})
    }
  },
  command: async (command) => {
    const response = await fetch("/proto/command", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(command),
    })
    return (await response.json()) as Json
  },
})

/* ————— the fixture tape ————— */

const fixtureState = (overrides: Partial<BridgeState>): BridgeState => ({
  revision: 1,
  status: "idle",
  model: { id: "fixture/kimi-k3", name: "Kimi K3 (fixture)" },
  thinkingLevel: "high",
  messages: [],
  queue: { steering: [], followUp: [] },
  pendingRequests: [],
  statusLines: {},
  widgets: {},
  stats: null,
  sessionFile: "~/.local/state/tend-chat-proto/fixture.jsonl",
  exit: null,
  ...overrides,
})

const FIXTURE_STATS = {
  tokens: { input: 48200, output: 9100, cacheRead: 41100, cacheWrite: 4800, total: 103200 },
  cost: 0.42,
  contextUsage: { tokens: 61300, contextWindow: 1048576, percent: 6 },
}

const FIXTURE_ANSWER = [
  "Here's what I found in the **spawn path** — three layers deep:",
  "",
  "1. The context authors a `Launch` — plain argv, no flags",
  "2. `session-host.ts` lays the credential sandwich over it",
  "3. The shim rewrites `pi` to carry the extension",
  "",
  "The interesting part is the shim's refusal to run bare:",
  "",
  "```sh",
  'if [ "${TEND_PI_PARENT_PATH-}" = "" ]; then',
  "  exit 126",
  "fi",
  "```",
  "",
  "So a *copied* command line dies rather than impersonating a session. Want me to trace the revive path too?",
].join("\n")

const FIXTURE_EDIT_ARGS = {
  path: "tend/src/session-host.ts",
  edits: [
    {
      oldText: "const token = mintToken()",
      newText: "const token = mintToken()\nrecordSpawn(token)",
    },
  ],
}

const FIXTURE_EDIT_DETAILS = {
  diff: [
    "@@ -475,4 +475,5 @@",
    " const withCredential = (launch, token) => ({",
    "   ...launch,",
    "-const token = mintToken()",
    "+const token = mintToken()",
    "+recordSpawn(token)",
    "   env: { ...launch.env },",
  ].join("\n"),
  firstChangedLine: 477,
}

const FIXTURE_COMMANDS = [
  { name: "session-name", description: "Set or clear the session name", source: "extension" },
  { name: "review", description: "Staff-engineer review of the working tree", source: "prompt", location: "user" },
  { name: "fix-tests", description: "Fix failing tests, smallest change first", source: "prompt", location: "project" },
  { name: "skill:agent-browser", description: "Drive a browser for QA and screenshots", source: "skill", location: "user" },
  { name: "skill:brave-search", description: "Web search via Brave API", source: "skill", location: "user" },
  { name: "skill:pdf-extract", description: "Pull tables and text out of PDFs", source: "skill", location: "user" },
]

const FIXTURE_MESSAGES: BridgeState["messages"] = [
  { role: "user", content: "How does a session actually get spawned?" },
  {
    role: "assistant",
    content: [
      { type: "thinking", thinking: "The user wants the spawn path. I read three files — session-host, the shim source, terminals." },
      { type: "toolCall", id: "call_fix_1", name: "read", arguments: { path: "tend/src/session-host.ts" } },
      { type: "toolCall", id: "call_fix_2", name: "bash", arguments: { command: "grep -rn TEND_PI_PARENT_PATH src/" } },
      { type: "toolCall", id: "call_fix_3", name: "edit", arguments: FIXTURE_EDIT_ARGS },
      { type: "text", text: FIXTURE_ANSWER },
    ],
    stopReason: "stop",
    model: "fixture/kimi-k3",
  },
  {
    role: "toolResult",
    toolCallId: "call_fix_1",
    toolName: "read",
    content: [{ type: "text", text: "const withCredential = (launch, token) => ({ ... })" }],
    isError: false,
  },
  {
    role: "toolResult",
    toolCallId: "call_fix_2",
    toolName: "bash",
    content: [{ type: "text", text: "src/program-adapters/source.ts:21\nsrc/program-adapters/source.ts:26\nsrc/program-adapters/source.ts:29" }],
    isError: false,
  },
  {
    role: "toolResult",
    toolCallId: "call_fix_3",
    toolName: "edit",
    content: [{ type: "text", text: "Edited tend/src/session-host.ts" }],
    details: FIXTURE_EDIT_DETAILS,
    isError: false,
  },
]

export const createFixtureTransport = (): ChatTransport => {
  let emit: ((line: BridgeLine) => void) | null = null
  let timer = 0
  const timers = new Set<ReturnType<typeof setTimeout>>()
  const later = (ms: number, run: () => void): void => {
    const handle = setTimeout(run, ms)
    timers.add(handle)
  }
  const event = (payload: Json, at: number): void => {
    later(at, () => emit?.({ type: "event", revision: 0, event: payload }))
  }

  const playAnswer = (start: number): number => {
    let at = start
    event({ type: "agent_start" }, at)
    event({ type: "message_start", message: { role: "assistant" } }, (at += 200))
    event(
      {
        type: "message_update",
        assistantMessageEvent: { type: "thinking_start", contentIndex: 0 },
      },
      (at += 150),
    )
    for (const chunk of ["The user wants the spawn path. ", "I read three files — ", "session-host, the shim source, terminals."]) {
      event(
        {
          type: "message_update",
          assistantMessageEvent: { type: "thinking_delta", contentIndex: 0, delta: chunk },
        },
        (at += 220),
      )
    }
    event(
      { type: "message_update", assistantMessageEvent: { type: "thinking_end", contentIndex: 0 } },
      (at += 200),
    )
    /* a tool call streams while the answer waits */
    event(
      {
        type: "tool_execution_start",
        toolCallId: "call_fix_1",
        toolName: "read",
        args: { path: "tend/src/session-host.ts" },
      },
      (at += 300),
    )
    event(
      {
        type: "tool_execution_end",
        toolCallId: "call_fix_1",
        toolName: "read",
        result: { content: [{ type: "text", text: "const withCredential = (launch, token) => ({ ... })" }] },
        isError: false,
      },
      (at += 900),
    )
    event(
      {
        type: "tool_execution_start",
        toolCallId: "call_fix_2",
        toolName: "bash",
        args: { command: "grep -rn TEND_PI_PARENT_PATH src/" },
      },
      (at += 200),
    )
    for (let i = 1; i <= 3; i += 1) {
      event(
        {
          type: "tool_execution_update",
          toolCallId: "call_fix_2",
          toolName: "bash",
          partialResult: {
            content: [
              {
                type: "text",
                text: Array.from({ length: i }, (_, n) => `src/program-adapters/source.ts:${21 + n}: match`).join("\n"),
              },
            ],
          },
        },
        (at += 350),
      )
    }
    event(
      {
        type: "tool_execution_end",
        toolCallId: "call_fix_2",
        toolName: "bash",
        result: { content: [{ type: "text", text: "src/program-adapters/source.ts:21\nsrc/program-adapters/source.ts:26\nsrc/program-adapters/source.ts:29" }] },
        isError: false,
      },
      (at += 400),
    )
    event(
      {
        type: "tool_execution_start",
        toolCallId: "call_fix_3",
        toolName: "edit",
        args: FIXTURE_EDIT_ARGS,
      },
      (at += 250),
    )
    event(
      {
        type: "tool_execution_end",
        toolCallId: "call_fix_3",
        toolName: "edit",
        result: {
          content: [{ type: "text", text: "Edited tend/src/session-host.ts" }],
          details: FIXTURE_EDIT_DETAILS,
        },
        isError: false,
      },
      (at += 500),
    )
    /* stream the markdown, ~5 words at a time */
    const words = FIXTURE_ANSWER.split(/(?<=\s)/)
    event(
      { type: "message_update", assistantMessageEvent: { type: "text_start", contentIndex: 1 } },
      (at += 250),
    )
    for (let i = 0; i < words.length; i += 4) {
      event(
        {
          type: "message_update",
          assistantMessageEvent: {
            type: "text_delta",
            contentIndex: 1,
            delta: words.slice(i, i + 4).join(""),
          },
        },
        (at += 70),
      )
    }
    event(
      {
        type: "message_end",
        message: {
          role: "assistant",
          content: [
            { type: "thinking", thinking: "The user wants the spawn path. I read three files — session-host, the shim source, terminals." },
            { type: "toolCall", id: "call_fix_1", name: "read", arguments: { path: "tend/src/session-host.ts" } },
            { type: "toolCall", id: "call_fix_2", name: "bash", arguments: { command: "grep -rn TEND_PI_PARENT_PATH src/" } },
            { type: "toolCall", id: "call_fix_3", name: "edit", arguments: FIXTURE_EDIT_ARGS },
            { type: "text", text: FIXTURE_ANSWER },
          ],
          stopReason: "stop",
          model: "fixture/kimi-k3",
        },
      },
      (at += 300),
    )
    event({ type: "agent_settled" }, (at += 200))
    /* the settle reconcile: an authoritative snapshot follows */
    later((at += 100), () =>
      emit?.({
        type: "snapshot",
        state: fixtureState({
          status: "idle",
          messages: FIXTURE_MESSAGES,
          stats: FIXTURE_STATS,
          statusLines: { "workflow-profile": "watching the pile — 3 PRs quiet" },
        }),
      }),
    )
    /* then a permission ask arrives out of band */
    event(
      {
        type: "extension_ui_request",
        id: "fix-confirm-1",
        method: "confirm",
        title: "Run `git push --force-with-lease`?",
        message: "The branch has diverged from origin.",
        timeout: 30000,
      },
      (at += 2500),
    )
    later(at + 2500, () =>
      emit?.({
        type: "snapshot",
        state: fixtureState({
          status: "idle",
          messages: FIXTURE_MESSAGES,
          stats: FIXTURE_STATS,
          pendingRequests: [
            {
              id: "fix-confirm-1",
              method: "confirm",
              title: "Run `git push --force-with-lease`?",
              message: "The branch has diverged from origin.",
              timeout: 30000,
            },
          ],
        }),
      }),
    )
    return at
  }

  return {
    subscribe: (onLine) => {
      emit = onLine
      later(50, () => emit?.({ type: "hello" }))
      later(120, () => emit?.({ type: "snapshot", state: fixtureState({}) }))
      return () => {
        for (const handle of timers) clearTimeout(handle)
        emit = null
      }
    },
    command: async (command) => {
      if (command.type === "prompt") {
        timer = playAnswer(400)
        return { type: "response", command: "prompt", success: true }
      }
      if (command.type === "abort") {
        return { type: "response", command: "abort", success: true }
      }
      if (command.type === "get_available_models") {
        return {
          type: "response",
          command: "get_available_models",
          success: true,
          data: {
            models: [
              { id: "fixture/kimi-k3", name: "Kimi K3 (fixture)", provider: "fireworks" },
              { id: "gpt-5.6-terra", name: "GPT-5.6 Terra", provider: "openai" },
              { id: "gpt-5.4", name: "GPT-5.4", provider: "openai-codex" },
            ],
          },
        }
      }
      if (command.type === "set_model" || command.type === "cycle_model") {
        const name = command.type === "set_model" ? String(command.modelId) : "GPT-5.6 Terra"
        later(150, () =>
          emit?.({
            type: "snapshot",
            state: fixtureState({
              status: "idle",
              messages: FIXTURE_MESSAGES,
              stats: FIXTURE_STATS,
              model: { id: name, name, provider: String(command.provider ?? "fixture") },
            }),
          }),
        )
        return { type: "response", command: command.type, success: true }
      }
      if (command.type === "cycle_thinking_level" || command.type === "set_thinking_level") {
        const level = command.type === "set_thinking_level" ? String(command.level) : "xhigh"
        later(150, () =>
          emit?.({
            type: "snapshot",
            state: fixtureState({
              status: "idle",
              messages: FIXTURE_MESSAGES,
              stats: FIXTURE_STATS,
              thinkingLevel: level,
            }),
          }),
        )
        return { type: "response", command: command.type, success: true }
      }
      if (command.type === "get_commands") {
        return {
          type: "response",
          command: "get_commands",
          success: true,
          data: { commands: FIXTURE_COMMANDS },
        }
      }
      if (command.type === "extension_ui_response") {
        later(200, () =>
          emit?.({ type: "snapshot", state: fixtureState({ status: "idle", messages: FIXTURE_MESSAGES, stats: FIXTURE_STATS }) }),
        )
        return { ok: true }
      }
      void timer
      return { type: "response", success: true }
    },
  }
}
