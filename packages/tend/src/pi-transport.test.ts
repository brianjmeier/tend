
import { describe, expect, test } from "bun:test"
import { PI_CHATGPT_REFRESH_FAILED, PI_CHATGPT_TOKEN_EXPIRED, PI_CHATGPT_USAGE_LIMIT, PI_CHATGPT_USAGE_LIMIT_NO_RESET } from "./pi-transport.fixtures"
import { join } from "node:path"

import { pi } from "./agents"
import { FREEFORM_SENTINEL, itemOfMessage, PI_MEMO0, piTransport, plainStatusText, transcriptRowsOf, type PiMemo } from "./pi-transport"
import type { ChildTransport, ConversationEvent } from "./index"
import { secretAskPlaceholder } from "../../protocol/src/wire-vocabulary"
import { playFakeProgram } from "./test-support/play-fake-program"
import { LAST_REPLY_STATUS_KEY } from "../../protocol/src/provider-output-rate"
import { MODEL_LISTING_STATUS_KEY } from "../../protocol/src/model-listing"
import { CODE_MODE_RUNNING } from "../../protocol/src/code-mode-run"

const RUNNING = { codeMode: CODE_MODE_RUNNING }

const transport = piTransport()
const context = { commandId: "tend-cmd-1" }

const fold = (frames: readonly unknown[], memo: unknown = transport.memo0): { events: ConversationEvent[]; memo: unknown } =>
  frames.reduce<{ events: ConversationEvent[]; memo: unknown }>((folded, frame) => {
    const { events, memo: next } = transport.decode(frame, folded.memo)
    return { events: [...folded.events, ...events], memo: next }
  }, { events: [], memo })

const kinds = (events: readonly ConversationEvent[]): string[] => events.map(event => event.kind)


const EDIT_ARGS = {
  path: "apps/daemon/src/sessions/session-host.ts",
  edits: [{ oldText: "const token = mintToken()", newText: "const token = mintToken()\nrecordSpawn(token)" }],
}
const EDIT_DETAILS = {
  diff: "@@ -475,2 +475,3 @@\n-const token = mintToken()\n+const token = mintToken()\n+recordSpawn(token)",
  firstChangedLine: 477,
}
const EDIT_RESULT = { content: [{ type: "text", text: "Edited apps/daemon/src/sessions/session-host.ts" }], details: EDIT_DETAILS }

const editTurn = [
  { type: "response", id: "tend-cmd-1", command: "prompt", success: true },
  { type: "agent_start" },
  { type: "turn_start" },
  { type: "message_start", message: { role: "assistant" } },
  { type: "message_update", assistantMessageEvent: { type: "thinking_delta", contentIndex: 0, delta: "A scripted thought." } },
  { type: "tool_execution_start", toolCallId: "call_fake_1", toolName: "edit", args: EDIT_ARGS },
  { type: "tool_execution_update", toolCallId: "call_fake_1", toolName: "edit", partialResult: { content: [{ type: "text", text: "editing…" }] } },
  { type: "tool_execution_update", toolCallId: "call_fake_1", toolName: "edit", partialResult: { content: [{ type: "text", text: "editing… still" }] } },
  { type: "tool_execution_end", toolCallId: "call_fake_1", toolName: "edit", result: EDIT_RESULT, isError: false },
  { type: "message_update", assistantMessageEvent: { type: "text_delta", contentIndex: 2, delta: "You said:" } },
  { type: "message_update", assistantMessageEvent: { type: "text_delta", contentIndex: 2, delta: " make an edit" } },
  {
    type: "message_end",
    message: {
      role: "assistant",
      content: [
        { type: "thinking", thinking: "A scripted thought." },
        { type: "toolCall", id: "call_fake_1", name: "edit", arguments: EDIT_ARGS },
        { type: "text", text: "You said: make an edit" },
      ],
      stopReason: "stop",
      model: "fake/fake-pi",
    },
  },
  { type: "agent_end" },
  { type: "agent_settled" },
]

describe("decode folds the fake-pi tape into Tend's events", () => {
  test("tool arguments paint as Pi writes them, and the final call replaces its preview on the same part", () => {
    const update = (type: string, args: unknown) => ({ type: "message_update", assistantMessageEvent: { type, contentIndex: 2, partial: { content: [{ type: "text", text: "Reading" }, { type: "thinking", thinking: "hm" }, { type: "toolCall", id: "cm", name: "codemode", arguments: args }] } } })
    const first = fold([update("toolcall_start", {}), update("toolcall_delta", { code: "const a =" })])
    expect(first.events.filter(event => event.kind === "delta")).toEqual([
      { kind: "delta", delta: { part: 2, op: "open", body: { kind: "tool", callId: "cm", name: "codemode", input: {}, inputCompleteness: "preview", state: "running", detail: RUNNING } } },
      { kind: "delta", delta: { part: 2, op: "open", body: { kind: "tool", callId: "cm", name: "codemode", input: { code: "const a =" }, inputCompleteness: "preview", state: "running", detail: RUNNING } } },
    ])
    const final = fold([{ type: "message_update", assistantMessageEvent: { type: "toolcall_end", contentIndex: 2, toolCall: { id: "cm", name: "codemode", arguments: { code: "const a = 1;" } } } }], first.memo)
    expect(final.events).toEqual([{ kind: "delta", delta: { part: 2, op: "open", body: { kind: "tool", callId: "cm", name: "codemode", input: { code: "const a = 1;" }, state: "running", detail: RUNNING } } }])
    expect((final.memo as PiMemo).tools).toEqual([{ callId: "cm", name: "codemode", part: 2, input: { code: "const a = 1;" } }])
    expect(fold([{ type: "tool_execution_start", toolCallId: "cm", toolName: "codemode", args: { code: "const a = 1;" } }], final.memo).events).toEqual([])
  })

  test("a turn with a tool: status, paint by part, the whole item, then idle and settled", () => {
    const { events, memo } = fold(editTurn)
    expect(kinds(events)).toEqual([
      "accepted", "status",
      "delta", "delta",
      "delta",
      "delta", "delta",
      "delta",
      "delta", "delta", "delta",
      "item",
      "status", "settled",
    ])
    expect(events[0]).toEqual({ kind: "accepted", commandId: "tend-cmd-1" })
    expect(events[1]).toEqual({ kind: "status", status: "running" })
    expect(events.slice(2, 4)).toEqual([
      { kind: "delta", delta: { part: 0, op: "open", body: { kind: "thinking", text: "" } } },
      { kind: "delta", delta: { part: 0, op: "append", text: "A scripted thought." } },
    ])
    expect(events[4]).toEqual({ kind: "delta", delta: { part: 1, op: "open", body: { kind: "tool", callId: "call_fake_1", name: "edit", input: EDIT_ARGS, state: "running" } } })
    expect(events[6]).toEqual({ kind: "delta", delta: { part: 1, op: "open", body: { kind: "tool", callId: "call_fake_1", name: "edit", input: EDIT_ARGS, state: "running", output: "editing… still" } } })
    expect(events[7]).toEqual({ kind: "delta", delta: { part: 1, op: "close", body: {
      kind: "tool", callId: "call_fake_1", name: "edit", input: EDIT_ARGS, state: "done",
      output: "Edited apps/daemon/src/sessions/session-host.ts", detail: EDIT_DETAILS,
    } } })
    expect(events.slice(8, 11)).toEqual([
      { kind: "delta", delta: { part: 2, op: "open", body: { kind: "text", text: "" } } },
      { kind: "delta", delta: { part: 2, op: "append", text: "You said:" } },
      { kind: "delta", delta: { part: 2, op: "append", text: " make an edit" } },
    ])
    expect(events[11]).toEqual({ kind: "item", item: {
      role: "agent",
      parts: [
        { kind: "thinking", text: "A scripted thought." },
        { kind: "tool", callId: "call_fake_1", name: "edit", input: EDIT_ARGS, state: "done" },
        { kind: "text", text: "You said: make an edit" },
      ],
      detail: editTurn[11]!.message,
    } })
    expect(events.slice(12)).toEqual([{ kind: "status", status: "idle" }, { kind: "settled" }])
    expect(memo).toMatchObject({ status: "idle", tools: [], ended: {}, parts: {}, dialogs: {} })
  })

  test("the memo never holds what a tool said: a turn that reads megabytes weighs a few hundred bytes between frames", () => {
    const big = "x".repeat(120 * 1024)
    const reads = [1, 2, 3].flatMap(n => [
      { type: "tool_execution_start", toolCallId: `read_${String(n)}`, toolName: "read", args: { path: `/big/${String(n)}` } },
      { type: "tool_execution_update", toolCallId: `read_${String(n)}`, partialResult: { content: [{ type: "text", text: big.slice(0, 1024) }] } },
      { type: "tool_execution_end", toolCallId: `read_${String(n)}`, result: { content: [{ type: "text", text: big }], details: { bytes: big } }, isError: n === 3 },
    ])
    const { events, memo } = fold([{ type: "agent_start" }, { type: "message_start", message: { role: "assistant" } }, ...reads])
    const closes = events.filter(event => event.kind === "delta" && event.delta.op === "close")
    expect(closes).toHaveLength(3)
    expect(closes.map(event => ((event as Extract<ConversationEvent, { kind: "delta" }>).delta as { body: { output: string } }).body.output.length)).toEqual([big.length, big.length, big.length])
    expect(Buffer.byteLength(JSON.stringify(memo))).toBeLessThan(1024)
    expect((memo as PiMemo).ended).toEqual({ read_1: "done", read_2: "done", read_3: "failed" })
    const ended = transport.decode({ type: "message_end", message: { role: "assistant", content: [
      { type: "toolCall", id: "read_1", name: "read", arguments: { path: "/big/1" } },
      { type: "toolCall", id: "read_3", name: "read", arguments: { path: "/big/3" } },
      { type: "toolCall", id: "read_9", name: "read", arguments: { path: "/big/9" } },
    ] } }, memo)
    expect((ended.events[0] as Extract<ConversationEvent, { kind: "item" }>).item.parts.map(part => (part as { state: string }).state)).toEqual(["done", "failed", "running"])
  })

  test("Pi model descriptions retain rate metadata for the model picker", () => {
    const model = { provider: "litellm", id: "fireworks/global/deepseek-v4-1-flash", name: "DeepSeek V4.1 Flash", cost: { input: 0.22, output: 0.66, cacheRead: 0.007, cacheWrite: 0 } }
    const { events } = fold([{ type: "response", id: "tend-cmd-1#describe", command: "get_available_models", success: true, data: { models: [model] } }])
    const described = events.find((event): event is Extract<ConversationEvent, { kind: "described" }> => event.kind === "described")
    expect(described?.program.detail).toMatchObject({ models: { models: [model] } })
    const setting = described?.program.settings?.find(setting => setting.id === "model")
    expect(setting?.kind === "choice" ? setting.options[0] : undefined).toMatchObject({ value: "litellm/fireworks/global/deepseek-v4-1-flash", label: "DeepSeek V4.1 Flash" })
  })

  test("a tool that outlives the message that streamed its call keeps its part; the next tool takes a fresh one", () => {
    const { events } = fold([
      { type: "message_start", message: { role: "assistant" } },
      { type: "message_update", assistantMessageEvent: { type: "toolcall_end", contentIndex: 0, toolCall: { id: "A", name: "read", arguments: {} } } },
      { type: "message_end", message: { role: "assistant", content: [{ type: "toolCall", id: "A", name: "read", arguments: {} }] } },
      { type: "tool_execution_start", toolCallId: "A", toolName: "read", args: {} },
      { type: "tool_execution_start", toolCallId: "B", toolName: "grep", args: {} },
      { type: "tool_execution_end", toolCallId: "A", result: { content: [{ type: "text", text: "a" }] }, isError: false },
      { type: "tool_execution_end", toolCallId: "B", result: { content: [{ type: "text", text: "b" }] }, isError: false },
    ])
    const deltas = events.filter((event): event is Extract<ConversationEvent, { kind: "delta" }> => event.kind === "delta")
    expect(deltas.map(event => [event.delta.part, event.delta.op, ((event.delta as { body?: { callId?: string } }).body?.callId)])).toEqual([
      [0, "open", "A"],
      [1, "open", "B"],
      [0, "close", "A"],
      [1, "close", "B"],
    ])
  })

  test("a confirm dialog blocks the turn, and the answer's follow-up read acknowledges it", () => {
    const asked = fold([
      { type: "agent_start" },
      { type: "message_start", message: { role: "assistant" } },
      { type: "extension_ui_request", id: "fake-confirm-1", method: "confirm", title: "Run the scripted thing?", message: "fake-pi asks exactly once.", timeout: 30000 },
    ])
    expect(asked.events.at(-1)).toEqual({ kind: "request", ask: {
      requestId: "fake-confirm-1",
      kind: "permission",
      title: "Run the scripted thing?",
      message: "fake-pi asks exactly once.",
      timeoutMs: 30000,
      detail: { type: "extension_ui_request", id: "fake-confirm-1", method: "confirm", title: "Run the scripted thing?", message: "fake-pi asks exactly once.", timeout: 30000 },
      options: [{ value: "yes", label: "Yes" }, { value: "no", label: "No" }],
    } })
    const detail = (asked.events.at(-1) as Extract<ConversationEvent, { kind: "request" }>).ask.detail
    expect(transport.encode({ kind: "respond", requestId: "fake-confirm-1", answer: { kind: "choice", value: "yes" }, detail }, context)).toEqual([
      { type: "extension_ui_response", id: "fake-confirm-1", confirmed: true },
      { type: "get_state", id: "tend-cmd-1#respond" },
    ])
    expect(transport.encode({ kind: "respond", requestId: "fake-confirm-1", answer: { kind: "choice", value: "no" }, detail }, context)[0]).toEqual({ type: "extension_ui_response", id: "fake-confirm-1", confirmed: false })
    expect(transport.encode({ kind: "respond", requestId: "fake-confirm-1", answer: { kind: "cancelled" }, detail }, context)[0]).toEqual({ type: "extension_ui_response", id: "fake-confirm-1", cancelled: true })
    expect(() => transport.encode({ kind: "respond", requestId: "fake-confirm-1", answer: { kind: "text", text: "maybe" }, detail }, context)).toThrow(/yes or no/)
    const settled = fold([
      { type: "message_update", assistantMessageEvent: { type: "text_delta", contentIndex: 1, delta: "You said yes." } },
      { type: "message_end", message: { role: "assistant", content: [{ type: "thinking", thinking: "A scripted thought." }, { type: "text", text: "You said yes." }], stopReason: "stop", model: "fake/fake-pi" } },
      { type: "agent_end" },
      { type: "agent_settled" },
      { type: "response", id: "tend-cmd-1#respond", command: "get_state", success: true, data: { model: { id: "fake/fake-pi", name: "Fake Pi", provider: "fake" }, thinkingLevel: "high", isStreaming: false, sessionFile: "/s" } },
    ], asked.memo)
    expect(kinds(settled.events)).toEqual(["delta", "delta", "item", "answered", "status", "settled", "resume", "accepted"])
    expect(settled.events[3]).toEqual({ kind: "answered", requestId: "fake-confirm-1" })
    expect(settled.events[6]).toEqual({ kind: "resume", resume: { sessionFile: "/s" } })
    expect(settled.events[7]).toEqual({ kind: "accepted", commandId: "tend-cmd-1" })
  })

  test("the hand's setStatus is the status line; every other key is a chip, colours dropped", () => {
    const narrated = fold([{ type: "extension_ui_request", id: "fake-status-1", method: "setStatus", statusKey: "hand", statusText: "tending the garden" }])
    expect(narrated.events).toEqual([{ kind: "statusLine", text: "tending the garden" }])
    const extension = fold([{ type: "extension_ui_request", method: "setStatus", statusKey: "pi-lens-lsp", statusText: "\x1b[38;5;241mLSP Inactive\x1b[39m" }], narrated.memo)
    expect(extension.events).toEqual([{ kind: "chips", chips: [{ label: "pi-lens-lsp", value: "LSP Inactive" }] }])
    const cleared = fold([
      { type: "extension_ui_request", method: "setStatus", statusKey: "pi-lens-lsp" },
      { type: "extension_ui_request", method: "setStatus", statusKey: "hand" },
    ], extension.memo)
    expect(cleared.events).toEqual([{ kind: "chips", chips: [] }, { kind: "statusLine", text: null }])
    expect(plainStatusText("\x1b]777;notify;pi;done\x07reading the diff")).toBe("reading the diff")
  })

  test("a manual compaction is a busy word on the pill and a settle at its end; an automatic one stays inside its turn", () => {
    const manual = fold([
      { type: "response", id: "tend-cmd-1", command: "prompt", success: true },
      { type: "compaction_start", reason: "manual" },
      { type: "compaction_end", reason: "manual", aborted: false, willRetry: false },
    ])
    expect(manual.events.slice(1)).toEqual([
      { kind: "status", status: "idle", busy: "compacting" },
      { kind: "status", status: "idle" },
      { kind: "settled" },
    ])
    const failed = fold([{ type: "compaction_start", reason: "manual" }, { type: "compaction_end", reason: "manual", aborted: false, errorMessage: "scripted failure" }])
    expect(failed.events.at(-2)).toEqual({ kind: "status", status: "idle" })
    for (const reason of ["threshold", "overflow"]) {
      const automatic = fold([{ type: "agent_start" }, { type: "compaction_start", reason }, { type: "agent_start" }, { type: "compaction_end", reason, aborted: false, willRetry: reason === "overflow" }])
      expect(automatic.events).toEqual([
        { kind: "status", status: "running" },
        { kind: "status", status: "running", busy: "compacting" },
        { kind: "status", status: "running", busy: "compacting" },
        { kind: "status", status: "running" },
        { kind: "settled" },
      ])
    }
  })

  test("an automatic compaction outside a turn ends idle unless pi says it will retry, so a preflight compaction never leaves a turn running", () => {
    for (const reason of ["threshold", "overflow"]) {
      const preflight = fold([
        { type: "compaction_start", reason },
        { type: "compaction_end", reason, aborted: false, willRetry: false },
        { type: "response", id: "tend-cmd-1", command: "prompt", success: false, error: "Authentication failed" },
      ])
      expect(preflight.events.filter((event) => event.kind === "status").at(-1)).toEqual({ kind: "status", status: "idle" })
      const failed = fold([{ type: "compaction_start", reason }, { type: "compaction_end", reason, aborted: false, willRetry: false, errorMessage: "compaction failed" }])
      expect(failed.events.at(-2)).toEqual({ kind: "status", status: "idle" })
      const retrying = fold([{ type: "compaction_start", reason }, { type: "compaction_end", reason, aborted: false, willRetry: true }])
      expect(retrying.events.at(-2)).toEqual({ kind: "status", status: "running" })
    }
  })

  test("the queue lands whole under either of pi's spellings; the draft and widgets ride their own events", () => {
    expect(fold([{ type: "queue_update", steering: ["also check the tests"], followUp: ["then bump the version"] }]).events)
      .toEqual([{ kind: "queue", queued: [{ delivery: "steer", message: "also check the tests" }, { delivery: "queue", message: "then bump the version" }] }])
    expect(fold([{ type: "queue_update", steeringMessages: ["old name"], followUpMessages: [] }]).events)
      .toEqual([{ kind: "queue", queued: [{ delivery: "steer", message: "old name" }] }])
    expect(fold([{ type: "extension_ui_request", method: "set_editor_text", text: "my precious draft" }]).events).toEqual([{ kind: "draft", text: "my precious draft" }])
    expect(fold([
      { type: "extension_ui_request", method: "setWidget", widgetKey: "", widgetLines: ["\x1b[31mplain\x1b[0m"], widgetPlacement: "belowEditor" },
      { type: "extension_ui_request", method: "setWidget", widgetKey: "clock", widgetLines: undefined },
      { type: "extension_ui_request", method: "setWidget", widgetKey: 7, widgetLines: ["bad"] },
      { type: "extension_ui_request", method: "setWidget", widgetKey: "clock", widgetLines: ["ok", 7] },
    ]).events).toEqual([
      { kind: "widget", key: "", placement: "belowEditor", lines: ["plain"] },
      { kind: "widget", key: "clock", placement: "aboveEditor", lines: null },
    ])
  })

  test("strangers yield nothing and leave the memo alone", () => {
    for (const frame of [
      { type: "turn_start" }, { type: "agent_end" }, { type: "extension_error", error: "boom" },
      { type: "extension_ui_request", method: "notify", message: "hi" }, { type: "some_future_event", payload: 1 },
      { type: "response" }, "a string", null, 7, { nope: true },
    ]) expect(transport.decode(frame, transport.memo0)).toEqual({ events: [], memo: PI_MEMO0 })
    expect(transport.decode({ type: "agent_start" }, "garbage")).toEqual({ events: [{ kind: "status", status: "running" }], memo: { ...PI_MEMO0, status: "running" } })
    const memo = fold([{ type: "agent_start" }]).memo
    expect(transport.decode(editTurn[5], memo)).toEqual(transport.decode(editTurn[5], memo))
    expect(memo).toEqual({ ...PI_MEMO0, status: "running" })
  })
})

describe("a finished reply's pace is a generic chip, never a status line", () => {
  const reply = (outputTokens: number, responseStartedAt: number, endedAt: number): string =>
    JSON.stringify({ outputTokens, responseStartedAt, endedAt })
  const pace = (statusText: unknown) =>
    ({ type: "extension_ui_request", method: "setStatus", statusKey: LAST_REPLY_STATUS_KEY, statusText })

  test("a valid reply rests in the facts and reads as the rounded rate", () => {
    const { events, memo } = fold([pace(reply(615, 1000, 3000))])
    expect(events).toEqual([{ kind: "chips", chips: [{ id: "outputRate", label: "Pace", value: "308 tok/s" }] }])
    expect((memo as PiMemo).facts.outputRate).toBe(307.5)
    expect((memo as PiMemo).statusLines).toEqual({})
  })

  test("a valid short reply clears the prior pace", () => {
    const prior = fold([pace(reply(615, 1000, 3000))])
    const small = fold([pace(reply(20, 1000, 3000))], prior.memo)
    expect((small.memo as PiMemo).facts.outputRate).toBeNull()
    expect(small.events).toEqual([{ kind: "chips", chips: [] }])
  })

  test("a malformed payload is ignored and the prior pace stands", () => {
    const prior = fold([pace(reply(615, 1000, 3000))])
    for (const statusText of [
      "not json at all",
      JSON.stringify({ outputTokens: 615 }),
      JSON.stringify({ outputTokens: 615, responseStartedAt: 3000, endedAt: 1000 }),
      JSON.stringify({ outputTokens: 615, responseStartedAt: 1000, endedAt: 3000, extra: 1 }),
      undefined,
      7,
    ]) {
      const ignored = fold([pace(statusText)], prior.memo)
      expect(ignored.events).toEqual([])
      expect(ignored.memo).toEqual(prior.memo)
    }
    expect((prior.memo as PiMemo).facts.outputRate).toBe(307.5)
  })

  test("the pace survives into the next turn until a newer reply moves it", () => {
    const prior = fold([pace(reply(615, 1000, 3000))])
    const nextTurn = fold([
      { type: "agent_start" },
      { type: "extension_ui_request", method: "setStatus", statusKey: "lsp", statusText: "LSP ready" },
    ], prior.memo)
    expect((nextTurn.memo as PiMemo).facts.outputRate).toBe(307.5)
    expect(nextTurn.events.at(-1)).toEqual({ kind: "chips", chips: [
      { id: "outputRate", label: "Pace", value: "308 tok/s" },
      { label: "lsp", value: "LSP ready" },
    ] })
    const moved = fold([pace(reply(1400, 1000, 3000))], nextTurn.memo)
    expect((moved.memo as PiMemo).facts.outputRate).toBe(700)
    expect(moved.events.at(-1)).toEqual({ kind: "chips", chips: [
      { id: "outputRate", label: "Pace", value: "700 tok/s" },
      { label: "lsp", value: "LSP ready" },
    ] })
  })

  test("the provider's key and its raw JSON never reach a status line, a chip or the description", () => {
    const payload = reply(615, 1000, 3000)
    const { events, memo } = fold([pace(payload)])
    expect(events.some(event => event.kind === "statusLine")).toBe(false)
    const serialized = JSON.stringify(events)
    expect(serialized).not.toContain(LAST_REPLY_STATUS_KEY)
    expect(serialized).not.toContain(payload)
    expect(serialized).not.toContain("outputTokens")
    expect(serialized).not.toContain("responseStartedAt")
    const frame = transport.encode({ kind: "describe" }, context)[0] as { id: string }
    const described = fold([{ type: "response", id: frame.id, command: "get_state", success: true, data: { model: { id: "m", provider: "p" }, thinkingLevel: "high" } }], memo)
    const program = (described.events.find(event => event.kind === "described") as Extract<ConversationEvent, { kind: "described" }>).program
    expect(program.chips).toContainEqual({ id: "outputRate", label: "Pace", value: "308 tok/s" })
    expect(JSON.stringify(program)).not.toContain(LAST_REPLY_STATUS_KEY)
    expect(JSON.stringify(program)).not.toContain("outputTokens")
    expect(JSON.stringify(described.memo)).not.toContain(LAST_REPLY_STATUS_KEY)
    expect(JSON.stringify(described.memo)).not.toContain("outputTokens")
  })
})

describe("a dialog's life is decoded from the tools around it (ledger 269, 285 #18)", () => {
  const dialog = (id: string) => ({ type: "extension_ui_request", id, method: "select", message: "Which?", options: ["a", "b"] })
  const started = (toolCallId: string, toolName: string) => ({ type: "tool_execution_start", toolCallId, toolName, args: {} })

  test("ends with the tool that asked it — an aborted ask cannot outlive its tool", () => {
    const asked = fold([started("call-1", "ask_user"), dialog("r1")])
    expect(kinds(asked.events)).toEqual(["delta", "request"])
    expect((asked.memo as PiMemo).dialogs).toEqual({ r1: "call-1" })
    const ended = fold([{ type: "tool_execution_end", toolCallId: "call-1", toolName: "ask_user", isError: true }], asked.memo)
    expect(kinds(ended.events)).toEqual(["delta", "answered"])
    expect(ended.events[1]).toEqual({ kind: "answered", requestId: "r1" })
    expect((ended.memo as PiMemo).dialogs).toEqual({})
  })

  test("a sibling tool's end leaves a live ask standing", () => {
    const asked = fold([started("call-ask", "ask_user"), started("call-read", "read"), dialog("r1")])
    const siblingEnded = fold([{ type: "tool_execution_end", toolCallId: "call-read", toolName: "read" }], asked.memo)
    expect(kinds(siblingEnded.events)).toEqual(["delta"])
    const askEnded = fold([{ type: "tool_execution_end", toolCallId: "call-ask", toolName: "ask_user", isError: true }], siblingEnded.memo)
    expect(kinds(askEnded.events)).toEqual(["delta", "answered"])
  })

  test("a dialog no tool can be tied to lives until the last running tool ends", () => {
    const asked = fold([started("call-a", "plan"), started("call-b", "read"), dialog("r1")])
    expect((asked.memo as PiMemo).dialogs).toEqual({ r1: null })
    const oneEnded = fold([{ type: "tool_execution_end", toolCallId: "call-b", toolName: "read" }], asked.memo)
    expect(kinds(oneEnded.events)).toEqual(["delta"])
    const allEnded = fold([{ type: "tool_execution_end", toolCallId: "call-a", toolName: "plan" }], oneEnded.memo)
    expect(kinds(allEnded.events)).toEqual(["delta", "answered"])
  })

  test("a blocking dialog stands alone: the next supersedes a stale one, and a settle closes what is left", () => {
    const two = fold([dialog("r1"), dialog("r2")])
    expect(kinds(two.events)).toEqual(["request", "answered", "request"])
    expect(two.events[1]).toEqual({ kind: "answered", requestId: "r1" })
    const settled = fold([{ type: "agent_settled" }], two.memo)
    expect(kinds(settled.events)).toEqual(["answered", "status", "settled"])
    expect(settled.events[0]).toEqual({ kind: "answered", requestId: "r2" })
  })

  test("Tend's ask kinds for pi's methods: select with a lean and freeform, input, editor, and an input wearing the secret envelope", () => {
    const ask = (event: Record<string, unknown>) => (fold([{ type: "extension_ui_request", ...event }]).events[0] as Extract<ConversationEvent, { kind: "request" }>).ask
    expect(ask({ id: "r1", method: "select", title: "Which scope?", options: ["dashboard-only", "shared", 7, FREEFORM_SENTINEL], default: "shared" })).toMatchObject({
      requestId: "r1", kind: "select", title: "Which scope?",
      options: [{ value: "dashboard-only", label: "dashboard-only" }, { value: "shared", label: "shared" }],
      lean: "shared", allowFreeform: true,
    })
    expect(ask({ id: "r2", method: "select", options: ["a"], recommended: "a" })).toMatchObject({ kind: "select", lean: "a" })
    expect(ask({ id: "r2", method: "select", options: ["a"] })).not.toHaveProperty("allowFreeform")
    expect(ask({ id: "r3", method: "input", title: "Which voice?", placeholder: "e.g. Ada" })).toMatchObject({ requestId: "r3", kind: "text", placeholder: "e.g. Ada" })
    expect(ask({ id: "r4", method: "editor", title: "Draft it" })).toMatchObject({ requestId: "r4", kind: "text", title: "Draft it" })
    expect(ask({ id: "r6", method: "input", title: "Paste the code", placeholder: secretAskPlaceholder({ open: "https://accounts.google.com/o/oauth2/auth?x=1" }) }))
      .toMatchObject({ requestId: "r6", kind: "secret", open: "https://accounts.google.com/o/oauth2/auth?x=1" })
    expect(ask({ id: "r7", method: "input", placeholder: secretAskPlaceholder() })).toMatchObject({ kind: "secret" })
    expect(ask({ id: "r7", method: "input", placeholder: secretAskPlaceholder() })).not.toHaveProperty("open")
    expect(ask({ id: "r9", method: "editor", placeholder: secretAskPlaceholder() })).toMatchObject({ kind: "text" })
    expect(ask({ id: "r5", method: "select", title: "Pick" })).toMatchObject({ kind: "select", options: [] })
    expect(ask({ id: "r10", method: "select", options: ["a"], timeout: 30_000 })).toMatchObject({ kind: "select", timeoutMs: 30_000 })
    expect(ask({ id: "r11", method: "select", options: ["a"], timeout: -1 })).not.toHaveProperty("timeoutMs")
    expect(fold([{ type: "extension_ui_request", id: "r8", method: "spinner" }]).events).toEqual([])
  })

  test("the desk's closed answer becomes pi's: a choice by value, free text on a select as the sentinel, words on an input", () => {
    const select = { method: "select", options: ["a", FREEFORM_SENTINEL] }
    expect(transport.encode({ kind: "respond", requestId: "r1", answer: { kind: "choice", value: "a" }, detail: select }, context)[0])
      .toEqual({ type: "extension_ui_response", id: "r1", value: "a" })
    expect(transport.encode({ kind: "respond", requestId: "r1", answer: { kind: "text", text: "my own" }, detail: select }, context)[0])
      .toEqual({ type: "extension_ui_response", id: "r1", value: FREEFORM_SENTINEL })
    expect(transport.encode({ kind: "respond", requestId: "r2", answer: { kind: "text", text: "Ada" }, detail: { method: "input" } }, context)[0])
      .toEqual({ type: "extension_ui_response", id: "r2", value: "Ada" })
    expect(transport.encode({ kind: "respond", requestId: "r3", answer: { kind: "cancelled" } }, context)[0])
      .toEqual({ type: "extension_ui_response", id: "r3", cancelled: true })
  })
})

describe("the renderer's live tool fixtures (chat-session.test.ts) paint by part", () => {
  test("a streamed tool call, then its execution, on one part", () => {
    const { events } = fold([
      { type: "message_update", assistantMessageEvent: { type: "toolcall_end", contentIndex: 0, toolCall: { id: "live", name: "literal", arguments: { raw: [1, 2] } } } },
      { type: "tool_execution_start", toolCallId: "live", toolName: "literal", args: { raw: [1, 2] } },
      { type: "tool_execution_update", toolCallId: "live", partialResult: { content: [{ type: "text", text: "first" }] } },
      { type: "tool_execution_update", toolCallId: "live", partialResult: { content: [{ type: "text", text: "replacement" }] } },
      { type: "tool_execution_end", toolCallId: "live", result: { content: { answer: 42 }, details: 0 }, isError: false },
    ])
    expect(events).toEqual([
      { kind: "delta", delta: { part: 0, op: "open", body: { kind: "tool", callId: "live", name: "literal", input: { raw: [1, 2] }, state: "running" } } },
      { kind: "delta", delta: { part: 0, op: "open", body: { kind: "tool", callId: "live", name: "literal", input: { raw: [1, 2] }, state: "running", output: "first" } } },
      { kind: "delta", delta: { part: 0, op: "open", body: { kind: "tool", callId: "live", name: "literal", input: { raw: [1, 2] }, state: "running", output: "replacement" } } },
      { kind: "delta", delta: { part: 0, op: "close", body: { kind: "tool", callId: "live", name: "literal", input: { raw: [1, 2] }, state: "done", output: "", detail: 0 } } },
    ])
  })

  test("a codemode script's nested calls fold into its one row: no part, no state and no dialog closes for them", () => {
    const script = { code: "return await tools.mcp__tend__sessions_messages({})" }
    const nested = (n: number) => ({ toolCallId: `cm/${n}`, toolName: "mcp__tend__sessions_messages", parentToolCallId: "cm" })
    const { events, memo } = fold([
      { type: "tool_execution_start", toolCallId: "cm", toolName: "codemode", args: script },
      { type: "extension_ui_request", id: "ask-1", method: "confirm", title: "Allow?", message: "a nested call asks" },
      { type: "tool_execution_start", ...nested(1), args: {} },
      { type: "tool_execution_update", ...nested(1), partialResult: { content: [{ type: "text", text: "reading…" }] } },
      { type: "tool_execution_end", ...nested(1), result: { content: [{ type: "text", text: "{}" }] }, isError: false },
      { type: "tool_execution_start", ...nested(2), args: {} },
      { type: "tool_execution_end", ...nested(2), result: { content: [{ type: "text", text: "refused" }] }, isError: true },
    ])
    expect(events.filter(event => event.kind === "delta")).toEqual([
      { kind: "delta", delta: { part: 0, op: "open", body: { kind: "tool", callId: "cm", name: "codemode", input: script, state: "running", detail: RUNNING } } },
    ])
    expect(JSON.stringify(events)).not.toContain("cm/")
    expect(events.some(event => event.kind === "answered")).toBe(false)
    expect((memo as PiMemo).tools.map(tool => tool.callId)).toEqual(["cm"])
    expect((memo as PiMemo).ended).toEqual({})
    const ended = fold([{ type: "tool_execution_end", toolCallId: "cm", toolName: "codemode", result: { content: [{ type: "text", text: "Script completed" }] }, isError: false }], memo)
    expect(ended.events).toEqual([
      { kind: "delta", delta: { part: 0, op: "close", body: { kind: "tool", callId: "cm", name: "codemode", input: script, state: "done", output: "Script completed", detail: { codeMode: { outcome: { kind: "returned", text: "" }, logs: [], calls: [], elapsedMs: null } } } } },
      { kind: "answered", requestId: "ask-1" },
    ])
  })

  test("a codemode script's result reads as the same run Claude Code's does: its outcome, its time and its nested calls counted by tool", () => {
    const start = fold([{ type: "tool_execution_start", toolCallId: "cm", toolName: "codemode", args: { code: "text(1)" } }])
    const nestedCalls = { complete: true, calls: [{ name: "mcp__tend__board_read", status: "done" }, { name: "read", status: "done" }, { name: "mcp__tend__board_read", status: "done" }] }
    const end = (text: string, isError: boolean) => fold([{ type: "tool_execution_end", toolCallId: "cm", toolName: "codemode", result: { content: [{ type: "text", text }], details: { nestedCalls } }, isError }], start.memo)
    const runOf = (fold: { events: ConversationEvent[] }) => {
      const close = fold.events.find(event => event.kind === "delta")
      return close?.kind === "delta" && close.delta.op === "close" && close.delta.body?.kind === "tool" ? close.delta.body.detail : undefined
    }
    expect(runOf(end("Script completed\nWall time 0.4 seconds\nOutput:\nBoth sources agree.", false))).toEqual({
      nestedCalls,
      codeMode: { outcome: { kind: "returned", text: "Both sources agree." }, logs: [], calls: [{ tool: "mcp__tend__board_read", count: 2 }, { tool: "read", count: 1 }], elapsedMs: 400 },
    })
    expect(runOf(end("Script failed\nWall time 85 ms\nError: failed at source", false))).toMatchObject({
      codeMode: { outcome: { kind: "failed", reason: "Error: failed at source" }, elapsedMs: 85 },
    })
    expect(runOf(end("failed at source", true))).toMatchObject({ codeMode: { outcome: { kind: "failed", reason: "failed at source" }, elapsedMs: null } })
  })

  test("a codemode script in the resting transcript reads the same run", () => {
    const part = itemOfMessage({ role: "toolResult", toolCallId: "cm", toolName: "codemode", content: [{ type: "text", text: "Script completed\nOutput: ok" }], isError: false })!.parts[0]
    expect(part).toMatchObject({ kind: "tool", name: "codemode", state: "done", detail: { codeMode: { outcome: { kind: "returned", text: "ok" }, logs: [], calls: [], elapsedMs: null } } })
    const call = itemOfMessage({ role: "assistant", content: [{ type: "toolCall", id: "cm", name: "codemode", arguments: { code: "text(1)" } }] })!.parts[0]
    expect(call).toMatchObject({ kind: "tool", name: "codemode", state: "running", detail: RUNNING })
  })

  test("text and thinking open, append and close on their own parts; a paint on nothing is not an event", () => {
    const { events } = fold([
      { type: "message_update", assistantMessageEvent: { type: "thinking_start", contentIndex: 0 } },
      { type: "message_update", assistantMessageEvent: { type: "thinking_delta", contentIndex: 0, delta: "hm" } },
      { type: "message_update", assistantMessageEvent: { type: "thinking_end", contentIndex: 0 } },
      { type: "message_update", assistantMessageEvent: { type: "text_start", contentIndex: 1 } },
      { type: "message_update", assistantMessageEvent: { type: "text_delta", contentIndex: 1, delta: "Hi" } },
      { type: "message_update", assistantMessageEvent: { type: "text_end", contentIndex: 1 } },
      { type: "message_update", assistantMessageEvent: { type: "text_end", contentIndex: 5 } },
      { type: "message_update", assistantMessageEvent: { type: "toolcall_start", contentIndex: 2 } },
    ])
    expect(events).toEqual([
      { kind: "delta", delta: { part: 0, op: "open", body: { kind: "thinking", text: "" } } },
      { kind: "delta", delta: { part: 0, op: "append", text: "hm" } },
      { kind: "delta", delta: { part: 0, op: "close" } },
      { kind: "delta", delta: { part: 1, op: "open", body: { kind: "text", text: "" } } },
      { kind: "delta", delta: { part: 1, op: "append", text: "Hi" } },
      { kind: "delta", delta: { part: 1, op: "close" } },
    ])
  })
})

describe("pi's messages as items", () => {
  test("every role the transcript prints today", () => {
    expect(itemOfMessage({ role: "user", content: "the original request" })).toEqual({ role: "user", parts: [{ kind: "text", text: "the original request" }], detail: { role: "user", content: "the original request" } })
    expect(itemOfMessage({ role: "user", content: [{ type: "text", text: "see" }, { type: "image", data: "…", mimeType: "image/png" }] })?.parts)
      .toEqual([{ kind: "text", text: "see" }, { kind: "image", mimeType: "image/png" }])
    expect(itemOfMessage({ role: "user", content: [{ type: "image", data: "…" }, { type: "image", data: "…" }] })?.parts).toEqual([{ kind: "image" }, { kind: "image" }])
    expect(itemOfMessage({ role: "user", content: [] })?.parts).toEqual([{ kind: "text", text: "" }])
    const skill = '<skill name="recap" location="/home/me/.pi/agent/skills/recap/SKILL.md">\nReferences are relative to /home/me/.pi/agent/skills/recap.\n\n# Recap\n\nAnswer four questions.\n</skill>'
    expect(itemOfMessage({ role: "user", content: skill })?.parts).toEqual([{ kind: "text", text: "/skill:recap" }])
    expect(itemOfMessage({ role: "user", content: `${skill}\n\nfor the PR batch` })?.parts).toEqual([{ kind: "text", text: "/skill:recap for the PR batch" }])
    expect(itemOfMessage({ role: "toolResult", toolCallId: "call_fake_1", toolName: "edit", content: [{ type: "text", text: "Edited" }], details: EDIT_DETAILS, isError: false })?.parts)
      .toEqual([{ kind: "tool", callId: "call_fake_1", name: "edit", state: "done", output: "Edited", detail: EDIT_DETAILS }])
    expect(itemOfMessage({ role: "toolResult", toolCallId: "c", toolName: "read", content: [], isError: true })?.parts[0]).toMatchObject({ state: "failed" })
    expect(itemOfMessage({ role: "bashExecution", command: "ls", output: "a\nb", exitCode: 0 })).toMatchObject({ role: "tool", parts: [{ kind: "tool", name: "bash", input: { command: "ls" }, output: "a\nb", state: "done" }] })
    expect(itemOfMessage({ role: "bashExecution", command: "false", output: "", exitCode: 1 })?.parts[0]).toMatchObject({ state: "failed" })
    expect(itemOfMessage({ role: "compactionSummary", summary: "The user chose the direct board controls.", tokensBefore: 42_100, timestamp: Date.UTC(2026, 7, 31, 12) }))
      .toEqual({ role: "note", parts: [{ kind: "note", text: "The user chose the direct board controls.", note: "compaction" }], at: "2026-08-31T12:00:00.000Z", detail: expect.any(Object) })
    expect(itemOfMessage({ role: "compactionSummary", summary: "" })).toBeUndefined()
    expect(itemOfMessage({ role: "branchSummary", summary: "before the branch", fromId: "x" })?.parts).toEqual([{ kind: "note", text: "before the branch", note: "system" }])
    expect(itemOfMessage({ role: "custom", customType: "receipt", content: [{ type: "text", text: "paid" }], display: true })?.parts).toEqual([{ kind: "note", text: "receipt: paid" }])
    expect(itemOfMessage({ role: "custom", customType: "hidden", content: [], display: false })).toBeUndefined()
    expect(itemOfMessage({ role: "assistant", content: [{ type: "text", text: "" }], stopReason: "error", errorMessage: "rate limited" })?.parts)
      .toEqual([{ kind: "text", text: "" }, { kind: "note", text: "rate limited", note: "error" }])
    expect(itemOfMessage("not a message")).toBeUndefined()
  })
})

const LEADING_SYSTEM = {
  role: "system", content: "",
  sections: { preamble: "You are an expert coding assistant...", tools: "<tools>\n- read: ...\n</tools>", cwd: "/project" },
  toolsAdded: [{ name: "read", description: "...", parameters: {} }, { name: "write", description: "...", parameters: {} }],
  timestamp: 1733234400000,
}
const SYSTEM_DELTA = {
  role: "system", content: "",
  sections: { mcp_servers: "<mcp_servers>...</mcp_servers>", docs: null },
  toolsAdded: [{ name: "grep", description: "...", parameters: {} }, { name: "find", description: "...", parameters: {} }],
  toolsRemoved: [{ name: "write" }],
  timestamp: 1733234640000,
}

const DELTA_NOTE = "Tools changed: added grep, find; removed write. Prompt changed: updated mcp servers; removed docs."

describe("Pi 1.0's system messages declare the prompt once and change it after", () => {
  test("a change is one short note naming what changed, never the prompt", () => {
    expect(itemOfMessage(SYSTEM_DELTA)?.parts).toEqual([{ kind: "note", note: "system", text: DELTA_NOTE }])
    expect(itemOfMessage({ role: "system", content: [{ type: "text", text: "Answer in French from now on." }], timestamp: 1 })?.parts)
      .toEqual([{ kind: "note", note: "system", text: "Prompt changed: new instructions." }])
    expect(itemOfMessage({ role: "system", content: "", toolsRemoved: [{ name: "bash" }], timestamp: 1 })?.parts)
      .toEqual([{ kind: "note", note: "system", text: "Tools changed: removed bash." }])
    expect(itemOfMessage({ role: "system", content: "", timestamp: 1 })).toBeUndefined()
  })

  test("a change only to the prompt's sections, with no tool added or removed, is no row", () => {
    const sectionsOnly = { role: "system", content: "", sections: { mcp_servers: "<mcp_servers>...</mcp_servers>", docs: null }, timestamp: 1733234640000 }
    expect(itemOfMessage(sectionsOnly)).toBeUndefined()
    expect(itemOfMessage({ ...sectionsOnly, toolsAdded: [], toolsRemoved: [] })).toBeUndefined()
    expect(fold([{ type: "message_end", message: LEADING_SYSTEM }, { type: "message_end", message: sectionsOnly }]).events).toEqual([])
    const entries = [
      { type: "message", id: "s0", parentId: null, message: LEADING_SYSTEM },
      { type: "message", id: "u0", parentId: "s0", message: { role: "user", content: "hello" } },
      { type: "message", id: "s1", parentId: "u0", message: sectionsOnly },
      { type: "message", id: "u1", parentId: "s1", message: { role: "user", content: "again" } },
    ]
    expect(transcriptRowsOf(entries).map(row => row.cursor)).toEqual(["u0", "u1"])
  })

  test("at rest, the session's first system message is no row and a later one is its note", () => {
    const entries = [
      { type: "session", version: 3 },
      { type: "model_change", id: "m0", parentId: null, provider: "fake", modelId: "fake-pi" },
      { type: "message", id: "s0", parentId: "m0", message: LEADING_SYSTEM },
      { type: "message", id: "u0", parentId: "s0", message: { role: "user", content: "hello" } },
      { type: "message", id: "s1", parentId: "u0", message: SYSTEM_DELTA },
      { type: "message", id: "u1", parentId: "s1", message: { role: "user", content: "again" } },
    ]
    const rows = transcriptRowsOf(entries)
    expect(rows.map(row => row.cursor)).toEqual(["u0", "s1", "u1"])
    expect(rows[1]!.item.parts).toEqual([{ kind: "note", note: "system", text: DELTA_NOTE }])
    expect(transcriptRowsOf(entries.slice(4)).map(row => row.cursor)).toEqual(["s1", "u1"])
    const upgraded = [
      { type: "message", id: "u0", parentId: null, message: { role: "user", content: "before the upgrade" } },
      { type: "message", id: "s0", parentId: "u0", message: LEADING_SYSTEM },
      { type: "message", id: "u1", parentId: "s0", message: { role: "user", content: "after it" } },
    ]
    expect(transcriptRowsOf(upgraded).map(row => row.cursor)).toEqual(["u0", "u1"])
  })

  test("live, the declaration is silent and a change speaks its note", () => {
    const first = fold([{ type: "message_end", message: LEADING_SYSTEM }, { type: "message_end", message: SYSTEM_DELTA }])
    expect(first.events).toEqual([{ kind: "item", item: { role: "note", parts: [{ kind: "note", note: "system", text: DELTA_NOTE }], at: "2024-12-03T14:04:00.000Z", detail: SYSTEM_DELTA } }])
    const probed = fold([
      { type: "response", id: "tend-cmd-1#probe", command: "get_entries", success: true, data: { entries: [{ type: "message", id: "s0", parentId: null, message: LEADING_SYSTEM }], leafId: "s0" } },
      { type: "message_end", message: SYSTEM_DELTA },
    ])
    expect(kinds(probed.events).filter(kind => kind === "item")).toEqual(["item"])
  })
})

describe("the resting transcript is the transport's own file, walked to its active leaf", () => {
  const entries = [
    { type: "message", id: "before-user", parentId: null, message: { role: "user", content: "the original request" } },
    { type: "message", id: "before-agent", parentId: "before-user", message: { role: "assistant", content: [{ type: "text", text: "the original answer" }] } },
    { type: "compaction", id: "compact-1", parentId: "before-agent", summary: "The user chose the direct board controls.", firstKeptEntryId: "before-agent", tokensBefore: 42_100, timestamp: "2026-08-31T12:00:00.000Z" },
    { type: "message", id: "after-user", parentId: "compact-1", message: { role: "user", content: "continue from there" } },
  ]

  test("keeps earlier turns around the compaction boundary, in path order, cursors being pi's entry ids", () => {
    const rows = transcriptRowsOf([{ type: "session", version: 1 }, ...entries, "garbage", { type: "model_change", id: "m", parentId: "after-user" }])
    expect(rows.map(row => row.cursor)).toEqual(["before-user", "before-agent", "compact-1", "after-user"])
    expect(rows.map(row => row.item.role)).toEqual(["user", "agent", "note", "user"])
    expect(rows[2]!.item).toMatchObject({ parts: [{ kind: "note", text: "The user chose the direct board controls.", note: "compaction" }], at: "2026-08-31T12:00:00.000Z" })
  })

  test("an abandoned branch is not on the transcript; a leaf on it walks its own path", () => {
    const branch = { type: "message", id: "branch-agent", parentId: "before-user", message: { role: "assistant", content: [{ type: "text", text: "the other answer" }] } }
    expect(transcriptRowsOf([...entries, branch]).map(row => row.cursor)).toEqual(["before-user", "branch-agent"])
    expect(transcriptRowsOf([branch, ...entries]).map(row => row.cursor)).toEqual(["before-user", "before-agent", "compact-1", "after-user"])
    expect(transcriptRowsOf([...entries, { id: "loose", type: "label" }]).map(row => row.cursor)).toEqual(["before-user", "before-agent", "compact-1", "after-user"])
  })

  test("select pages forward from a cursor and says whether more follows", () => {
    const first = transport.transcript!.select(entries, { limit: 3 })
    expect(first.items.map(row => row.cursor)).toEqual(["before-user", "before-agent", "compact-1"])
    expect(first.next).toBe("compact-1")
    const rest = transport.transcript!.select(entries, { cursor: "compact-1", limit: 3 })
    expect(rest.items.map(row => row.cursor)).toEqual(["after-user"])
    expect(rest).not.toHaveProperty("next")
    expect(transport.transcript!.select(entries, { cursor: "nowhere", limit: 2 }).items.map(row => row.cursor)).toEqual(["before-user", "before-agent"])
    expect(transport.transcript!.select([], { limit: 2 })).toEqual({ items: [] })
    expect(transport.transcript!.file("/private/sess-1")).toBe("/private/sess-1/session.jsonl")
  })
})

describe("encode turns every verb the host issues today into pi's commands", () => {
  test("prompt: plain, steered, with images inlined and files named in the manifest", () => {
    expect(transport.encode({ kind: "prompt", delivery: "start", message: "hello there" }, context)).toEqual([{ type: "prompt", message: "hello there", streamingBehavior: "followUp", id: "tend-cmd-1" }])
    expect(transport.encode({ kind: "prompt", delivery: "queue", message: "after this" }, context)).toEqual([{ type: "prompt", message: "after this", streamingBehavior: "followUp", id: "tend-cmd-1" }])
    expect(transport.encode({ kind: "prompt", message: "steer", delivery: "steer" }, context)).toEqual([
      { type: "prompt", message: "steer", streamingBehavior: "steer", id: "tend-cmd-1" },
    ])
    const image = { name: "shot.png", mimeType: "image/png", sizeBytes: 3, path: "/claimed/shot.png", note: null, base64: "AAAA" }
    const file = { name: "notes.txt", mimeType: "text/plain", sizeBytes: 12, path: "/claimed/notes.txt", note: null }
    expect(transport.encode({ kind: "prompt", delivery: "start", message: "look", attachments: [image, file] }, context)).toEqual([{
      type: "prompt",
      message: 'look\n\n[tend attachments]\n[Attached file "notes.txt" (text/plain, 12 bytes) is saved at: /claimed/notes.txt]',
      streamingBehavior: "followUp",
      images: [{ type: "image", data: "AAAA", mimeType: "image/png" }],
      id: "tend-cmd-1",
    }])
    expect(transport.encode({ kind: "prompt", delivery: "start", message: "", attachments: [image] }, context)[0]).toMatchObject({ message: "Please inspect the attached files." })
    expect((transport.encode({ kind: "prompt", delivery: "start", message: "", attachments: [{ ...image, base64: undefined }] }, context)[0] as { message: string }).message).toContain("[Attached file \"shot.png\"")
    expect(transport.encode({ kind: "prompt", message: "x", delivery: "steer", attachments: [image, file] }, context)[0]).toEqual({
      type: "prompt",
      message: 'x\n\n[tend attachments]\n[Attached file "notes.txt" (text/plain, 12 bytes) is saved at: /claimed/notes.txt]',
      streamingBehavior: "steer",
      images: [{ type: "image", data: "AAAA", mimeType: "image/png" }],
      id: "tend-cmd-1",
    })
    const board = { name: "tend-board-state.txt", mimeType: "text/plain", sizeBytes: 8000, path: "/claimed/board.txt", note: "The Board state snapshot. Read the complete file before acting on the Board." }
    expect(transport.encode({ kind: "prompt", delivery: "start", message: "review this", attachments: [file, board] }, context)[0]).toMatchObject({
      message: 'review this\n\n[tend attachments]\n[Attached file "notes.txt" (text/plain, 12 bytes) is saved at: /claimed/notes.txt]\n[Attached file "tend-board-state.txt" (text/plain, 8000 bytes) is saved at: /claimed/board.txt] The Board state snapshot. Read the complete file before acting on the Board.',
    })
    expect(() => transport.encode({ kind: "prompt", delivery: "start", message: "x", attachments: Array.from({ length: 9 }, () => file) }, context)).toThrow(/at most 8/)
    expect(() => transport.encode({ kind: "prompt", delivery: "start", message: "x", attachments: [{ ...image, sizeBytes: 9 * 1024 * 1024 }] }, context)).toThrow(/four images/)
  })

  test("withdraw clears pi's own queue and answers with what it held, steers first", () => {
    expect(transport.encode({ kind: "withdraw" }, context)).toEqual([{ type: "clear_queue", id: "tend-cmd-1" }])
    expect(fold([{ type: "response", id: "tend-cmd-1", command: "clear_queue", success: true, data: { steering: ["look at the tests"], followUp: ["then bump"] } }]).events)
      .toEqual([{ kind: "withdrawn", commandId: "tend-cmd-1", messages: ["look at the tests", "then bump"] }])
    expect(fold([{ type: "response", id: "tend-cmd-1", command: "clear_queue", success: false, error: "no" }]).events)
      .toEqual([{ kind: "refused", commandId: "tend-cmd-1", message: "no" }])
  })

  test("a prompt refused because pi is compacting is refused as busy compacting; other refusals pass through unchanged (R-260)", () => {
    const compacting = "Cannot submit a prompt while compaction is in progress. Wait for compaction to finish and retry."
    for (const command of ["prompt", "steer", "follow_up"]) {
      expect(fold([{ type: "response", id: "tend-cmd-1", command, success: false, error: compacting }]).events)
        .toEqual([{ kind: "refused", commandId: "tend-cmd-1", message: compacting, busy: "compacting" }])
    }
    expect(fold([{ type: "response", id: "tend-cmd-1", command: "prompt", success: false, error: "model overloaded" }]).events)
      .toEqual([{ kind: "refused", commandId: "tend-cmd-1", message: "model overloaded" }])
  })

  test("a prompt refused because pi is mid-turn is refused as busy processing (R-299)", () => {
    const processing = "Agent is already processing. Specify streamingBehavior ('steer' or 'followUp') to queue the message."
    expect(fold([{ type: "response", id: "tend-cmd-1", command: "prompt", success: false, error: processing }]).events)
      .toEqual([{ kind: "refused", commandId: "tend-cmd-1", message: processing, busy: "processing" }])
  })

  test("abort, configure, describe, history and the probe", () => {
    expect(transport.encode({ kind: "abort" }, context)).toEqual([{ type: "abort", id: "tend-cmd-1" }])
    expect(transport.encode({ kind: "configure", setting: "model", value: { provider: "fake", modelId: "fake-pi" } }, context)).toEqual([
      { type: "set_model", provider: "fake", modelId: "fake-pi", id: "tend-cmd-1#configure/1/2" },
      { type: "get_state", id: "tend-cmd-1#configure/2/2" },
    ])
    expect(transport.encode({ kind: "configure", setting: "model", value: "anthropic/claude-opus-4" }, context)[0]).toMatchObject({ provider: "anthropic", modelId: "claude-opus-4" })
    expect(transport.encode({ kind: "configure", setting: "effort", value: "high" }, context)).toEqual([
      { type: "set_thinking_level", level: "high", id: "tend-cmd-1#configure/1/2" },
      { type: "get_state", id: "tend-cmd-1#configure/2/2" },
    ])
    expect(transport.encode({ kind: "configure", setting: "compact", value: null }, context)).toEqual([{ type: "compact", id: "tend-cmd-1" }])
    expect(transport.encode({ kind: "configure", setting: "compact", value: "THE-1 is committed" }, context)).toEqual([{ type: "compact", customInstructions: "THE-1 is committed", id: "tend-cmd-1" }])
    expect(() => transport.encode({ kind: "configure", setting: "model", value: "nonsense" }, context)).toThrow(/provider\/modelId/)
    expect(() => transport.encode({ kind: "configure", setting: "effort", value: 3 }, context)).toThrow(/thinking level/)
    expect(() => transport.encode({ kind: "configure", setting: "voice", value: "x" }, context)).toThrow(/no setting "voice"/)
    expect(transport.encode({ kind: "describe" }, context)).toEqual([
      { type: "get_state", id: "tend-cmd-1#describe/1/5" },
      { type: "get_session_stats", id: "tend-cmd-1#describe/2/5" },
      { type: "get_commands", id: "tend-cmd-1#describe/3/5" },
      { type: "get_available_models", id: "tend-cmd-1#describe/4/5" },
      { type: "get_available_thinking_levels", id: "tend-cmd-1#describe/5/5" },
    ])
    expect(transport.encode({ kind: "history" }, context)).toEqual([{ type: "get_entries", id: "tend-cmd-1" }])
    expect(transport.encode({ kind: "history", cursor: "10000003" }, context)).toEqual([{ type: "get_entries", since: "10000003", id: "tend-cmd-1" }])
    expect(transport.encode({ kind: "probe", probe: { kind: "describe" } }, context)).toEqual(transport.encode({ kind: "describe" }, context))
    expect(transport.encode({ kind: "probe", probe: { kind: "history" } }, context)).toEqual([{ type: "get_entries", id: "tend-cmd-1#probe" }])
    expect(fold([{ type: "response", id: "tend-cmd-1#probe", command: "get_entries", success: true, data: { entries: [{ id: "1", type: "message", message: { role: "user", content: "hello" } }], leafId: "1" } }]).events)
      .toEqual([{ kind: "accepted", commandId: "tend-cmd-1" }])
    expect(fold([{ type: "response", id: "tend-cmd-1#probe", command: "get_entries", success: false, error: "unknown command: get_entries" }]).events)
      .toEqual([{ kind: "refused", commandId: "tend-cmd-1", message: "unknown command: get_entries" }])
    const probed = transport.probe.flatMap(probe => transport.encode({ kind: "probe", probe }, context)).map(frame => (frame as { type: string }).type)
    expect(probed.sort()).toEqual(["get_available_models", "get_available_thinking_levels", "get_commands", "get_entries", "get_session_stats", "get_state"])
  })
})

describe("decode correlates pi's responses with the command that earned them", () => {
  const answers = {
    get_state: { model: { id: "fake/fake-pi", name: "Fake Pi", provider: "fake" }, thinkingLevel: "high", isStreaming: false, sessionFile: "/s" },
    get_session_stats: { tokens: { input: 100, output: 20, cacheRead: 80, cacheWrite: 10, total: 210 }, cost: 0.01, contextUsage: { tokens: 210, contextWindow: 100000, percent: 1 } },
    get_commands: { commands: [
      { name: "session-name", description: "Set or clear the session name", source: "extension" },
      { name: "skill:fake", description: "A fake skill", source: "skill", location: "user" },
    ] },
    get_available_models: { models: [{ id: "fake/fake-pi", name: "Fake Pi", provider: "fake" }] },
    get_available_thinking_levels: { levels: ["low", "medium", "high"] },
  }
  const describeAnswers = transport.encode({ kind: "describe" }, context).map(frame => {
    const { type, id } = frame as { type: keyof typeof answers; id: string }
    return { type: "response", id, command: type, success: true, data: answers[type] }
  })

  test("a prompt's acceptance carries how pi took it; an older pi's bare success is a plain acceptance", () => {
    const answered = (data: unknown) => fold([{ type: "response", id: "tend-cmd-1", command: "prompt", success: true, ...(data === undefined ? {} : { data }) }]).events
    expect(answered({ disposition: "started" })).toEqual([{ kind: "accepted", commandId: "tend-cmd-1", disposition: "started" }])
    expect(answered({ disposition: "queued" })).toEqual([{ kind: "accepted", commandId: "tend-cmd-1", disposition: "queued" }])
    expect(answered({ disposition: "handled" })).toEqual([{ kind: "accepted", commandId: "tend-cmd-1", disposition: "handled" }])
    expect(answered(undefined)).toEqual([{ kind: "accepted", commandId: "tend-cmd-1" }])
    expect(answered({ disposition: "someday" })).toEqual([{ kind: "accepted", commandId: "tend-cmd-1" }])
    expect(fold([{ type: "response", id: "tend-cmd-1", command: "abort", success: true, data: { disposition: "queued" } }]).events)
      .toEqual([{ kind: "accepted", commandId: "tend-cmd-1" }])
  })

  test("describe: five reads fold into one description, restated whole on every answer, accepted once at the last", () => {
    const { events, memo } = fold(describeAnswers)
    expect(kinds(events)).toEqual(["resume", "described", "chips", "described", "chips", "described", "described", "described", "accepted"])
    expect(events.at(-1)).toEqual({ kind: "accepted", commandId: "tend-cmd-1" })
    expect(events.at(-2)).toEqual({ kind: "described", commandId: "tend-cmd-1", program: {
      label: "pi",
      settings: [
        { id: "model", label: "Model", kind: "choice", value: "fake/fake/fake-pi", worn: true, options: [{ value: "fake/fake/fake-pi", label: "Fake Pi", description: "fake" }] },
        { id: "effort", label: "Thinking", kind: "choice", value: "high", worn: true, options: [{ value: "low", label: "low" }, { value: "medium", label: "medium" }, { value: "high", label: "high" }] },
        { id: "compact", label: "Compact the context", kind: "action" },
        { id: "fork", label: "Branch before a message", kind: "action" },
      ],
      commands: [
        { id: "session-name", label: "/session-name", description: "Set or clear the session name" },
        { id: "skill:fake", label: "/skill:fake", description: "A fake skill" },
      ],
      chips: [{ id: "context", label: "context", value: "210 / 100k (1%)" }, { label: "cost", value: "$0.01" }, { label: "cache", value: "44%" }],
      detail: { commands: answers.get_commands, models: answers.get_available_models, thinkingLevels: answers.get_available_thinking_levels, stats: answers.get_session_stats },
    } })
    expect((events[1] as Extract<ConversationEvent, { kind: "described" }>).program.settings).toEqual([
      { id: "model", label: "Model", kind: "choice", value: "fake/fake/fake-pi", worn: true, options: [{ value: "fake/fake/fake-pi", label: "Fake Pi", description: "fake" }] },
      { id: "effort", label: "Thinking", kind: "choice", value: "high", worn: true, options: [] },
      { id: "compact", label: "Compact the context", kind: "action" },
      { id: "fork", label: "Branch before a message", kind: "action" },
    ])
    expect(events[4]).toEqual({ kind: "chips", chips: [{ id: "context", label: "context", value: "210 / 100k (1%)" }, { label: "cost", value: "$0.01" }, { label: "cache", value: "44%" }] })
    expect((memo as PiMemo).commands).toEqual({})
    expect((memo as PiMemo).facts.levels).toEqual(["low", "medium", "high"])
    expect(kinds(fold([...describeAnswers].reverse()).events).filter(kind => kind === "accepted")).toEqual(["accepted"])
  })

  test("a refusal in the fan-out speaks once, in pi's words, and the rest of the answers stay silent about it", () => {
    const [state, stats, ...rest] = describeAnswers
    const refused = { ...stats!, success: false, error: "unknown command: get_session_stats", data: undefined }
    const { events, memo } = fold([state!, refused, ...rest])
    expect(events.filter(event => event.kind === "refused")).toEqual([{ kind: "refused", commandId: "tend-cmd-1", message: "unknown command: get_session_stats" }])
    expect(events.some(event => event.kind === "accepted")).toBe(false)
    expect((memo as PiMemo).commands).toEqual({})
    expect(fold([{ type: "response", id: "tend-cmd-2", command: "get_entries", success: false, error: "unknown command: get_entries" }]).events)
      .toEqual([{ kind: "refused", commandId: "tend-cmd-2", message: "unknown command: get_entries" }])
    expect(fold([{ type: "response", id: "tend-cmd-3", command: "prompt", success: false }]).events)
      .toEqual([{ kind: "refused", commandId: "tend-cmd-3", message: "pi refused the prompt" }])
  })

  test("configure: the set is refused in pi's words, or the read-back restates the chips and accepts", () => {
    const [set, read] = transport.encode({ kind: "configure", setting: "model", value: "fake/refused" }, context) as { id: string }[]
    const refused = fold([
      { type: "response", id: set!.id, command: "set_model", success: false, error: "no such model: refused" },
      { type: "response", id: read!.id, command: "get_state", success: true, data: answers.get_state },
    ])
    expect(kinds(refused.events)).toEqual(["refused", "resume", "described", "chips"])
    expect(refused.events[0]).toEqual({ kind: "refused", commandId: "tend-cmd-1", message: "no such model: refused" })
    expect(refused.events[2]).not.toHaveProperty("commandId")
    const accepted = fold([
      { type: "response", id: set!.id, command: "set_model", success: true },
      { type: "response", id: read!.id, command: "get_state", success: true, data: { ...answers.get_state, model: { id: "fake/other", name: "other", provider: "fake" } } },
    ])
    expect(kinds(accepted.events)).toEqual(["resume", "described", "chips", "accepted"])
    expect(accepted.events[1]).not.toHaveProperty("commandId")
    expect((accepted.events[1] as Extract<ConversationEvent, { kind: "described" }>).program.settings?.[0]).toMatchObject({ id: "model", value: "fake/fake/other", options: [{ value: "fake/fake/other", label: "other", description: "fake" }] })
    expect(accepted.events[2]).toEqual({ kind: "chips", chips: [] })
  })

  test("a model the provider's listing no longer carries is refused in words that say so", () => {
    const [set] = transport.encode({ kind: "configure", setting: "model", value: "litellm/openai/us/retired" }, context) as { id: string }[]
    const { events } = fold([{ type: "response", id: set!.id, command: "set_model", success: false, error: "Model not found: litellm/openai/us/retired" }])
    expect(events.find(event => event.kind === "refused")).toEqual({ kind: "refused", commandId: "tend-cmd-1", message: "litellm no longer serves openai/us/retired; pick another" })
  })

  test("the model-listing report from Tend's extension is not a chip", () => {
    const { events } = fold([{ type: "extension_ui_request", id: "s1", method: "setStatus", statusKey: MODEL_LISTING_STATUS_KEY, statusText: JSON.stringify({ failed: [{ provider: "litellm", error: "503", checkedAt: 5 }] }) }])
    expect(events).toEqual([])
  })

  test("the description's chips are the chip set, extension status lines included — one source, whichever event carries it", () => {
    const withStatus = fold([{ type: "extension_ui_request", id: "s1", method: "setStatus", statusKey: "lsp", statusText: "\x1b[38;5;241mLSP Inactive\x1b[39m" }])
    expect(withStatus.events).toEqual([{ kind: "chips", chips: [{ label: "lsp", value: "LSP Inactive" }] }])
    const { events } = fold(describeAnswers, withStatus.memo)
    const chips = [{ id: "context", label: "context", value: "210 / 100k (1%)" }, { label: "cost", value: "$0.01" }, { label: "cache", value: "44%" }, { label: "lsp", value: "LSP Inactive" }]
    expect((events.at(-2) as Extract<ConversationEvent, { kind: "described" }>).program.chips).toEqual(chips)
    expect(events.filter(event => event.kind === "chips").at(-1)).toEqual({ kind: "chips", chips })
  })

  test("history: get_entries answers the page, cursors being pi's entry ids", () => {
    const entries = [
      { id: "10000001", parentId: null, type: "message", message: { role: "user", content: "hello" } },
      { id: "10000002", parentId: "10000001", type: "message", message: { role: "assistant", content: [{ type: "text", text: "You said: hello" }], stopReason: "stop", model: "fake/fake-pi" } },
    ]
    const { events } = fold([{ type: "response", id: "tend-cmd-1", command: "get_entries", success: true, data: { entries, leafId: "10000002" } }])
    expect(events).toEqual([
      { kind: "history", commandId: "tend-cmd-1", items: [
        { cursor: "10000001", item: { role: "user", parts: [{ kind: "text", text: "hello" }], detail: entries[0]!.message } },
        { cursor: "10000002", item: { role: "agent", parts: [{ kind: "text", text: "You said: hello" }], detail: entries[1]!.message } },
      ] },
      { kind: "accepted", commandId: "tend-cmd-1" },
    ])
    expect(fold([{ type: "response", id: "tend-cmd-1", command: "get_entries", success: true, data: { entries: [], leafId: null } }]).events[0]).toEqual({ kind: "history", commandId: "tend-cmd-1", items: [] })
  })
})

describe("pi() is a whole program with its transport", () => {
  test("declares the transport, its deliveries and the two-read probe", () => {
    const program = pi()
    expect(program.transport).toBeDefined()
    expect(program.transport!.deliveries).toEqual(["steer"])
    expect(program.transport!.probe).toEqual([{ kind: "describe" }, { kind: "history" }])
    expect(program.command({ newId: () => "11111111-1111-4111-8111-111111111111", stateDir: "/s", files: { "tend-pi.md": "/s/presence.md" } }).args).toEqual(["--mode", "rpc", "--session", "/s/session.jsonl", "--append-system-prompt", "/s/presence.md"])
    expect(program.transport!.transcript!.file("/s")).toBe("/s/session.jsonl")
    expect(program.transport!.transcript!.file("/s", { sessionFile: "/s/session-fork-2.jsonl" })).toBe("/s/session-fork-2.jsonl")
    expect(program.transport!.transcript!.file("/s", { sessionFile: "/t/session-fork-2.jsonl" })).toBe("/s/session-fork-2.jsonl")
    expect(program.transport!.transcript!.file("/s", { sessionFile: "/t/" })).toBe("/s/session.jsonl")
    expect(program.transport!.transcript!.file("/s", { sessionFile: "/t/.." })).toBe("/s/session.jsonl")
  })
})


const FAKE_PI = new URL("../../../tests/acceptance/agents/fake-pi.ts", import.meta.url).pathname

const playFakePi = async (script: (
  write: (frame: unknown) => void,
  until: (predicate: (seen: readonly ConversationEvent[]) => boolean) => Promise<void>,
) => Promise<void>): Promise<ConversationEvent[]> => {
  const { events } = await playFakeProgram({
    prefix: "tend-pi-transport-",
    transport,
    launch: (directory) => ({ argv: ["bun", FAKE_PI, "--mode", "rpc", "--session", join(directory, "session.jsonl")], cwd: process.cwd(), launched: undefined }),
    script: (session) => script(session.write, session.until),
  })
  return events
}

describe("fake-pi at truth", () => {
  test("the probe, an edit turn, a confirm answered and acknowledged, a steer waiting on it, and the transcript paged", async () => {
    let n = 0
    const send = (write: (frame: unknown) => void, request: Parameters<ChildTransport["encode"]>[0]): string => {
      const commandId = `tend-cmd-${String(n += 1)}`
      for (const frame of transport.encode(request, { commandId })) write(frame)
      return commandId
    }
    const count = (seen: readonly ConversationEvent[], kind: ConversationEvent["kind"]) => seen.filter(event => event.kind === kind).length
    const acknowledged = (seen: readonly ConversationEvent[], id: string) => seen.some(event => event.kind === "accepted" && event.commandId === id)
    const events = await playFakePi(async (write, until) => {
      for (const probe of transport.probe) {
        const id = send(write, { kind: "probe", probe })
        await until(seen => acknowledged(seen, id))
      }
      send(write, { kind: "prompt", delivery: "start", message: "make an edit" })
      await until(seen => count(seen, "settled") >= 1)
      send(write, { kind: "prompt", delivery: "start", message: "ask me first" })
      let ask: Extract<ConversationEvent, { kind: "request" }>["ask"] | undefined
      await until(seen => { ask = seen.find((event): event is Extract<ConversationEvent, { kind: "request" }> => event.kind === "request")?.ask; return ask !== undefined })
      if (ask === undefined) throw new Error("unreachable")
      send(write, { kind: "prompt", message: "later", delivery: "steer" })
      await until(seen => count(seen, "queue") >= 1)
      const answered = send(write, { kind: "respond", requestId: ask.requestId, answer: { kind: "choice", value: "yes" }, detail: ask.detail })
      await until(seen => acknowledged(seen, answered))
      await until(seen => count(seen, "settled") >= 3)
      const page = send(write, { kind: "history" })
      await until(seen => seen.some(event => event.kind === "history" && event.commandId === page))
    })
    const statuses = events.filter(event => event.kind === "status").map(event => (event as Extract<ConversationEvent, { kind: "status" }>).status)
    expect(statuses).toEqual(["running", "idle", "running", "idle", "running", "idle"])
    expect(events.filter(event => event.kind === "request")).toHaveLength(1)
    expect(events.filter(event => event.kind === "answered")).toEqual([{ kind: "answered", requestId: "fake-confirm-1" }])
    expect(events.filter(event => event.kind === "refused")).toEqual([])
    expect(events.flatMap(event => event.kind === "accepted" && "disposition" in event ? [event.disposition] : [])).toEqual(["started", "started", "queued"])
    const items = events.filter((event): event is Extract<ConversationEvent, { kind: "item" }> => event.kind === "item")
    expect(items.map(event => event.item.role)).toEqual(["agent", "agent", "user", "agent"])
    expect(items[0]!.item.parts[1]).toMatchObject({ kind: "tool", callId: "call_fake_1", state: "done" })
    expect(events.find(event => event.kind === "delta" && event.delta.op === "close")).toMatchObject({ delta: { body: { callId: "call_fake_1", state: "done", detail: EDIT_DETAILS } } })
    expect(events.find(event => event.kind === "queue")).toEqual({ kind: "queue", queued: [{ delivery: "steer", message: "later" }] })
    const history = events.filter((event): event is Extract<ConversationEvent, { kind: "history" }> => event.kind === "history")
    expect(history).toHaveLength(1)
    expect(history[0]!.items.map(row => `${row.item.role}:${(row.item.parts[0] as { text?: string }).text ?? row.item.parts[0]!.kind}`))
      .toEqual(["user:make an edit", "tool:tool", "agent:A scripted thought.", "user:ask me first", "agent:A scripted thought.", "user:later", "agent:A scripted thought."])
    const described = events.filter((event): event is Extract<ConversationEvent, { kind: "described" }> => event.kind === "described")
    expect(described.at(-1)!.program.commands).toEqual([
      { id: "session-name", label: "/session-name", description: "Set or clear the session name" },
      { id: "skill:fake", label: "/skill:fake", description: "A fake skill" },
    ])
  })
})

describe("a turn Pi's provider account refuses names why it left", () => {
  const refusedReply = (errorMessage: string) => ({
    type: "message_end",
    message: { role: "assistant", content: [], stopReason: "error", errorMessage },
  })
  const answeredReply = {
    type: "message_end",
    message: { role: "assistant", content: [{ type: "text", text: "Done." }], stopReason: "stop" },
  }
  const BUDGET_SPENT = '429: {"error":{"message":"Budget has been exceeded! Current cost: 400.01, Max budget: 400.0","type":"budget_exceeded","code":"429"}}'
  const USER_BUDGET_SPENT = '429: {"error":{"message":"ExceededBudget: User=brian over budget. Spend=50.2, Budget=50.0","type":"budget_exceeded","code":"429"}}'
  const limitOf = (errorMessage: string) =>
    fold([{ type: "agent_start" }, refusedReply(errorMessage), { type: "agent_settled" }]).events.find(event => event.kind === "limit")

  test("a LiteLLM budget 429 is a spent budget window, spoken before the turn settles", () => {
    const turn = fold([
      { type: "agent_start" },
      refusedReply(BUDGET_SPENT),
      { type: "auto_retry_start", attempt: 1 },
      { type: "auto_retry_end", success: false },
      refusedReply(BUDGET_SPENT),
      { type: "agent_settled" },
    ])
    expect(kinds(turn.events).slice(-3)).toEqual(["status", "limit", "settled"])
    expect(turn.events.find(event => event.kind === "limit")).toEqual({
      kind: "limit",
      limit: { window: "budget", exhausted: true, detail: "Pi's budget limit is reached.", reason: "Budget has been exceeded" },
      isTurnRefused: true,
    })
    expect(limitOf(USER_BUDGET_SPENT)).toEqual({ kind: "limit", limit: { window: "budget", exhausted: true, detail: "Pi's budget limit is reached.", reason: "ExceededBudget: User=brian over budget" }, isTurnRefused: true })
  })

  test("LiteLLM's 422 and 400 budget refusals are the same spent budget window", () => {
    const devbox = '422: {"message":"Budget has been exceeded! Key=brian-prs-automation-key (sk-...QwkQ) Current cost: 401.4663133870014, Max budget: 400.0","type":"budget_exceeded","param":null,"code":"422"}'
    const spent = { kind: "limit", limit: { window: "budget", exhausted: true, detail: "Pi's budget limit is reached.", reason: "Budget has been exceeded" }, isTurnRefused: true } as const
    expect(limitOf(devbox)).toEqual(spent)
    expect(limitOf(devbox.replace(/^422/, "400").replace('"code":"422"', '"code":"400"'))).toEqual(spent)
  })

  test("a 4xx naming budget_exceeded is spent even without the budget words", () => {
    expect(limitOf('422: {"message":"key over its limit","type":"budget_exceeded"}')).toMatchObject({ kind: "limit", limit: { window: "budget", exhausted: true } })
  })

  test("a 403 refuses the key like a 401: the account is signed out", () => {
    expect(limitOf('403: {"error":{"message":"Forbidden: key not allowed to call this model"}}')).toEqual({
      kind: "limit",
      limit: { window: "signed_out", exhausted: true, detail: "Pi is signed out." },
      isTurnRefused: true,
    })
  })

  test("a 404 or a model the provider says is not found is a missing model, with the provider's words", () => {
    expect(limitOf('404: {"error":{"message":"Model not found: fireworks/global/deepseek-v9","type":"not_found_error"}}')).toEqual({
      kind: "limit",
      limit: { window: "model_missing", exhausted: true, detail: "Pi's model was not found.", reason: "Model not found: fireworks/global/deepseek-v9" },
      isTurnRefused: true,
    })
    expect(limitOf("The model `deepseek-v9` does not exist or you do not have access to it.")).toMatchObject({ kind: "limit", limit: { window: "model_missing", exhausted: true } })
  })

  test("a 5xx, an overloaded provider or an unreachable one is an outage", () => {
    for (const message of [
      "503 Service Unavailable",
      '502: {"error":{"message":"litellm.BadGatewayError: Fireworks_aiException - BAD_GATEWAY","code":"502"}}',
      '{"type":"error","error":{"type":"overloaded_error","message":"Overloaded"}}',
      "Connection error: read ECONNRESET",
      "connect ECONNREFUSED 127.0.0.1:4000",
    ]) {
      expect(limitOf(message), message).toMatchObject({ kind: "limit", limit: { window: "outage", exhausted: true, detail: "Pi's provider is out." }, isTurnRefused: true })
    }
  })

  test("a timeout word inside a 4xx is not an outage", () => {
    expect(limitOf('400: {"message":"Invalid request: timeout must be positive"}')).toBeUndefined()
  })

  test("a plain 400 or 422 is no account refusal", () => {
    expect(limitOf('400: {"message":"Invalid request: prompt too long"}')).toBeUndefined()
    expect(limitOf('422: {"message":"Unprocessable entity"}')).toBeUndefined()
  })

  test("any other 429 is rate-limited, not a spent budget", () => {
    expect(limitOf("429: rate limited")).toEqual({
      kind: "limit",
      limit: { window: "rate_limited", exhausted: true, detail: "Pi's provider is rate limiting it.", reason: "rate limited" },
      isTurnRefused: true,
    })
  })

  test("a 401 and an expired token are signed out", () => {
    for (const message of ["401: Unauthorized", "Your authentication token has expired. Please try refreshing it."]) {
      expect(limitOf(message)).toEqual({
        kind: "limit",
        limit: { window: "signed_out", exhausted: true, detail: "Pi is signed out." },
        isTurnRefused: true,
      })
    }
  })

  test("the ChatGPT subscription's usage limit is a spent usage window on the account, with pi's words as the reason", () => {
    for (const [message, reason] of [[PI_CHATGPT_USAGE_LIMIT, "You have hit your ChatGPT usage limit (plus plan)"], [PI_CHATGPT_USAGE_LIMIT_NO_RESET, "You have hit your ChatGPT usage limit (pro plan)"]] as const) {
      expect(limitOf(message)).toEqual({
        kind: "limit",
        limit: { window: "usage", exhausted: true, detail: "Pi's ChatGPT subscription usage limit is reached.", reason },
        isTurnRefused: true,
      })
    }
  })

  test("the ChatGPT subscription's expired sign-in and failed token refresh are signed out", () => {
    for (const message of [PI_CHATGPT_TOKEN_EXPIRED, PI_CHATGPT_REFRESH_FAILED]) {
      expect(limitOf(message)).toEqual({
        kind: "limit",
        limit: { window: "signed_out", exhausted: true, detail: "Pi is signed out." },
        isTurnRefused: true,
      })
    }
  })

  test("a retry that answers clears the refusal, and the next turn starts clean", () => {
    const retried = fold([{ type: "agent_start" }, refusedReply(BUDGET_SPENT), answeredReply, { type: "agent_settled" }])
    expect(kinds(retried.events)).not.toContain("limit")
    const refused = fold([{ type: "agent_start" }, refusedReply(BUDGET_SPENT), { type: "agent_settled" }])
    const next = fold([{ type: "agent_start" }, answeredReply, { type: "agent_settled" }], refused.memo)
    expect(kinds(next.events)).not.toContain("limit")
  })

  test("an error that names no key, model or provider trouble is no limit", () => {
    const failed = fold([{ type: "agent_start" }, refusedReply("The extension threw: cannot read property 'x' of undefined"), { type: "agent_settled" }])
    expect(kinds(failed.events)).not.toContain("limit")
  })
})

describe("a turn Pi's provider refused to finish is a provider refusal", () => {
  const erredReply = (errorMessage: string) => ({
    type: "message_end",
    message: { role: "assistant", content: [], stopReason: "error", errorMessage },
  })
  const answeredReply = {
    type: "message_end",
    message: { role: "assistant", content: [{ type: "text", text: "Done." }], stopReason: "stop" },
  }

  test("a turn that ended with finish_reason content_filter speaks a refusal before it settles, and no limit", () => {
    const turn = fold([{ type: "agent_start" }, erredReply("Provider finish_reason: content_filter"), { type: "agent_settled" }])
    expect(kinds(turn.events).slice(-3)).toEqual(["status", "refusal", "settled"])
    expect(turn.events.find(event => event.kind === "refusal")).toEqual({ kind: "refusal", refusal: { reason: "content_filter" } })
    expect(kinds(turn.events)).not.toContain("limit")
  })

  test("any other error is no refusal", () => {
    for (const message of ["500: upstream exploded", "429: rate limited", "Provider finish_reason: length"]) {
      const failed = fold([{ type: "agent_start" }, erredReply(message), { type: "agent_settled" }])
      expect(kinds(failed.events)).not.toContain("refusal")
    }
  })

  test("a retry that answers clears the refusal, and the next turn starts clean", () => {
    const retried = fold([{ type: "agent_start" }, erredReply("Provider finish_reason: content_filter"), answeredReply, { type: "agent_settled" }])
    expect(kinds(retried.events)).not.toContain("refusal")
    const refused = fold([{ type: "agent_start" }, erredReply("Provider finish_reason: content_filter"), { type: "agent_settled" }])
    const next = fold([{ type: "agent_start" }, answeredReply, { type: "agent_settled" }], refused.memo)
    expect(kinds(next.events)).not.toContain("refusal")
  })
})
