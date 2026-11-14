
import { describe, expect, test } from "bun:test"
import { writeFileSync } from "node:fs"
import { join } from "node:path"

import { claudeCode } from "./agents"
import {
  CLAUDE_MEMO0,
  claudeCodeTransport,
  claudeCatalogInventoryFromFrame,
  claudeModelRows,
  claudeProjectSlug,
  claudeProjectDirOf,
  claudeSessionFileOf,
  claudeTranscriptRowsOf,
  PERMISSION_MODES,
  type ClaudeMemo,
} from "./claude-code-transport"
import {
  CLAUDE_APPROVALS_TAPE,
  CLAUDE_APPROVALS_VERDICTS,
  CLAUDE_QUESTION_RESULTS,
  CLAUDE_RATE_LIMIT_REJECTED_UNVERIFIED,
  CLAUDE_RESUME_SESSION_TAIL,
  CLAUDE_RESUME_TAPE,
  CLAUDE_SESSION_LINES,
  CLAUDE_TAPE,
} from "./claude-code-transport.fixtures"
import { CLAUDE_CODE_MODE, claudeCodePresenceFor, DIRECT_CALLS, TEND_SKILL_NAME, tendSkillFor } from "./agent-guidance"
import { decodeConversationAskRequest } from "../../protocol/src/conversation-wire"
import { playFakeProgram } from "./test-support/play-fake-program"
import type { ChildTransport, ConversationAnswer, ConversationEvent } from "./index"

const transport = claudeCodeTransport()
const context = { commandId: "tend-cmd-1" }
const refuse = (message: string): never => { throw new Error(message) }

const fold = (frames: readonly unknown[], memo: unknown = transport.memo0): { events: ConversationEvent[]; memo: unknown } =>
  frames.reduce<{ events: ConversationEvent[]; memo: unknown }>((folded, frame) => {
    const { events, memo: next } = transport.decode(frame, folded.memo)
    return { events: [...folded.events, ...events], memo: next }
  }, { events: [], memo })

const kinds = (events: readonly ConversationEvent[]): string[] => events.map(event => event.kind)
const lineOf = (row: { item: { role: string; parts: readonly { kind: string; text?: string }[] } }): string =>
  `${row.item.role}:${row.item.parts.map(part => (part.kind === "text" ? part.text : part.kind)).join("")}`
const of = <Kind extends ConversationEvent["kind"]>(events: readonly ConversationEvent[], kind: Kind): Extract<ConversationEvent, { kind: Kind }>[] =>
  events.filter((event): event is Extract<ConversationEvent, { kind: Kind }> => event.kind === kind)

const expectDeclineOnly = (decoded: { events: readonly ConversationEvent[]; reply?: readonly unknown[] }, why: string): void => {
  expect(decoded.reply).toBeUndefined()
  const asks = of(decoded.events, "request")
  expect(asks).toHaveLength(1)
  expect(asks[0]!.ask.options).toEqual([{ value: "decline", label: "Decline" }])
  expect(asks[0]!.ask.message).toContain(why)
}

const slice = (from: (frame: Record<string, unknown>) => boolean, to?: (frame: Record<string, unknown>) => boolean): Record<string, unknown>[] => {
  const start = CLAUDE_TAPE.findIndex(from)
  if (start === -1) throw new Error("the tape has no such start")
  const end = to === undefined ? CLAUDE_TAPE.length : CLAUDE_TAPE.findIndex((frame, index) => index > start && to(frame))
  return CLAUDE_TAPE.slice(start, end === -1 ? CLAUDE_TAPE.length : end)
}
const isResult = (frame: Record<string, unknown>) => frame.type === "result"
const isInit = (frame: Record<string, unknown>) => frame.type === "system" && frame.subtype === "init"
const answers = (id: string) => (frame: Record<string, unknown>) =>
  frame.type === "control_response" && (frame.response as Record<string, unknown>).request_id === id


describe("decode folds the recording into Tend's events", () => {
  test("the probe's initialize answers the description and is accepted under its command id", () => {
    const { events, memo } = fold(slice(answers("tend-cmd-1#describe"), isInit))
    expect(kinds(events)).toEqual(["described", "accepted"])
    const described = of(events, "described")[0]!
    expect(described.commandId).toBe("tend-cmd-1")
    expect(described.program.label).toBe("Claude Code")
    const model = described.program.settings!.find(setting => setting.id === "model")
    expect(model).toMatchObject({ kind: "choice", worn: true })
    expect(model?.kind === "choice" ? model.options.map(option => option.value) : []).toEqual(["sonnet", "opus", "haiku"])
    const mode = described.program.settings!.find(setting => setting.id === "permissionMode")
    expect(mode).toMatchObject({ kind: "choice", worn: true, value: "default" })
    expect(mode?.kind === "choice" ? mode.options.map(option => option.value) : []).toEqual(PERMISSION_MODES.map(option => option.value))
    expect(described.program.settings!.find(setting => setting.id === "compact")).toEqual({ id: "compact", label: "Compact the context", kind: "action" })
    expect(described.program.commands!.map(command => command.id)).toContain("compact")
    expect(events[1]).toEqual({ kind: "accepted", commandId: "tend-cmd-1" })
    expect((memo as ClaudeMemo).facts.models).toHaveLength(4)
  })

  test("a result that failed ends the turn on the error before it settles", () => {
    const failed = fold([{ type: "result", subtype: "error_during_execution", is_error: true, errors: ["Invalid API key"], session_id: "s" }])
    expect(kinds(failed.events)).toEqual(["item", "status", "settled", "chips"])
    expect(of(failed.events, "item")[0]!.item.parts).toEqual([{ kind: "note", text: "Invalid API key", note: "error" }])
  })

  test("a result the model refused to finish speaks a provider refusal before it settles; any other stop is none", () => {
    const refused = fold([{ type: "result", subtype: "success", is_error: false, stop_reason: "refusal", result: "", session_id: "s" }])
    expect(kinds(refused.events)).toEqual(["refusal", "status", "settled", "chips"])
    expect(of(refused.events, "refusal")[0]).toEqual({ kind: "refusal", refusal: { reason: "content_filter" } })
    const ended = fold([{ type: "result", subtype: "success", is_error: false, stop_reason: "end_turn", result: "done", session_id: "s" }])
    expect(kinds(ended.events)).not.toContain("refusal")
  })

  test("a turn: init names the session, the replay is the person's item, the paint runs by block, the item is whole, the result settles with chips", () => {
    const turn = fold(slice(isInit, isResult).concat(slice(isResult).slice(0, 1)))
    expect(kinds(turn.events)).toEqual([
      "resume", "described",
      "item",
      "status",
      "delta", "delta", "delta",
      "item",
      "status", "settled", "chips",
    ])
    expect(turn.events[0]).toEqual({ kind: "resume", resume: { sessionId: "88888888-8888-4888-8888-888888888888", cwd: "/work/app" } })
    const user = of(turn.events, "item")[0]!
    expect(user.item.role).toBe("user")
    expect(user.item.parts).toEqual([{ kind: "text", text: "What is the secret word? Answer with the word only." }])
    expect(user.cursor).toBe("23e05c8e-aea8-4173-bf55-453188d1d60f")
    expect(of(turn.events, "delta").map(event => event.delta)).toEqual([
      { part: 0, op: "open", body: { kind: "text", text: "" } },
      { part: 0, op: "append", text: "mar" },
      { part: 0, op: "append", text: "malade" },
    ])
    const agent = of(turn.events, "item")[1]!
    expect(agent.item.role).toBe("agent")
    expect(agent.item.parts).toEqual([{ kind: "text", text: "marmalade" }])
    expect(typeof agent.cursor).toBe("string")
    expect(of(turn.events, "status").map(event => event.status)).toEqual(["running", "idle"])
    const chips = of(turn.events, "chips")[0]!.chips
    expect(chips.find(chip => chip.id === "context")).toEqual({ id: "context", label: "context", value: "29.1k / 1m (3%)" })
    expect(chips.find(chip => chip.label === "cost")).toEqual({ label: "cost", value: "$0.04" })
    expect((turn.memo as ClaudeMemo).status).toBe("idle")
  })

  test("a tool behind a permission request: the tool paints on its own block, the request is a permission ask, the allow is proven, the result is a tool item", () => {
    const frames = slice(answers("tend-cmd-3#describe"), (frame) => frame.type === "control_response" && (frame.response as Record<string, unknown>).request_id === "tend-cmd-6#configure")
    const { events, memo } = fold(frames)
    const items = of(events, "item")
    expect(items.map(event => event.item.role)).toEqual(["user", "agent", "tool", "agent"])
    expect(items[1]!.item.parts).toEqual([{ kind: "tool", callId: "toolu_01GWBnvyA5C8vYENvacd6iRY", name: "Write", input: { file_path: "/work/app/note.txt", content: "hello from tend\n" }, state: "running" }])
    const opens = of(events, "delta").filter(event => event.delta.op === "open").map(event => event.delta)
    expect(opens).toEqual([
      { part: 0, op: "open", body: { kind: "thinking", text: "" } },
      { part: 1, op: "open", body: { kind: "tool", callId: "toolu_01GWBnvyA5C8vYENvacd6iRY", name: "Write", state: "running" } },
      { part: 0, op: "open", body: { kind: "text", text: "" } },
    ])
    const ask = of(events, "request")[0]!.ask
    expect(ask).toMatchObject({
      requestId: "678b0702-425e-4c11-bab5-c9827d7c669f",
      kind: "permission",
      title: "Write",
      message: "note.txt",
      options: [
        { value: "allow", label: "Allow" },
        { value: "allow-session", label: "Allow, and stop asking this session", description: "Keeps the rule Claude Code suggests (the acceptEdits mode) until this program exits; nothing is saved." },
        { value: "deny", label: "Deny" },
      ],
    })
    expect(ask.detail).toMatchObject({ request_id: ask.requestId, tool_name: "Write", tool_use_id: "toolu_01GWBnvyA5C8vYENvacd6iRY", permission_suggestions: [{ type: "setMode", mode: "acceptEdits", destination: "session" }] })
    expect(of(events, "accepted").map(event => event.commandId)).toEqual(["tend-cmd-3", "tend-cmd-5"])
    expect(of(events, "described").filter(event => event.commandId !== undefined).map(event => event.commandId)).toEqual(["tend-cmd-3"])
    expect(items[2]!.item.parts).toEqual([{ kind: "tool", callId: "toolu_01GWBnvyA5C8vYENvacd6iRY", name: "Write", state: "done", output: "File created successfully at: /work/app/note.txt (file state is current in your context — no need to Read it back)" }])
    expect(items[3]!.item.parts).toEqual([{ kind: "text", text: "done" }])
    expect((memo as ClaudeMemo).tools).toEqual({})
  })

  test("configure: a mode set is the facts moving, a model the program lacks is refused in its words, a model set is accepted", () => {
    const { events } = fold(slice(answers("tend-cmd-6#configure"), isInit))
    expect(kinds(events)).toEqual(["described", "accepted", "refused", "accepted"])
    expect(of(events, "described")[0]!.program.settings!.find(setting => setting.id === "permissionMode")).toMatchObject({ value: "acceptEdits" })
    expect(events[1]).toEqual({ kind: "accepted", commandId: "tend-cmd-6" })
    expect(events[2]).toEqual({ kind: "refused", commandId: "tend-cmd-7", message: "Model 'no-such-model-zzz' not found" })
    expect(events[3]).toEqual({ kind: "accepted", commandId: "tend-cmd-8" })
  })

  test("an interrupted turn: the abort is accepted, the interruption is an aborted note, the result settles without an error note", () => {
    const start = CLAUDE_TAPE.findIndex(frame => frame.type === "user" && JSON.stringify(frame).includes("numbers from 1 to 400"))
    const frames = CLAUDE_TAPE.slice(start, CLAUDE_TAPE.findIndex((frame, index) => index > start && isResult(frame)) + 1)
    const { events } = fold(frames, { ...CLAUDE_MEMO0, status: "idle" })
    expect(of(events, "accepted")).toEqual([{ kind: "accepted", commandId: "tend-cmd-10" }])
    const items = of(events, "item")
    expect(items.map(event => event.item.role)).toEqual(["user", "note"])
    expect(items[1]!.item.parts).toEqual([{ kind: "note", text: "[Request interrupted by user]", note: "aborted" }])
    expect(kinds(events).filter(kind => kind === "status")).toEqual(["status", "status"])
    expect(of(events, "status").map(event => event.status)).toEqual(["running", "idle"])
  })

  test("a manual compaction: the program's busy word on the pill, the summary as a compaction note, the command's echo dropped, a settle", () => {
    const start = CLAUDE_TAPE.findIndex(frame => frame.type === "system" && frame.subtype === "status" && frame.status === "compacting")
    const frames = CLAUDE_TAPE.slice(start, CLAUDE_TAPE.findIndex((frame, index) => index > start && isResult(frame)) + 1)
    const { events } = fold(frames)
    expect(of(events, "status").map(event => ({ status: event.status, busy: event.busy }))).toEqual([
      { status: "running", busy: "compacting" },
      { status: "running", busy: undefined },
      { status: "idle", busy: undefined },
    ])
    const items = of(events, "item")
    expect(items).toHaveLength(1)
    expect(items[0]!.item.role).toBe("note")
    expect(items[0]!.item.parts[0]).toMatchObject({ kind: "note", note: "compaction", text: expect.stringContaining("This session is being continued") })
    expect(kinds(events).at(-2)).toBe("settled")
  })

  test("the whole tape, at once: statuses alternate, no refusal but the model's, and the memo weighs a turn", () => {
    const { events, memo } = fold(CLAUDE_TAPE)
    expect(of(events, "refused")).toEqual([{ kind: "refused", commandId: "tend-cmd-7", message: "Model 'no-such-model-zzz' not found" }])
    expect(of(events, "accepted").map(event => event.commandId)).toEqual(["tend-cmd-1", "tend-cmd-3", "tend-cmd-5", "tend-cmd-6", "tend-cmd-8", "tend-cmd-10"])
    expect(of(events, "settled")).toHaveLength(5)
    expect(of(events, "request")).toHaveLength(1)
    expect(of(events, "statusLine")).toEqual([])
    expect(Buffer.byteLength(JSON.stringify(memo))).toBeLessThan(8 * 1024)
  })

  test("the program's own narration is the hand line, and the next message clears it", () => {
    const { events } = fold([
      { type: "system", subtype: "task_summary", detail: "Writing note.txt", uuid: "a", session_id: "s" },
      { type: "system", subtype: "post_turn_summary", summarizes_uuid: "b", status_category: "completed", status_detail: "replied with 'pong'", needs_action: "", uuid: "c", session_id: "s" },
      { type: "stream_event", event: { type: "message_start", message: { model: "claude-sonnet-5", id: "m", role: "assistant", content: [], usage: { input_tokens: 1 } } }, session_id: "s", parent_tool_use_id: null, uuid: "d" },
    ])
    expect(of(events, "statusLine").map(event => event.text)).toEqual(["Writing note.txt", "replied with 'pong'", null])
  })

  test("strangers yield nothing and leave the memo alone", () => {
    for (const stranger of [
      { type: "active_goal", value: null, uuid: "x" },
      { type: "autocompact_state", value: { enabled: true } },
      { type: "rate_limit_event", rate_limit_info: {} },
      { type: "rate_limit_event", rate_limit_info: { status: "allowed", resetsAt: 1790132400, rateLimitType: "seven_day" } },
      { type: "system", subtype: "thinking_tokens", estimated_tokens: 50 },
      { type: "system", subtype: "background_tasks_changed", tasks: [] },
      { type: "stream_event", event: { type: "content_block_delta", index: 9, delta: { type: "text_delta", text: "never opened" } } },
      { type: "user", message: { role: "user", content: "hello from a subagent" }, parent_tool_use_id: "toolu_parent" },
      "not a frame",
      null,
    ]) {
      expect(transport.decode(stranger, CLAUDE_MEMO0)).toEqual({ events: [], memo: CLAUDE_MEMO0 })
    }
  })

  test("the program's own background tasks are counted open, kept through progress, and closed by notification", () => {
    const opened = transport.decode({ type: "system", subtype: "task_started", task_id: "t1", task_type: "local_agent" }, CLAUDE_MEMO0)
    expect(opened.events).toEqual([{ kind: "background", tasks: 1 }])
    const stillOpen = transport.decode({ type: "system", subtype: "task_progress", task_id: "t1" }, opened.memo)
    expect(stillOpen).toEqual({ events: [], memo: opened.memo })
    const closed = transport.decode({ type: "system", subtype: "task_notification", task_id: "t1", status: "completed" }, stillOpen.memo)
    expect(closed.events).toEqual([{ kind: "background", tasks: 0 }])
    expect((closed.memo as ClaudeMemo).tasks).toEqual([])
  })

  test("a task_updated to a terminal status closes the task, and a late notification is silent", () => {
    const opened = transport.decode({ type: "system", subtype: "task_started", task_id: "t1", task_type: "local_agent" }, CLAUDE_MEMO0)
    const updated = transport.decode({ type: "system", subtype: "task_updated", task_id: "t1", patch: { status: "failed" } }, opened.memo)
    expect(updated.events).toEqual([{ kind: "background", tasks: 0 }])
    const notification = transport.decode({ type: "system", subtype: "task_notification", task_id: "t1", status: "completed" }, updated.memo)
    expect(notification).toEqual({ events: [], memo: updated.memo })
  })

  test("two open tasks report their count and close one at a time", () => {
    const first = transport.decode({ type: "system", subtype: "task_started", task_id: "t1" }, CLAUDE_MEMO0)
    const second = transport.decode({ type: "system", subtype: "task_started", task_id: "t2" }, first.memo)
    expect(second.events).toEqual([{ kind: "background", tasks: 2 }])
    const closed = transport.decode({ type: "system", subtype: "task_updated", task_id: "t1", patch: { status: "stopped" } }, second.memo)
    expect(closed.events).toEqual([{ kind: "background", tasks: 1 }])
  })
})

describe("a rate_limit_event is a usage limit", () => {
  test("the recorded allowed_warning is a limit not yet reached, with its window, reset and utilization", () => {
    const warning = CLAUDE_APPROVALS_TAPE.find(frame => frame.type === "rate_limit_event")
    expect(transport.decode(warning, CLAUDE_MEMO0)).toEqual({
      events: [{ kind: "limit", limit: {
        window: "seven_day",
        resetsAt: "2026-09-23T03:00:00.000Z",
        utilization: 0.42,
        exhausted: false,
        detail: "Claude Code's seven_day limit is 42% used.",
      } }],
      memo: CLAUDE_MEMO0,
    })
  })

  test("rejected (UNVERIFIED: never recorded) is the limit exhausted and the request it answered refused", () => {
    expect(of(transport.decode(CLAUDE_RATE_LIMIT_REJECTED_UNVERIFIED, CLAUDE_MEMO0).events, "limit")).toEqual([{ kind: "limit", limit: {
      window: "five_hour",
      resetsAt: "2026-09-16T16:20:00.000Z",
      utilization: 1,
      exhausted: true,
      detail: "Claude Code's five_hour limit is reached.",
    }, isTurnRefused: true }])
  })

  test("a signed-out assistant frame says so and reports a refused, exhausted signed_out limit; a plain API error only says so", () => {
    const frame = (error: string) => ({ type: "assistant", error, is_api_error_message: true, message: { role: "assistant", content: [{ type: "text", text: "Please run /login" }] } })
    const signedOut = transport.decode(frame("authentication_failed"), CLAUDE_MEMO0).events
    expect(of(signedOut, "item").map(event => event.item.parts)).toEqual([[{ kind: "note", text: "Please run /login", note: "system" }]])
    expect(of(signedOut, "limit")).toEqual([
      { kind: "limit", limit: { window: "signed_out", exhausted: true, detail: "Claude Code is signed out: Please run /login" }, isTurnRefused: true },
    ])
    const plainError = { type: "assistant", error: "invalid_request", is_api_error_message: true, message: { role: "assistant", content: [{ type: "text", text: "API Error: 400 prompt is too long" }] } }
    expect(of(transport.decode(plainError, CLAUDE_MEMO0).events, "limit")).toEqual([])
  })

  test("a model the API says is missing is a refused model_missing limit; a 5xx or an overloaded API is a refused outage", () => {
    const frame = (error: string, text: string) => ({ type: "assistant", error, is_api_error_message: true, message: { role: "assistant", content: [{ type: "text", text }] } })
    const windowOf = (error: string, text: string) => of(transport.decode(frame(error, text), CLAUDE_MEMO0).events, "limit").map(event => [event.limit.window, event.limit.exhausted, event.isTurnRefused])
    expect(windowOf("unknown", 'API Error: 404 {"type":"error","error":{"type":"not_found_error","message":"model: claude-opus-9"}}')).toEqual([["model_missing", true, true]])
    expect(windowOf("unknown", "There's an issue with the selected model (claude-opus-9). It may not exist or you may not have access to it. Run /model to pick a different model.")).toEqual([["model_missing", true, true]])
    expect(windowOf("server_error", "API Error: 500 Internal server error")).toEqual([["outage", true, true]])
    expect(windowOf("unknown", 'API Error: 529 {"type":"error","error":{"type":"overloaded_error","message":"Overloaded"}}')).toEqual([["outage", true, true]])
  })

  const EXPIRED_SIGN_IN_TEXTS = [
    "Not logged in · Please run /login",
    "Login expired · Please run /login",
    "OAuth token revoked · Please run /login",
    "Authentication required · Sign in again to continue",
    "Failed to authenticate: OAuth session expired and could not be refreshed",
    "Failed to authenticate: OAuth token revoked. Please log in again or contact your administrator.",
    "API Error: 401 {\"type\":\"error\",\"error\":{\"type\":\"authentication_error\",\"message\":\"OAuth token has expired. Please obtain a new token or refresh your existing token.\"}}",
    "API Error: 401 {\"type\":\"error\",\"error\":{\"type\":\"authentication_error\",\"message\":\"OAuth access token has been revoked\"}}",
    "API Error: 403 {\"type\":\"error\",\"error\":{\"type\":\"permission_error\",\"message\":\"OAuth token has been revoked\"}}",
    "API Error: 401 {\"type\":\"error\",\"error\":{\"type\":\"authentication_error\",\"message\":\"Invalid bearer token\"}}",
  ]

  for (const text of EXPIRED_SIGN_IN_TEXTS) {
    test(`an assistant error saying "${text.slice(0, 48)}" is a signed-out limit whatever its error code`, () => {
      const frame = { type: "assistant", error: "unknown", is_api_error_message: true, message: { role: "assistant", content: [{ type: "text", text }] } }
      expect(of(transport.decode(frame, CLAUDE_MEMO0).events, "limit").map(event => [event.limit.window, event.limit.exhausted, event.isTurnRefused])).toEqual([["signed_out", true, true]])
    })

    test(`a failed result saying "${text.slice(0, 48)}" with no assistant error before it is a signed-out limit`, () => {
      const result = { type: "result", subtype: "error_during_execution", is_error: true, errors: [text], session_id: "s" }
      expect(of(transport.decode(result, CLAUDE_MEMO0).events, "limit").map(event => event.limit.window)).toEqual(["signed_out"])
    })
  }

  test("a signed-out assistant error and the failed result that ends its turn report one signed-out limit, not two", () => {
    const text = "Login expired · Please run /login"
    const assistant = transport.decode({ type: "assistant", error: "authentication_failed", is_api_error_message: true, message: { role: "assistant", content: [{ type: "text", text }] } }, CLAUDE_MEMO0)
    const result = transport.decode({ type: "result", subtype: "error_during_execution", is_error: true, result: text, session_id: "s" }, assistant.memo)
    expect([...of(assistant.events, "limit"), ...of(result.events, "limit")]).toHaveLength(1)
    expect(of(transport.decode({ type: "result", subtype: "error_during_execution", is_error: true, result: text, session_id: "s" }, result.memo).events, "limit")).toHaveLength(1)
  })

  test("a refresh another process is running is not a sign-out", () => {
    const text = "Could not refresh your login because another Claude Code process is refreshing it (or exited mid-refresh) · Try again in a minute"
    const frame = { type: "assistant", error: "unknown", is_api_error_message: true, message: { role: "assistant", content: [{ type: "text", text }] } }
    expect(of(transport.decode(frame, CLAUDE_MEMO0).events, "limit")).toEqual([])
  })

  test("the provider's rate_limit words name the kind of limit and its reason, kept on the limit the turn already reported", () => {
    const spent = { type: "assistant", error: "rate_limit", is_api_error_message: true, message: { role: "assistant", content: [{ type: "text", text: "You've hit your individual spend limit · run /usage-credits to ask your admin for a higher limit · your 5-hour limit resets 11:20am (UTC)" }] } }
    const alone = of(transport.decode(spent, CLAUDE_MEMO0).events, "limit")
    expect(alone).toEqual([{ kind: "limit", limit: {
      window: "usage", exhausted: true, detail: "Claude Code's usage limit is reached.",
      kind: "individual spend limit", reason: "You've hit your individual spend limit",
    }, isTurnRefused: true }])
    const after = transport.decode(spent, transport.decode(CLAUDE_RATE_LIMIT_REJECTED_UNVERIFIED, CLAUDE_MEMO0).memo).events
    expect(of(after, "limit")).toEqual([{ kind: "limit", limit: {
      window: "five_hour", resetsAt: "2026-09-16T16:20:00.000Z", utilization: 1, exhausted: true,
      detail: "Claude Code's five_hour limit is reached.",
      kind: "individual spend limit", reason: "You've hit your individual spend limit",
    }, isTurnRefused: true }])
    const before = transport.decode(CLAUDE_RATE_LIMIT_REJECTED_UNVERIFIED, transport.decode(spent, CLAUDE_MEMO0).memo).events
    expect(of(before, "limit").map(event => [event.limit.window, event.limit.kind, event.limit.reason])).toEqual([["five_hour", "individual spend limit", "You've hit your individual spend limit"]])
  })

  test("a limit naming no window or reset still reports what it states", () => {
    expect(of(transport.decode({ type: "rate_limit_event", rate_limit_info: { status: "rejected" } }, CLAUDE_MEMO0).events, "limit")).toEqual([
      { kind: "limit", limit: { window: "usage", exhausted: true, detail: "Claude Code's usage limit is reached." }, isTurnRefused: true },
    ])
  })
})


const permissionRequest = {
  type: "control_request",
  request_id: "793507f4-e36d-45ba-b396-00104555aecb",
  request: {
    subtype: "can_use_tool", tool_name: "Bash", display_name: "Bash",
    input: { command: "printf 'hello from tend\\n' > note.txt && cat note.txt", description: "Create note.txt with required content" },
    description: "Create note.txt with required content",
    permission_suggestions: [
      { type: "addRules", rules: [{ toolName: "Bash", ruleContent: "printf 'hello from tend\\n' > note.txt && cat note.txt" }], behavior: "allow", destination: "localSettings" },
      { type: "addDirectories", directories: ["/work/app"], destination: "session" },
    ],
    blocked_path: "/work/app/note.txt", tool_use_id: "toolu_01BmL8moqXAC3uJzRRXYXKtB",
  },
}
const questionRequest = {
  type: "control_request",
  request_id: "c3f880f4-52fd-429e-b4ae-9c093d863199",
  request: {
    subtype: "can_use_tool", tool_name: "AskUserQuestion", display_name: "AskUserQuestion",
    input: { questions: [{ question: "Which fruit do you prefer?", header: "Fruit", options: [{ label: "Apples", description: "Crisp" }, { label: "Bananas", description: "Soft" }], multiSelect: false }] },
    tool_use_id: "toolu_01NP5K7z8Vp7LE4a51Pvryfw", requires_user_interaction: true,
  },
}

describe("an approval is a Tend ask, and the desk's answer is the program's verdict", () => {
  test("a Bash approval: the verdicts are allow, allow for this session, allow and save (naming the file the suggested rule goes to), deny; the command is the message", () => {
    const { events } = transport.decode(permissionRequest, CLAUDE_MEMO0)
    const ask = of(events, "request")[0]!.ask
    expect(ask.kind).toBe("permission")
    expect(ask.title).toBe("Bash")
    expect(ask.message).toBe("Create note.txt with required content")
    expect(ask.options!.map(option => option.value)).toEqual(["allow", "allow-session", "allow-always", "deny"])
    expect(ask.options!.find(option => option.value === "allow-always")!.description).toBe("Saves the rule Claude Code suggests (allow Bash(printf 'hello from tend\\n' > note.txt && cat note.txt); access to /work/app) to .claude/settings.local.json in the working directory.")
    expect(ask.options!.find(option => option.value === "allow-session")!.description).toContain("nothing is saved")
    const answer = (kind: "choice" | "text" | "cancelled", value: string) => transport.encode({
      kind: "respond", requestId: ask.requestId, detail: ask.detail,
      answer: kind === "choice" ? { kind, value } : kind === "text" ? { kind, text: value } : { kind },
    }, { commandId: "tend-cmd-9" })
    expect(answer("choice", "allow")).toEqual([
      { type: "control_response", response: { subtype: "success", request_id: ask.requestId, response: { behavior: "allow" } } },
      { type: "control_request", request_id: "tend-cmd-9#respond", request: { subtype: "initialize" } },
    ])
    expect(answer("choice", "allow-always")[0]).toEqual({ type: "control_response", response: { subtype: "success", request_id: ask.requestId, response: {
      behavior: "allow", updatedPermissions: permissionRequest.request.permission_suggestions,
    } } })
    expect(answer("choice", "allow-session")[0]).toEqual({ type: "control_response", response: { subtype: "success", request_id: ask.requestId, response: {
      behavior: "allow", updatedPermissions: permissionRequest.request.permission_suggestions.map((suggestion: Record<string, unknown>) => ({ ...suggestion, destination: "session" })),
    } } })
    expect(answer("choice", "deny")[0]).toEqual({ type: "control_response", response: { subtype: "success", request_id: ask.requestId, response: { behavior: "deny", message: "The person declined this request." } } })
    expect(answer("text", "not now, explain first")[0]).toEqual({ type: "control_response", response: { subtype: "success", request_id: ask.requestId, response: { behavior: "deny", message: "not now, explain first" } } })
    expect(answer("cancelled", "")[0]).toMatchObject({ response: { response: { behavior: "deny" } } })
    expect(() => answer("choice", "yes")).toThrow(/allow, allow-session, allow-always or deny/)
  })

  test("an ask the program marks suppress_always_allow_rule offers only allow and deny, and a rule verdict for it is refused", () => {
    const wholeTool = { ...permissionRequest, request_id: "suppressed-1", request: {
      ...permissionRequest.request,
      permission_suggestions: [{ type: "addRules", rules: [{ toolName: "Bash" }], behavior: "allow", destination: "localSettings" }],
      suppress_always_allow_rule: true,
    } }
    const ask = of(transport.decode(wholeTool, CLAUDE_MEMO0).events, "request")[0]!.ask
    expect(ask.options!.map(option => option.value)).toEqual(["allow", "deny"])
    const answer = (value: string) => transport.encode({ kind: "respond", requestId: ask.requestId, detail: ask.detail, answer: { kind: "choice", value } }, { commandId: "tend-cmd-9" })
    expect(answer("allow")[0]).toEqual({ type: "control_response", response: { subtype: "success", request_id: "suppressed-1", response: { behavior: "allow" } } })
    expect(() => answer("allow-always")).toThrow(/offers no rule to keep/)
    expect(() => answer("allow-session")).toThrow(/offers no rule to keep/)
    expect(answer("deny")[0]).toMatchObject({ response: { response: { behavior: "deny" } } })
  })

  test("a whole-tool rule the program does not suppress says so in the option: the person sees what one press would save", () => {
    const wholeTool = { ...permissionRequest, request: {
      ...permissionRequest.request,
      permission_suggestions: [{ type: "addRules", rules: [{ toolName: "Bash" }], behavior: "allow", destination: "userSettings" }],
    } }
    const ask = of(transport.decode(wholeTool, CLAUDE_MEMO0).events, "request")[0]!.ask
    expect(ask.options!.find(option => option.value === "allow-always")!.description)
      .toBe("Saves the rule Claude Code suggests (allow Bash (every use)) to your user settings (~/.claude/settings.json).")
    expect(ask.options!.find(option => option.value === "allow-session")!.description)
      .toBe("Keeps the rule Claude Code suggests (allow Bash (every use)) until this program exits; nothing is saved.")
  })

  test("a permission without a suggested rule offers no allow-always; a Write names its file", () => {
    const { events } = transport.decode({ type: "control_request", request_id: "r1", request: { subtype: "can_use_tool", tool_name: "Write", display_name: "Write", input: { file_path: "/work/app/a.txt", content: "x" }, tool_use_id: "t1" } }, CLAUDE_MEMO0)
    const ask = of(events, "request")[0]!.ask
    expect(ask.options!.map(option => option.value)).toEqual(["allow", "deny"])
    expect(ask.message).toBe("Write /work/app/a.txt")
  })

  test("AskUserQuestion with one question is a select that takes the person's words; the answer rides updatedInput", () => {
    const { events } = transport.decode(questionRequest, CLAUDE_MEMO0)
    const ask = of(events, "request")[0]!.ask
    expect(ask).toMatchObject({ kind: "select", title: "Fruit", message: "Which fruit do you prefer?", allowFreeform: true })
    expect(ask.options).toEqual([{ value: "Apples", label: "Apples", description: "Crisp" }, { value: "Bananas", label: "Bananas", description: "Soft" }])
    const chosen = transport.encode({ kind: "respond", requestId: ask.requestId, detail: ask.detail, answer: { kind: "choice", value: "Bananas" } }, { commandId: "tend-cmd-2" })
    expect(chosen[0]).toEqual({ type: "control_response", response: { subtype: "success", request_id: ask.requestId, response: {
      behavior: "allow", updatedInput: { ...questionRequest.request.input, answers: { "Which fruit do you prefer?": "Bananas" } },
    } } })
    const words = transport.encode({ kind: "respond", requestId: ask.requestId, detail: ask.detail, answer: { kind: "text", text: "neither, grapes" } }, { commandId: "tend-cmd-2" })
    expect(words[0]).toMatchObject({ response: { response: { behavior: "allow", updatedInput: { answers: { "Which fruit do you prefer?": "neither, grapes" } } } } })
    const dismissed = transport.encode({ kind: "respond", requestId: ask.requestId, detail: ask.detail, answer: { kind: "cancelled" } }, { commandId: "tend-cmd-2" })
    expect(dismissed[0]).toMatchObject({ response: { response: { behavior: "deny" } } })
  })

  test("AskUserQuestion with several questions is one questions group, each answered on its own", () => {
    const two = { ...questionRequest, request: { ...questionRequest.request, input: { questions: [
      { question: "What should the note say?", header: "Words", options: [{ label: "Nothing", description: "Leave it empty" }], multiSelect: false },
      { question: "And its title?", header: "Title", options: [], multiSelect: false },
    ] } } }
    const { events } = transport.decode(two, CLAUDE_MEMO0)
    const ask = of(events, "request")[0]!.ask
    expect(ask.kind).toBe("questions")
    const questions = ask.questions ?? []
    expect(questions.map(question => question.id)).toEqual(["q1", "q2"])
    expect(questions[0]).toMatchObject({ kind: "select", title: "Words", message: "What should the note say?", allowFreeform: true, options: [{ value: "Nothing", label: "Nothing", description: "Leave it empty" }] })
    expect(questions[1]).toMatchObject({ kind: "select", title: "Title", message: "And its title?" })
    expect(decodeConversationAskRequest(ask, "ask", refuse).kind).toBe("questions")
    expect(() => transport.encode({ kind: "respond", requestId: ask.requestId, detail: ask.detail, answer: { kind: "answers", answers: [
      { questionId: "q1", answer: { kind: "choice", value: "Nothing" } },
    ] } }, { commandId: "tend-cmd-2" })).toThrow(/every one/)
    expect(() => transport.encode({ kind: "respond", requestId: ask.requestId, detail: ask.detail, answer: { kind: "answers", answers: [
      { questionId: "q1", answer: { kind: "choice", value: "Nothing" } },
      { questionId: "q9", answer: { kind: "text", text: "elsewhere" } },
    ] } }, { commandId: "tend-cmd-2" })).toThrow(/no question "q9"/)
    const answered = transport.encode({ kind: "respond", requestId: ask.requestId, detail: ask.detail, answer: { kind: "answers", answers: [
      { questionId: "q1", answer: { kind: "choice", value: "Nothing" } },
      { questionId: "q2", answer: { kind: "text", text: "its title" } },
    ] } }, { commandId: "tend-cmd-2" })
    expect(answered[0]).toMatchObject({ response: { response: { behavior: "allow", updatedInput: { answers: { "What should the note say?": "Nothing", "And its title?": "its title" } } } } })
  })

  test("a multiSelect question sends its labels as one comma-joined string, the program's own spelling, and a single question takes custom text", () => {
    const multi = { ...questionRequest, request: { ...questionRequest.request, input: { questions: [
      { question: "Which fruits?", header: "Fruits", options: [{ label: "Apples, ripe" }, { label: "Bananas" }], multiSelect: true },
    ] } } }
    const ask = of(transport.decode(multi, CLAUDE_MEMO0).events, "request")[0]!.ask
    expect(ask).toMatchObject({ kind: "select", multiple: true })
    const many = transport.encode({ kind: "respond", requestId: ask.requestId, detail: ask.detail, answer: { kind: "choices", values: ["Apples, ripe", "Bananas"] } }, context)
    expect(many[0]).toMatchObject({ response: { response: { behavior: "allow", updatedInput: { answers: { "Which fruits?": "Apples, ripe, Bananas" } } } } })
    const custom = transport.encode({ kind: "respond", requestId: ask.requestId, detail: ask.detail, answer: { kind: "text", text: "grapes, seedless" } }, context)
    expect(custom[0]).toMatchObject({ response: { response: { behavior: "allow", updatedInput: { answers: { "Which fruits?": "grapes, seedless" } } } } })
  })

  test("answers keyed by the question's own words are own properties even for prototype names", () => {
    const askFor = (questions: readonly Record<string, unknown>[]) => {
      const request = { ...questionRequest, request: { ...questionRequest.request, input: { ...questionRequest.request.input, questions } } }
      return of(transport.decode(request, CLAUDE_MEMO0).events, "request")[0]!.ask
    }
    const wireOf = (ask: ReturnType<typeof askFor>, answer: ConversationAnswer): Record<string, unknown> => {
      const [frame] = transport.encode({ kind: "respond", requestId: ask.requestId, detail: ask.detail, answer }, context)
      return JSON.parse(JSON.stringify(frame)) as Record<string, unknown>
    }
    const updatedInputOf = (frame: Record<string, unknown>): Record<string, unknown> => {
      const wrapper = frame.response as Record<string, unknown>
      const response = wrapper.response as Record<string, unknown>
      return response.updatedInput as Record<string, unknown>
    }
    const answersOf = (frame: Record<string, unknown>): Record<string, unknown> =>
      updatedInputOf(frame).answers as Record<string, unknown>

    const prototypeNames = ["__proto__", "constructor", "toString"] as const
    for (const name of prototypeNames) {
      const asked = [{ question: name, header: "Name", options: [{ label: "Option" }], multiSelect: false }]
      const text = `the answer to ${name}`
      const frame = wireOf(askFor(asked), { kind: "text", text })
      const answers = answersOf(frame)
      expect(Object.keys(answers)).toEqual([name])
      expect(Object.hasOwn(answers, name)).toBe(true)
      expect(Object.getOwnPropertyDescriptor(answers, name)?.value).toBe(text)
      expect(JSON.stringify(frame)).toContain(text)
      expect(updatedInputOf(frame).questions).toEqual(asked)
    }

    const names = prototypeNames.map((name, index) => ({ question: name, header: `Header ${String(index)}`, options: [{ label: "Option" }], multiSelect: false }))
    const groupedFrame = wireOf(askFor(names), {
      kind: "answers",
      answers: prototypeNames.map((name, index) => ({ questionId: `q${String(index + 1)}`, answer: { kind: "text" as const, text: `chosen: ${name}` } })),
    })
    const groupedAnswers = answersOf(groupedFrame)
    expect(Object.keys(groupedAnswers)).toEqual([...prototypeNames])
    for (const name of prototypeNames) {
      expect(Object.hasOwn(groupedAnswers, name)).toBe(true)
      expect(Object.getOwnPropertyDescriptor(groupedAnswers, name)?.value).toBe(`chosen: ${name}`)
      expect(JSON.stringify(groupedFrame)).toContain(`chosen: ${name}`)
    }
    expect(updatedInputOf(groupedFrame).questions).toEqual(names)

    const multi = askFor([{ question: "Which fruits?", header: "Fruits", options: [{ label: "Apples, ripe" }, { label: "Bananas" }], multiSelect: true }])
    const multiFrame = wireOf(multi, { kind: "choices", values: ["Apples, ripe", "Bananas"] })
    expect(answersOf(multiFrame)["Which fruits?"]).toBe("Apples, ripe, Bananas")
    expect(JSON.stringify(multiFrame)).toContain("Apples, ripe")
    expect(updatedInputOf(multiFrame).questions).toEqual([{ question: "Which fruits?", header: "Fruits", options: [{ label: "Apples, ripe" }, { label: "Bananas" }], multiSelect: true }])
  })

  test("a question with supplied non-array options or a nonboolean multi-select is never asked part-way: a decline-only ask the person answers", () => {
    const group = (questions: unknown) => ({ ...questionRequest, request: { ...questionRequest.request, input: { questions } } })
    const refusedAsSingle = (question: Record<string, unknown>) => expectDeclineOnly(transport.decode(group([question]), CLAUDE_MEMO0), "Tend cannot read")
    refusedAsSingle({ question: "Options?", options: "not an array" })
    refusedAsSingle({ question: "Options?", options: { label: "not an array" } })
    refusedAsSingle({ question: "Select?", multiSelect: "yes" })
    refusedAsSingle({ question: "Select?", multiSelect: 1 })

    const valid = { question: "Valid?", options: [{ label: "One" }], multiSelect: false }
    const invalidMember = { question: "Bad?", options: 7 }
    expectDeclineOnly(transport.decode(group([valid, invalidMember]), CLAUDE_MEMO0), "Bad?")
    expectDeclineOnly(transport.decode(group([invalidMember, valid]), CLAUDE_MEMO0), "Bad?")

    const invalidMulti = { question: "Bad multi?", multiSelect: "sometimes" }
    expectDeclineOnly(transport.decode(group([valid, invalidMulti]), CLAUDE_MEMO0), "Bad multi?")
  })

  test("a question with no options still asks freeform and valid boolean multi-selects stay valid", () => {
    const group = (questions: unknown) => ({ ...questionRequest, request: { ...questionRequest.request, input: { questions } } })
    const single = transport.decode(group([{ question: "Anything?", header: "Anything" }]), CLAUDE_MEMO0)
    const ask = of(single.events, "request")[0]!.ask
    expect(ask).toMatchObject({ kind: "select", message: "Anything?", allowFreeform: true })
    expect(ask.options).toEqual([])
    const text = transport.encode({ kind: "respond", requestId: ask.requestId, detail: ask.detail, answer: { kind: "text", text: "my own words" } }, context)
    expect(text[0]).toMatchObject({ response: { response: { updatedInput: { answers: { "Anything?": "my own words" } } } } })

    const multi = transport.decode(group([{ question: "Many?", options: [{ label: "One", description: "the first" }], multiSelect: true }]), CLAUDE_MEMO0)
    const multiAsk = of(multi.events, "request")[0]!.ask
    expect(multiAsk).toMatchObject({ kind: "select", multiple: true })
    expect(multiAsk.options).toEqual([{ value: "One", label: "One", description: "the first" }])
    const many = transport.encode({ kind: "respond", requestId: multiAsk.requestId, detail: multiAsk.detail, answer: { kind: "choices", values: ["One"] } }, context)
    expect(many[0]).toMatchObject({ response: { response: { updatedInput: { answers: { "Many?": "One" } } } } })

    const falseMulti = transport.decode(group([{ question: "One only?", options: [{ label: "One" }], multiSelect: false }]), CLAUDE_MEMO0)
    const falseAsk = of(falseMulti.events, "request")[0]!.ask
    expect(falseAsk).not.toHaveProperty("multiple")
    expect(falseAsk.options).toEqual([{ value: "One", label: "One" }])
  })

  test("a malformed, duplicate or overbound question group is not filtered: the person declines it, and nothing is replied for them", () => {
    const group = (questions: unknown) => ({ ...questionRequest, request: { ...questionRequest.request, input: { questions } } })
    expectDeclineOnly(transport.decode(group([{ question: "ok" }, { header: "no words" }]), CLAUDE_MEMO0), "without words")
    expectDeclineOnly(transport.decode(group([{ question: "Same?" }, { question: "Same?" }]), CLAUDE_MEMO0), "twice")
    expectDeclineOnly(transport.decode(group(Array.from({ length: 33 }, (_, index) => ({ question: `Q${index}` }))), CLAUDE_MEMO0), "at most 32")
    expectDeclineOnly(transport.decode(group([]), CLAUDE_MEMO0), "no questions")
  })

  test("the program withdrawing its question is answered; an answer without the ask's detail is refused speakably", () => {
    expect(transport.decode({ type: "control_cancel_request", request_id: "r1" }, CLAUDE_MEMO0).events).toEqual([{ kind: "answered", requestId: "r1" }])
    expect(() => transport.encode({ kind: "respond", requestId: "r1", answer: { kind: "choice", value: "allow" } }, context)).toThrow(/not remembered/)
  })
})


describe("the approvals tape: every verdict the adapter encodes is the line the recording sent", () => {
  const { events } = fold(CLAUDE_APPROVALS_TAPE)
  const asks = of(events, "request").map(event => event.ask)
  const verdict = (ask: (typeof asks)[number], answer: { kind: "choice"; value: string } | { kind: "text"; text: string }) =>
    transport.encode({ kind: "respond", requestId: ask.requestId, detail: ask.detail, answer }, { commandId: "tend-cmd-x" })[0]

  test("four Bash approvals, each with a suggested rule; allow-always carries the program's suggestions back as updatedPermissions", () => {
    expect(asks.map(ask => `${ask.kind}:${ask.title ?? ""}:${ask.message ?? ""}`)).toEqual([
      "permission:Bash:Write hello to note.txt and print it",
      "permission:Bash:Write hello to note.txt and print it",
      "permission:Bash:Write denied to denied.txt and print it",
      "permission:Bash:Write and print sub.txt content",
    ])
    for (const ask of asks) expect(ask.options!.map(option => option.value)).toEqual(["allow", "allow-session", "allow-always", "deny"])
    expect(verdict(asks[0]!, { kind: "choice", value: "allow-always" })).toEqual(CLAUDE_APPROVALS_VERDICTS[0])
    expect(verdict(asks[1]!, { kind: "choice", value: "allow" })).toEqual(CLAUDE_APPROVALS_VERDICTS[1])
    expect(verdict(asks[2]!, { kind: "choice", value: "deny" })).toEqual(CLAUDE_APPROVALS_VERDICTS[2])
    expect(verdict(asks[3]!, { kind: "choice", value: "allow" })).toEqual(CLAUDE_APPROVALS_VERDICTS[3])
    expect(asks[0]!.detail).toMatchObject({ permission_suggestions: [{ type: "addRules", rules: [{ toolName: "Bash", ruleContent: "printf hello *" }], destination: "localSettings" }, expect.anything()] })
  })

  test("the denial is the tool's error, in the person's words; the allowed tools ran", () => {
    const tools = of(events, "item").filter(event => event.item.role === "tool").map(event => event.item.parts[0]!)
    expect(tools.map(part => (part.kind === "tool" ? `${part.name}/${part.state}:${part.output ?? ""}` : part.kind))).toEqual([
      "Bash/done:hello",
      "Bash/done:hello",
      "Bash/failed:The person declined this request.",
      expect.stringMatching(/^Agent\/done:.*`sub`/),
    ])
    expect(of(events, "item").filter(event => event.item.role === "agent").map(event => event.item.parts.map(part => (part.kind === "text" ? part.text : part.kind === "tool" ? `${part.name}()` : part.kind)).join(""))).toEqual([
      "Bash()", "hello",
      "Bash()", "hello",
      "Bash()", "refused",
      "Agent()", "sub",
    ])
  })

  test("a subagent's approval is an ask on the same pipe (agent_id on the request, no parent on the frame) while the subagent's own frames are its own", () => {
    expect(asks[3]!.detail).toMatchObject({ agent_id: "a611887e54f9bfe66", tool_use_id: "toolu_019SEY3zABDB98bjvoYQDCj3" })
    const subagentFrames = CLAUDE_APPROVALS_TAPE.filter(frame => typeof frame.parent_tool_use_id === "string")
    expect(subagentFrames.length).toBeGreaterThan(0)
    for (const frame of subagentFrames) expect(transport.decode(frame, CLAUDE_MEMO0)).toEqual({ events: [], memo: CLAUDE_MEMO0 })
    expect(of(events, "refused")).toEqual([])
    expect(CLAUDE_APPROVALS_TAPE.every(frame => transport.decode(frame, CLAUDE_MEMO0).reply === undefined)).toBe(true)
  })

  test("an AskUserQuestion answer keyed by the question's words is what the model reads as the tool's result", () => {
    const { events: answered } = fold(CLAUDE_QUESTION_RESULTS)
    const outputs = of(answered, "item").map(event => event.item.parts[0]!).map(part => (part.kind === "tool" ? part.output : undefined))
    expect(outputs[0]).toContain('"Which fruit do you prefer?"="Bananas"')
    expect(outputs[1]).toContain('"What should the note say?"="a reply", "And its title?"="its title"')
    const one = transport.decode(questionRequest, CLAUDE_MEMO0)
    const chosen = transport.encode({ kind: "respond", requestId: questionRequest.request_id, detail: of(one.events, "request")[0]!.ask.detail, answer: { kind: "choice", value: "Bananas" } }, context)[0]
    expect(chosen).toMatchObject({ response: { response: { behavior: "allow", updatedInput: { answers: { "Which fruit do you prefer?": "Bananas" } } } } })
  })
})

describe("the resume tape: --resume keeps the session", () => {
  test("the resumed process speaks the same id, answers from the earlier turns, and appends to the same file, chained on the leaf it found", () => {
    const { events } = fold(CLAUDE_RESUME_TAPE)
    expect(of(events, "resume")).toEqual([{ kind: "resume", resume: { sessionId: "99999999-9999-4999-9999-999999999999", cwd: "/work/app" } }])
    expect(of(events, "item").map(lineOf)).toEqual([
      "user:Which fruit did I choose earlier in this conversation? Reply with the word only.",
      "agent:Bananas",
    ])
    const rows = claudeTranscriptRowsOf(CLAUDE_RESUME_SESSION_TAIL)
    expect(rows.map(lineOf)).toEqual([
      "agent:denied",
      "user:Which fruit did I choose earlier in this conversation? Reply with the word only.",
      "agent:Bananas",
    ])
    const resumedUser = CLAUDE_RESUME_SESSION_TAIL.find(line => line.type === "user")!
    const earlierLeaf = CLAUDE_RESUME_SESSION_TAIL.find(line => line.type === "last-prompt")!
    expect(resumedUser.parentUuid).toBe(earlierLeaf.leafUuid)
  })
})

describe("an MCP server's elicitation is the person's ask, and the answer is the MCP result (C7)", () => {
  const elicit = (request: Record<string, unknown>) =>
    transport.decode({ type: "control_request", request_id: "el-1", request: { subtype: "elicitation", mcp_server_name: "tracker", ...request } }, CLAUDE_MEMO0)
  const answerWith = (ask: { detail?: unknown }, answer: ConversationAnswer) =>
    transport.encode({ kind: "respond", requestId: "el-1", answer, detail: ask.detail }, { commandId: "tend-cmd-7" })

  test("a one-field form is that field's own ask; the answer is accept with the content; a cancel is cancel; nothing is refused", () => {
    const { events, reply } = elicit({ message: "Which branch?", requested_schema: { type: "object", properties: { branch: { type: "string", title: "Branch", enum: ["main", "next"] } }, required: ["branch"] } })
    expect(reply).toBeUndefined()
    expect(of(events, "item")).toEqual([])
    const ask = of(events, "request")[0]!.ask
    expect(ask).toMatchObject({ requestId: "el-1", kind: "select", title: "tracker asks", message: "Which branch?\n\nBranch", options: [{ value: "main", label: "main" }, { value: "next", label: "next" }] })
    expect(decodeConversationAskRequest(ask, "ask", message => { throw new Error(message) }).kind).toBe("select")
    expect(answerWith(ask, { kind: "choice", value: "next" })[0]).toEqual({ type: "control_response", response: { subtype: "success", request_id: "el-1", response: { action: "accept", content: { branch: "next" } } } })
    expect(answerWith(ask, { kind: "cancelled" })[0]).toEqual({ type: "control_response", response: { subtype: "success", request_id: "el-1", response: { action: "cancel" } } })
    expect(() => answerWith(ask, { kind: "choice", value: "main; rm" })).toThrow(/takes one of its options/)
  })

  test("a form of several fields is one questions ask keyed by the schema's names; the permission-display title and name lead", () => {
    const { events } = elicit({ message: "Deploy?", title: "Deploy the service", display_name: "Deployer", description: "Production only.", requested_schema: { type: "object", properties: {
      confirm: { type: "boolean", title: "Confirm" },
      regions: { type: "array", title: "Regions", items: { anyOf: [{ const: "eu", title: "Europe" }, { const: "us", title: "Americas" }] } },
      replicas: { type: "number", title: "Replicas" },
    }, required: ["confirm"] } })
    const ask = of(events, "request")[0]!.ask
    expect(ask).toMatchObject({ kind: "questions", title: "Deploy the service", message: "Deploy?\n\nProduction only.", questions: [
      { id: "confirm", kind: "select", options: [{ value: "true", label: "Yes" }, { value: "false", label: "No" }] },
      { id: "regions", kind: "select", multiple: true, options: [{ value: "eu", label: "Europe" }, { value: "us", label: "Americas" }] },
      { id: "replicas", kind: "text" },
    ] })
    const [reply] = answerWith(ask, { kind: "answers", answers: [
      { questionId: "confirm", answer: { kind: "choice", value: "false" } },
      { questionId: "regions", answer: { kind: "choices", values: ["us", "eu"] } },
      { questionId: "replicas", answer: { kind: "text", text: "2.5" } },
    ] })
    expect(reply).toEqual({ type: "control_response", response: { subtype: "success", request_id: "el-1", response: { action: "accept", content: { confirm: false, regions: ["us", "eu"], replicas: 2.5 } } } })
  })

  test("a URL elicitation carries its address for a press; a stranger mode is still asked, with decline its one answer", () => {
    const url = of(elicit({ message: "Sign in.", mode: "url", url: "https://tracker.example/login", elicitation_id: "e1" }).events, "request")[0]!.ask
    expect(url).toMatchObject({ kind: "permission", open: "https://tracker.example/login", message: "Sign in.\n\nhttps://tracker.example/login" })
    expect(answerWith(url, { kind: "choice", value: "accept" })[0]).toEqual({ type: "control_response", response: { subtype: "success", request_id: "el-1", response: { action: "accept" } } })
    expect(answerWith(url, { kind: "choice", value: "decline" })[0]).toEqual({ type: "control_response", response: { subtype: "success", request_id: "el-1", response: { action: "decline" } } })
    const later = of(elicit({ message: "Scan the code.", mode: "qr" }).events, "request")[0]!.ask
    expect(later.options).toEqual([{ value: "decline", label: "Decline" }])
    expect(() => answerWith(later, { kind: "choice", value: "accept" })).toThrow(/takes one of its options/)
  })
})

describe("a question group Tend cannot show is the person's to decline, never Tend's (C7)", () => {
  test("an overbound AskUserQuestion is a decline-only ask; the person's decline is the program's deny, and nothing is replied before they answer", () => {
    const questions = Array.from({ length: 40 }, (_, index) => ({ question: `Q${String(index)}?`, header: "H", options: [{ label: "a" }, { label: "b" }] }))
    const frame = { type: "control_request", request_id: "q-40", request: { subtype: "can_use_tool", tool_name: "AskUserQuestion", input: { questions }, tool_use_id: "t-40" } }
    const { events, reply } = transport.decode(frame, CLAUDE_MEMO0)
    expect(reply).toBeUndefined()
    const ask = of(events, "request")[0]!.ask
    expect(ask).toMatchObject({ requestId: "q-40", kind: "permission", title: "AskUserQuestion", options: [{ value: "decline", label: "Decline" }] })
    expect(ask.message).toContain("Tend asks at most")
    const answered = (answer: { kind: "choice"; value: string } | { kind: "cancelled" }) =>
      transport.encode({ kind: "respond", requestId: ask.requestId, detail: ask.detail, answer }, { commandId: "tend-cmd-4" })[0]
    for (const answer of [{ kind: "choice" as const, value: "decline" }, { kind: "cancelled" as const }]) {
      expect(answered(answer)).toMatchObject({ type: "control_response", response: { subtype: "success", request_id: "q-40", response: { behavior: "deny", message: expect.stringContaining("declined a question Tend could not show") } } })
    }
    expect(() => answered({ kind: "choice", value: "a" })).toThrow(/decline it/)
  })
})

describe("a control request Tend does not serve is refused at once, in the program's own error shape, and printed", () => {
  test("hook_callback, mcp_message and a stranger subtype: a reply for the program, a note for the person, no ask", () => {
    for (const request of [
      { subtype: "hook_callback", callback_id: "cb-1", input: { hook_event_name: "PreToolUse" } },
      { subtype: "mcp_message", server_name: "x", message: { jsonrpc: "2.0", id: 1, method: "tools/list" } },
      { subtype: "later_binary_adds_this" },
      {},
    ]) {
      const frame = { type: "control_request", request_id: "r-9", request }
      const { events, reply, memo } = transport.decode(frame, CLAUDE_MEMO0)
      const subtype = "subtype" in request ? request.subtype : "unknown"
      expect(memo).toBe(CLAUDE_MEMO0)
      expect(reply).toEqual([{ type: "control_response", response: { subtype: "error", request_id: "r-9", error: `Tend does not serve ${subtype} control requests.` } }])
      expect(events).toEqual([{ kind: "item", item: { role: "note", parts: [{ kind: "note", text: `Claude Code raised a ${subtype} control request Tend does not answer; it was refused.`, note: "system" }], detail: frame } }])
    }
  })

  test("a control request without an id cannot be answered: the note stands, nothing is replied", () => {
    const { events, reply } = transport.decode({ type: "control_request", request: { subtype: "hook_callback" } }, CLAUDE_MEMO0)
    expect(reply).toBeUndefined()
    expect(events).toEqual([{ kind: "item", item: { role: "note", parts: [{ kind: "note", text: "Claude Code raised a control request without an id; Tend cannot answer it.", note: "system" }], detail: { type: "control_request", request: { subtype: "hook_callback" } } } }])
  })

  test("an approval is an ask wherever it was raised: naming no tool, or tagged with a parent tool use", () => {
    const nameless = transport.decode({ type: "control_request", request_id: "r-1", request: { subtype: "can_use_tool", input: { x: 1 } } }, CLAUDE_MEMO0)
    expect(of(nameless.events, "request")[0]!.ask).toMatchObject({ kind: "permission", title: "tool", message: '{"x":1}' })
    const tagged = transport.decode({ ...permissionRequest, parent_tool_use_id: "toolu_parent" }, CLAUDE_MEMO0)
    expect(of(tagged.events, "request")[0]!.ask).toMatchObject({ kind: "permission", title: "Bash" })
    const withdrawn = transport.decode({ type: "control_cancel_request", request_id: "r-1", parent_tool_use_id: "toolu_parent" }, CLAUDE_MEMO0)
    expect(withdrawn.events).toEqual([{ kind: "answered", requestId: "r-1" }])
  })
})

describe("the Permissions menu offers the provider's own modes, the current one included", () => {
  const init = (permissionMode: string) => ({ type: "system", subtype: "init", cwd: "/work/app", session_id: "88888888-8888-4888-8888-888888888888", model: "claude-sonnet-5", permissionMode })
  const modeSetting = (frame: unknown) => {
    const { events } = transport.decode(frame, CLAUDE_MEMO0)
    const setting = of(events, "described")[0]!.program.settings!.find(setting => setting.id === "permissionMode")
    return setting?.kind === "choice" ? { value: setting.value, options: setting.options.map(option => option.value) } : undefined
  }
  const official = PERMISSION_MODES.map(option => option.value)
  test("every provider mode is offered, so a provider-reported bypass mode stays visible as the current value", () => {
    for (const mode of ["bypassPermissions", "dontAsk", "auto", "acceptEdits"]) {
      expect(modeSetting(init(mode))).toEqual({ value: mode, options: official })
    }
  })
  test("a mode the provider reports that Tend does not know leads under its own name, never hidden", () => {
    expect(modeSetting(init("delegate"))).toEqual({ value: "delegate", options: ["delegate", ...official] })
  })
})


describe("encode turns every verb into Claude Code's lines", () => {
  test("a prompt is a user message followed by its proof; images inline as base64 blocks, files are named in the manifest", () => {
    expect(transport.encode({ kind: "prompt", delivery: "start", message: "hello" }, context)).toEqual([
      { type: "user", message: { role: "user", content: "hello" } },
      { type: "control_request", request_id: "tend-cmd-1#prompt", request: { subtype: "initialize" } },
    ])
    const [message] = transport.encode({ kind: "prompt", delivery: "start", message: "look", attachments: [
      { name: "shot.png", mimeType: "image/png", sizeBytes: 3, path: "/claimed/shot.png", note: null, base64: "AAAA" },
      { name: "notes.txt", mimeType: "text/plain", sizeBytes: 5, path: "/claimed/notes.txt", note: null },
    ] }, context) as [{ message: { content: unknown } }]
    expect(message.message.content).toEqual([
      { type: "text", text: expect.stringMatching(/^look\n\n.*\n\[Attached file "notes.txt" \(text\/plain, 5 bytes\) is saved at: \/claimed\/notes.txt\]$/s) },
      { type: "image", source: { type: "base64", media_type: "image/png", data: "AAAA" } },
    ])
    const [noted] = transport.encode({ kind: "prompt", delivery: "start", message: "review this", attachments: [
      { name: "tend-board-state.txt", mimeType: "text/plain", sizeBytes: 8000, path: "/claimed/board.txt", note: "The Board changes. Read the complete file before acting on the Board." },
    ] }, context) as [{ message: { content: unknown } }]
    expect(noted.message.content).toBe('review this\n\n[tend attachments]\n[Attached file "tend-board-state.txt" (text/plain, 8000 bytes) is saved at: /claimed/board.txt] The Board changes. Read the complete file before acting on the Board.')
  })

  test("a steer is a user message Claude Code folds into the running turn", () => {
    expect(transport.encode({ kind: "prompt", message: "also the tests", delivery: "steer" }, context)).toEqual([
      { type: "user", message: { role: "user", content: "also the tests" }, priority: "next" },
      { type: "control_request", request_id: "tend-cmd-1#prompt", request: { subtype: "initialize" } },
    ])
  })

  test("abort, configure, describe and the probe carry the verb in their request id; history sends nothing", () => {
    expect(transport.encode({ kind: "abort" }, context)).toEqual([{ type: "control_request", request_id: "tend-cmd-1#abort", request: { subtype: "interrupt" } }])
    expect(transport.encode({ kind: "configure", setting: "model", value: "opus" }, context)).toEqual([{ type: "control_request", request_id: "tend-cmd-1#configure", request: { subtype: "set_model", model: "opus" } }])
    expect(transport.encode({ kind: "configure", setting: "model", value: "anthropic/sonnet" }, context)[0]).toMatchObject({ request: { model: "sonnet" } })
    expect(transport.encode({ kind: "configure", setting: "permissionMode", value: "plan" }, context)).toEqual([{ type: "control_request", request_id: "tend-cmd-1#configure", request: { subtype: "set_permission_mode", mode: "plan" } }])
    expect(transport.encode({ kind: "configure", setting: "compact", value: null }, context)).toEqual([
      { type: "user", message: { role: "user", content: "/compact" } },
      { type: "control_request", request_id: "tend-cmd-1#prompt", request: { subtype: "initialize" } },
    ])
    expect(transport.encode({ kind: "configure", setting: "compact", value: "THE-1 is committed" }, context)[0]).toEqual({ type: "user", message: { role: "user", content: "/compact THE-1 is committed" } })
    expect(transport.encode({ kind: "describe" }, context)).toEqual([{ type: "control_request", request_id: "tend-cmd-1#describe", request: { subtype: "initialize" } }])
    expect(transport.encode({ kind: "probe", probe: { kind: "describe" } }, context)).toEqual(transport.encode({ kind: "describe" }, context))
    expect(transport.encode({ kind: "history" }, context)).toEqual([])
  })

  test("every provider mode is relayed exactly, an unknown one sent for the provider's verdict; effort, fork and a stranger setting are refused in words", () => {
    for (const mode of [...PERMISSION_MODES.map(option => option.value), "delegate"]) {
      expect(transport.encode({ kind: "configure", setting: "permissionMode", value: mode }, context)).toEqual([
        { type: "control_request", request_id: "tend-cmd-1#configure", request: { subtype: "set_permission_mode", mode } },
      ])
    }
    expect(() => transport.encode({ kind: "configure", setting: "permissionMode", value: "" }, context)).toThrow(/takes a mode/)
    expect(() => transport.encode({ kind: "configure", setting: "effort", value: "low" }, context)).toThrow(/no setting "effort"/)
    expect(() => transport.encode({ kind: "configure", setting: "fork", value: "abc" }, context)).toThrow(/no fork/)
    expect(() => transport.encode({ kind: "configure", setting: "outputStyle", value: "Concise" }, context)).toThrow(/no setting "outputStyle"/)
  })
})

describe("the transport names no effort: the daemon owns the effort setting", () => {
  const foldWith = (launched: ChildTransport, frames: readonly unknown[]): ConversationEvent[] =>
    frames.reduce<{ events: ConversationEvent[]; memo: unknown }>((folded, frame) => {
      const { events, memo: next } = launched.decode(frame, folded.memo)
      return { events: [...folded.events, ...events], memo: next }
    }, { events: [], memo: launched.memo0 }).events
  const effortOf = (events: readonly ConversationEvent[]) =>
    of(events, "described").map(described => described.program.settings!.find(setting => setting.id === "effort"))

  test("neither a program whose launch option names an effort nor one without describes an effort setting", () => {
    expect(effortOf(foldWith(claudeCodeTransport(), slice(answers("tend-cmd-1#describe"), isInit)))).toEqual([undefined])
    expect(effortOf(foldWith(claudeCode({ effort: "max" }).transport as ChildTransport, slice(answers("tend-cmd-1#describe"), isInit)))).toEqual([undefined])
  })

  const modelOf = (events: readonly ConversationEvent[]) =>
    of(events, "described").map(described => {
      const model = described.program.settings!.find(setting => setting.id === "model")
      return model?.kind === "choice" ? { value: model.value, listed: model.options.length } : undefined
    })
  const describeOnly = slice(answers("tend-cmd-1#describe"), () => true)
  const modelSet = slice(answers("tend-cmd-8#configure"), () => true)

  test("a transport launched on a model names it from the first describe as a fact of the argv, and the init's word wins over it", () => {
    const launched = claudeCodeTransport({ model: "opus" })
    expect(modelOf(foldWith(launched, describeOnly))).toEqual([{ value: "opus", listed: 3 }])
    const afterInit = modelOf(foldWith(launched, slice(answers("tend-cmd-1#describe"), isResult)))
    const plain = modelOf(fold(slice(answers("tend-cmd-1#describe"), isResult)).events)
    expect(afterInit.at(-1)?.value).toBeDefined()
    expect(afterInit.at(-1)).toEqual(plain.at(-1))
    expect(modelOf(fold(describeOnly).events)).toEqual([{ value: undefined, listed: 3 }])
    expect(modelOf(foldWith(claudeCode({ model: "sonnet" }).transport as ChildTransport, describeOnly))).toEqual([{ value: "sonnet", listed: 3 }])
  })

  test("an accepted set_model — the worn model a revive re-applies over the launch's — retires the launch's model: the models stay listed, none is named until the init", () => {
    const launched = claudeCodeTransport({ model: "sonnet" })
    const described = foldWith(launched, describeOnly)
    const { memo } = launched.decode(describeOnly[0], launched.memo0)
    const folded = modelSet.reduce<{ events: ConversationEvent[]; memo: unknown }>((held, frame) => {
      const { events, memo: next } = launched.decode(frame, held.memo)
      return { events: [...held.events, ...events], memo: next }
    }, { events: [], memo })
    expect(modelOf(described)).toEqual([{ value: "sonnet", listed: 3 }])
    expect(kinds(folded.events)).toEqual(["described", "accepted"])
    expect(modelOf(folded.events)).toEqual([{ value: undefined, listed: 3 }])
    expect(kinds(fold(modelSet, fold(describeOnly).memo).events)).toEqual(["accepted"])
  })
})


describe("the model menu names every model in words", () => {
  const OFFERED = [
    { value: "default", displayName: "Default (recommended)", description: "Opus 5.5 · Best for everyday, complex tasks", resolvedModel: "claude-opus-5-5" },
    { value: "opus", displayName: "Opus 5.5", description: "For complex work and everyday tasks", resolvedModel: "claude-opus-5-5" },
    { value: "fable", displayName: "Fable 5.1", description: "For your toughest challenges", resolvedModel: "claude-fable-5-1" },
    { value: "sonnet", displayName: "Sonnet 5.5", description: "Most efficient for simpler tasks", resolvedModel: "claude-sonnet-5-5" },
    { value: "haiku", displayName: "Haiku 4.5", description: "Fastest for quick answers", resolvedModel: "claude-haiku-4-5-20251001" },
    { value: "claude-opus-5", displayName: "Opus 5", description: "Best for everyday, complex tasks", resolvedModel: "claude-opus-5" },
    { value: "claude-opus-4-8", displayName: "claude-opus-4-8", description: "Best for everyday, complex tasks", resolvedModel: "claude-opus-4-8" },
  ]
  const describing = (models: readonly unknown[]) =>
    ({ type: "control_response", response: { subtype: "success", request_id: "tend-cmd-1#describe", response: { models } } })
  const init = (model: string) => ({ type: "system", subtype: "init", session_id: "s-menu", cwd: "/work", model })
  const foldWith = (launched: ChildTransport, frames: readonly unknown[]): ConversationEvent[] =>
    frames.reduce<{ events: ConversationEvent[]; memo: unknown }>((folded, frame) => {
      const { events, memo: next } = launched.decode(frame, folded.memo)
      return { events: [...folded.events, ...events], memo: next }
    }, { events: [], memo: launched.memo0 }).events
  const menuOf = (events: readonly ConversationEvent[]) => {
    const model = of(events, "described").at(-1)!.program.settings!.find(setting => setting.id === "model")
    if (model?.kind !== "choice") throw new Error("no model menu")
    return { value: model.value, options: model.options.map(option => [option.value, option.label]) }
  }
  const chosenLabelOf = (events: readonly ConversationEvent[]) => {
    const menu = menuOf(events)
    return menu.options.find(([value]) => value === menu.value)?.[1]
  }

  test("each alias in the model menu says the model it resolves to, so a ladder naming the full id finds it", () => {
    const { events } = fold([describing(OFFERED)])
    const model = of(events, "described").at(-1)!.program.settings!.find(setting => setting.id === "model")
    if (model?.kind !== "choice") throw new Error("no model menu")
    expect(model.options.find(option => option.value === "opus")).toMatchObject({ resolves: "claude-opus-5-5" })
    expect(model.options.find(option => option.value === "claude-opus-5")).not.toHaveProperty("resolves")
  })

  test("a no-session catalog row says the model its alias resolves to, and an exact id says nothing more", () => {
    const frame = { type: "control_response", response: { subtype: "success", request_id: "tend-model-catalog", response: { models: OFFERED } } }
    const rows = claudeCatalogInventoryFromFrame(frame).rows
    expect(rows.find(row => row.value === "opus")).toEqual({ value: "opus", name: "Opus 5.5", resolves: "claude-opus-5-5" })
    expect(rows.find(row => row.value === "claude-opus-5")).not.toHaveProperty("resolves")
  })

  test("a no-session initialize names the default alias without claiming it is the selected native model", () => {
    const frame = { type: "control_response", response: { subtype: "success", request_id: "tend-model-catalog", response: { models: OFFERED } } }
    const inventory = claudeCatalogInventoryFromFrame(frame)
    expect(inventory.aliases).toEqual({ scope: "workspace", rows: [{ value: "default", name: "Opus 5.5" }] })
    expect(inventory.nativeDefault).toBeUndefined()
    expect(inventory.rows[0]).toEqual({ value: "opus", name: "Opus 5.5", resolves: "claude-opus-5-5" })
  })

  test("Claude Code's own pick leaves the menu when an alias offers the model it resolves to; a pinned id reads in words", () => {
    const { events } = fold([describing(OFFERED)])
    expect(menuOf(events).options).toEqual([
      ["opus", "Opus 5.5"], ["fable", "Fable 5.1"], ["sonnet", "Sonnet 5.5"], ["haiku", "Haiku 4.5"],
      ["claude-opus-5", "Opus 5"], ["claude-opus-4-8", "Opus 4.8"],
    ])
    const detail = of(events, "described").at(-1)!.program.detail as { models: readonly { value: string }[] }
    expect(detail.models.map(model => model.value)).toEqual(["opus", "fable", "sonnet", "haiku", "claude-opus-5", "claude-opus-4-8"])
    expect(claudeModelRows(OFFERED)).toEqual([
      { value: "opus", name: "Opus 5.5", resolves: "claude-opus-5-5" }, { value: "fable", name: "Fable 5.1", resolves: "claude-fable-5-1" },
      { value: "sonnet", name: "Sonnet 5.5", resolves: "claude-sonnet-5-5" }, { value: "haiku", name: "Haiku 4.5", resolves: "claude-haiku-4-5-20251001" },
      { value: "claude-opus-5", name: "Opus 5" }, { value: "claude-opus-4-8", name: "Opus 4.8" },
    ])
  })

  test("a session on Claude Code's own pick names the model it runs, before and after the init", () => {
    const launched = claudeCodeTransport({ model: "default" })
    expect(chosenLabelOf(foldWith(launched, [describing(OFFERED)]))).toBe("Opus 5.5")
    expect(chosenLabelOf(foldWith(launched, [describing(OFFERED), init("claude-opus-5-5")]))).toBe("Opus 5.5")
    expect(chosenLabelOf(fold([describing(OFFERED), init("claude-opus-5-5")]).events)).toBe("Opus 5.5")
    expect(menuOf(fold([describing(OFFERED), init("claude-opus-5-5")]).events).value).toBe("opus")
  })

  test("Claude Code's own pick stays, named by its model, when no other row offers that model", () => {
    const alone = [{ ...OFFERED[0]!, resolvedModel: "claude-opus-4-6" }, ...OFFERED.slice(1)]
    const launched = claudeCodeTransport({ model: "default" })
    const events = foldWith(launched, [describing(alone)])
    expect(menuOf(events).options[0]).toEqual(["default", "Opus 4.6 (Claude Code's default)"])
    expect(menuOf(events).value).toBe("default")
    expect(chosenLabelOf(foldWith(launched, [describing(alone), init("claude-opus-4-6")]))).toBe("Opus 4.6 (Claude Code's default)")
    expect(claudeModelRows(alone)[0]).toEqual({ value: "default", name: "Opus 4.6 (Claude Code's default)", resolves: "claude-opus-4-6" })
  })

  test("a Claude model the list does not carry is named in words, never by its id alone; any other spelling is its own name", () => {
    expect(chosenLabelOf(fold([describing(OFFERED), init("claude-sonnet-4-20250514")]).events)).toBe("Sonnet 4")
    expect(chosenLabelOf(fold([describing(OFFERED), init("claude-opus-4-1")]).events)).toBe("Opus 4.1")
    expect(chosenLabelOf(fold([describing(OFFERED), init("someone-elses-model")]).events)).toBe("someone-elses-model")
  })
})


describe("the resting transcript is the program's own session file, walked to its leaf", () => {
  test("every turn prints once, across the compaction boundary, cursors being the file's uuids", () => {
    const rows = claudeTranscriptRowsOf(CLAUDE_SESSION_LINES)
    const printed = rows.map(row => `${row.item.role}:${row.item.parts.map(part => (part.kind === "text" || part.kind === "note" ? part.text.slice(0, 16) : part.kind === "tool" ? `${part.name}/${part.state}` : part.kind)).join("+")}`)
    expect(printed).toEqual([
      "user:What is the secr",
      "agent:marmalade",
      "user:Create a file na",
      "agent:Write/done",
      "tool:Write/done",
      "agent:done",
      "user:Write the number",
      "note:[Request interru",
      "note:This session is ",
      "user:Say exactly: aft",
      "agent:The numbers-to-4",
    ])
    expect(rows[0]!.cursor).toBe("23e05c8e-aea8-4173-bf55-453188d1d60f")
    expect(rows.every(row => /^[0-9a-f-]{36}$/.test(row.cursor))).toBe(true)
    expect(rows[8]!.item.parts[0]).toMatchObject({ kind: "note", note: "compaction" })
    expect(rows[7]!.item.parts[0]).toMatchObject({ kind: "note", note: "aborted" })
  })

  test("select pages forward from a cursor and says whether more follows", () => {
    const { select } = transport.transcript!
    const first = select(CLAUDE_SESSION_LINES, { limit: 4 })
    expect(first.items).toHaveLength(4)
    expect(first.next).toBe(first.items[3]!.cursor)
    const second = select(CLAUDE_SESSION_LINES, { cursor: first.next, limit: 100 })
    expect(second.items).toHaveLength(7)
    expect(second.next).toBeUndefined()
  })

  test("the file is named by the session id under the captured root, or inside the state directory for a legacy conversation", () => {
    expect(claudeProjectSlug("/tmp/a.b_c d/x")).toBe("-tmp-a-b-c-d-x")
    expect(claudeProjectSlug("/tmp/a-b")).toBe("-tmp-a-b")
    expect(claudeSessionFileOf("/s")).toBe("/s/claude/session.jsonl")
    expect(claudeSessionFileOf("/s", { sessionId: "88888888-8888-4888-8888-888888888888", cwd: "/work/app" })).toBe("/s/claude/projects/-work-app/88888888-8888-4888-8888-888888888888.jsonl")
    expect(claudeSessionFileOf("/s", { sessionId: "88888888-8888-4888-8888-888888888888", cwd: "../.." })).toBe("/s/claude/projects/-----/88888888-8888-4888-8888-888888888888.jsonl")
    expect(claudeSessionFileOf("/s", { sessionId: "88888888-8888-4888-8888-888888888888", cwd: "/work/app" }, [])).toBe("/s/claude/projects/-work-app/88888888-8888-4888-8888-888888888888.jsonl")
    const roots = ["/home/me/.claude/projects/-work-app"]
    expect(claudeSessionFileOf("/s", { sessionId: "88888888-8888-4888-8888-888888888888", cwd: "/work/app" }, roots)).toBe("/home/me/.claude/projects/-work-app/88888888-8888-4888-8888-888888888888.jsonl")
    expect(claudeSessionFileOf("/s", { sessionId: "88888888-8888-4888-8888-888888888888", cwd: "/elsewhere" }, roots)).toBe("/home/me/.claude/projects/-work-app/88888888-8888-4888-8888-888888888888.jsonl")
    expect(claudeSessionFileOf("/s", undefined, roots)).toBe("/s/claude/session.jsonl")
    expect(claudeSessionFileOf("/s", { sessionId: "../../etc", cwd: "/work" }, roots)).toBe("/s/claude/session.jsonl")
  })
})


describe("claudeCode() is a whole program with its transport", () => {
  const home = Object.freeze({ HOME: "/home/me", CLAUDE_CONFIG_DIR: "/auth/claude" })

  test("declares the transport: a steer mid-turn that outlives its turn, a describe probe, the transcript read for a standing child too", () => {
    const program = claudeCode()
    expect(program.id).toBe("claude-code")
    expect(program.transport.deliveries).toEqual(["steer"])
    expect(program.transport.steersOutliveTurn).toBe(true)
    expect(program.transport.probe).toEqual([{ kind: "describe" }])
    expect(program.transport.liveHistory).toBe("transcript")
    expect(program.transport.transcript!.file("/s", { sessionId: "88888888-8888-4888-8888-888888888888", cwd: "/w" })).toBe("/s/claude/projects/-w/88888888-8888-4888-8888-888888888888.jsonl")
    expect(program.transport.transcript!.file("/s", { sessionId: "88888888-8888-4888-8888-888888888888", cwd: "/w" }, ["/auth/claude/projects/-w"])).toBe("/auth/claude/projects/-w/88888888-8888-4888-8888-888888888888.jsonl")
    expect(program.files).toEqual({ "tend-claude-code.md": claudeCodePresenceFor(CLAUDE_CODE_MODE) })
    expect(program.skills?.[TEND_SKILL_NAME]).toBe(tendSkillFor(CLAUDE_CODE_MODE))
  })

  test("a bare launch loads no code mode plugin, so it teaches direct calls", () => {
    const program = claudeCode({ bare: true })
    expect(program.files).toEqual({ "tend-claude-code.md": claudeCodePresenceFor(DIRECT_CALLS) })
    expect(program.skills?.[TEND_SKILL_NAME]).toBe(tendSkillFor(DIRECT_CALLS))
  })

  test("the launch: stream-json both ways, approvals over stdio, the guidance appended, no config override, a fresh session id or the resume", () => {
    const program = claudeCode({ model: "opus", permissionMode: "acceptEdits", effort: "high", args: ["--add-dir", "/src"] })
    const first = program.command({ newId: () => "11111111-1111-4111-8111-111111111111", stateDir: "/s", files: { "tend-claude-code.md": "/launch/tend-claude-code.md" }, environment: home })
    expect(first.executable).toBe("claude")
    expect(first.env).toBeUndefined()
    const args = first.args.join(" ")
    expect(args).toStartWith(`-p --input-format stream-json --output-format stream-json --verbose --include-partial-messages --replay-user-messages --permission-prompts host --permission-prompt-tool stdio --append-system-prompt-file /launch/tend-claude-code.md --mcp-config {"mcpServers":{"tend":{"type":"stdio","command":"tend","args":["mcp"]}}} --model opus --permission-mode acceptEdits --effort high --session-id `)
    expect(args).toEndWith(" --add-dir /src")
    expect(first.args[first.args.indexOf("--session-id") + 1]).toMatch(/^[0-9a-f-]{36}$/)
    expect(first.args).not.toContain("--bare")
    const defaulted = claudeCode().command({ newId: () => "11111111-1111-4111-8111-111111111111", stateDir: "/s", files: { "tend-claude-code.md": "/g" }, environment: home }).args
    expect(defaulted).not.toContain("--permission-mode")
    const unknown = claudeCode({ permissionMode: "delegate" }).command({ newId: () => "11111111-1111-4111-8111-111111111111", stateDir: "/s", files: { "tend-claude-code.md": "/g" }, environment: home }).args
    expect(unknown[unknown.indexOf("--permission-mode") + 1]).toBe("delegate")
    const revived = program.command({ newId: () => "11111111-1111-4111-8111-111111111111", stateDir: "/s", files: { "tend-claude-code.md": "/launch/g.md" }, resume: { sessionId: "88888888-8888-4888-8888-888888888888", cwd: "/w" }, environment: home })
    expect(revived.args).toContain("--resume")
    expect(revived.args[revived.args.indexOf("--resume") + 1]).toBe("88888888-8888-4888-8888-888888888888")
    expect(revived.args).not.toContain("--session-id")
    expect(claudeCode({ bare: true }).command({ newId: () => "11111111-1111-4111-8111-111111111111", stateDir: "/s", files: { "tend-claude-code.md": "/g" }, environment: home }).args).toContain("--bare")
    expect(() => program.command({ newId: () => "11111111-1111-4111-8111-111111111111", stateDir: "/s", environment: home })).toThrow(/prepared presence file/)
  })

  test("the home is the captured environment's: an explicit config wins, a missing one refuses clearly, a recorded private home is honored", () => {
    const program = claudeCode()
    const files = { "tend-claude-code.md": "/g" }
    expect(program.command({ newId: () => "11111111-1111-4111-8111-111111111111", stateDir: "/s", files, environment: { HOME: "/home/me", CLAUDE_CONFIG_DIR: "/auth/claude" } }).env).toBeUndefined()
    expect(() => program.command({ newId: () => "11111111-1111-4111-8111-111111111111", stateDir: "/s", files, environment: {} })).toThrow(/needs HOME or CLAUDE_CONFIG_DIR/)
    expect(() => program.command({ newId: () => "11111111-1111-4111-8111-111111111111", stateDir: "/s", files, environment: { HOME: "" } })).toThrow(/needs HOME or CLAUDE_CONFIG_DIR/)
    expect(() => program.command({ newId: () => "11111111-1111-4111-8111-111111111111", stateDir: "/s", files })).toThrow(/needs HOME or CLAUDE_CONFIG_DIR/)
    const recorded = { sessionId: "88888888-8888-4888-8888-888888888888", cwd: "/w", configDir: "/legacy/home" }
    expect(program.command({ newId: () => "11111111-1111-4111-8111-111111111111", stateDir: "/s", files, resume: recorded, environment: { HOME: "/home/me" } }).env).toEqual({ CLAUDE_CONFIG_DIR: "/legacy/home" })
    expect(program.command({ newId: () => "11111111-1111-4111-8111-111111111111", stateDir: "/s", files, resume: recorded, environment: { HOME: "/home/me", CLAUDE_CONFIG_DIR: "/auth/claude" } }).env).toBeUndefined()
    const init = { type: "system", subtype: "init", session_id: recorded.sessionId, cwd: "/w", model: "claude-sonnet-5" }
    const spoken = program.transport.decode(init, program.transport.memo0, { resume: recorded }).events.find(event => event.kind === "resume")
    expect(spoken).toEqual({ kind: "resume", resume: recorded })
    expect(program.command({ newId: () => "11111111-1111-4111-8111-111111111111", stateDir: "/s", files, resume: (spoken as { resume: unknown }).resume, environment: { HOME: "/home/me" } }).env).toEqual({ CLAUDE_CONFIG_DIR: "/legacy/home" })
    const other = program.transport.decode({ ...init, session_id: "99999999-9999-4999-8999-999999999999" }, program.transport.memo0, { resume: recorded }).events.find(event => event.kind === "resume")
    expect(other).toEqual({ kind: "resume", resume: { sessionId: "99999999-9999-4999-8999-999999999999", cwd: "/w" } })
  })

  test("a conversation started on one account resumes on another: the account's home runs it with --resume, and its transcript is read under that home's projects", () => {
    const program = claudeCode()
    const files = { "tend-claude-code.md": "/g" }
    const startedOnWork = { sessionId: "9d4002ac-141d-4fb1-8c64-893902e677c7", cwd: "/work/app", configDir: "/state/accounts/claude-code/work" }
    const personal = { HOME: "/home/me", CLAUDE_CONFIG_DIR: "/state/accounts/claude-code/personal" }
    const launched = program.command({ newId: () => "11111111-1111-4111-8111-111111111111", stateDir: "/s", files, resume: startedOnWork, environment: personal })
    expect(launched.args[launched.args.indexOf("--resume") + 1]).toBe(startedOnWork.sessionId)
    expect(launched.env).toBeUndefined()
    expect(program.transcriptRoots!({ stateDir: "/s", cwd: "/work/app", environment: personal })).toEqual(["/state/accounts/claude-code/personal/projects/-work-app"])
  })

  test("declares the session's one read root: the resolved config's project directory for the canonical cwd", () => {
    const program = claudeCode()
    const roots = (environment: Readonly<Record<string, string>>, cwd: string): readonly string[] =>
      program.transcriptRoots!({ stateDir: "/s", cwd, environment })
    expect(roots({ HOME: "/home/me" }, "/work/app")).toEqual(["/home/me/.claude/projects/-work-app"])
    expect(roots({ HOME: "/home/me", CLAUDE_CONFIG_DIR: "/auth/claude" }, "/work/app")).toEqual(["/auth/claude/projects/-work-app"])
    expect(roots({ CLAUDE_CONFIG_DIR: "claude-auth" }, "/work/app")).toEqual(["/work/app/claude-auth/projects/-work-app"])
    expect(roots({ HOME: "home/me" }, "/work/app")).toEqual(["/work/app/home/me/.claude/projects/-work-app"])
    expect(() => roots({}, "/work/app")).toThrow(/needs HOME or CLAUDE_CONFIG_DIR/)
    expect(() => program.transcriptRoots!({ stateDir: "/s", environment: { HOME: "/home/me" } })).toThrow(/canonical working directory/)
    const environment = Object.freeze({ HOME: "/home/me" })
    const before = roots(environment, "/work/app")
    const saved = process.env.CLAUDE_CONFIG_DIR
    process.env.CLAUDE_CONFIG_DIR = "/mutated"
    try {
      expect(roots(environment, "/work/app")).toEqual(before)
      expect(roots(environment, "/work/app")).toEqual(["/home/me/.claude/projects/-work-app"])
    } finally {
      if (saved === undefined) delete process.env.CLAUDE_CONFIG_DIR
      else process.env.CLAUDE_CONFIG_DIR = saved
    }
  })

  test("names the project directory the installed binary writes for a working directory past 200 characters, and for a named project directory", () => {
    const program = claudeCode()
    const roots = (environment: Readonly<Record<string, string>>, cwd: string): readonly string[] =>
      program.transcriptRoots!({ stateDir: "/s", cwd, environment })
    const cwd = `/work/${"a-very-long-directory-name/".repeat(8)}app`
    const sanitised = cwd.replace(/[^A-Za-z0-9]/g, "-")
    expect(sanitised.length).toBe(225)
    const expected = `${sanitised.slice(0, 200)}-w59z6a`
    expect(claudeProjectSlug(cwd)).toBe(expected)
    expect(roots({ HOME: "/home/me" }, cwd)).toEqual([`/home/me/.claude/projects/${expected}`])
    const edge = `/${"b".repeat(199)}`
    expect(claudeProjectSlug(edge)).toBe(`-${"b".repeat(199)}`)
    expect(roots({ HOME: "/home/me", CLAUDE_CONFIG_DIR: "/auth/claude", CLAUDE_CODE_PROJECT_DIR_NAME: "my_project-1" }, "/work/app")).toEqual(["/auth/claude/projects/my_project-1"])
    expect(roots({ HOME: "/home/me", CLAUDE_CODE_PROJECT_DIR_NAME: "my_project-1" }, "/work/app")).toEqual(["/home/me/.claude/projects/-work-app"])
    expect(roots({ CLAUDE_CONFIG_DIR: "/auth/claude", CLAUDE_CODE_PROJECT_DIR_NAME: "../escape" }, "/work/app")).toEqual(["/auth/claude/projects/-work-app"])
    expect(roots({ CLAUDE_CONFIG_DIR: "/auth/claude", CLAUDE_CODE_PROJECT_DIR_NAME: "COM1" }, "/work/app")).toEqual(["/auth/claude/projects/-work-app"])
    expect(roots({ CLAUDE_CONFIG_DIR: "/auth/claude", CLAUDE_CODE_PROJECT_DIR_NAME: "x".repeat(65) }, "/work/app")).toEqual(["/auth/claude/projects/-work-app"])
    expect(claudeProjectDirOf({ CLAUDE_CONFIG_DIR: "/auth/claude", CLAUDE_CODE_PROJECT_DIR_NAME: "named" }, cwd)).toBe("named")
  })

  test("gated, it skips its own prompts and hands every tool call to Tend's gate through a PreToolUse hook; its own mode gives way", () => {
    const launch = (options: Parameters<typeof claudeCode>[0]) => claudeCode(options).command({ newId: () => "11111111-1111-4111-8111-111111111111", stateDir: "/s", files: { "tend-claude-code.md": "/g" }, environment: home, gated: true }).args
    const args = launch({ permissionMode: "acceptEdits" })
    expect(args).toContain("--dangerously-skip-permissions")
    expect(args).not.toContain("--permission-mode")
    expect(JSON.parse(args[args.indexOf("--settings") + 1]!)).toEqual({
      disableAllHooks: false,
      hooks: { PreToolUse: [{ matcher: "*", hooks: [{ type: "command", command: "tend hook claude-code || exit 2", timeout: 150 }] }] },
    })
    expect(args.join(" ")).toContain("--permission-prompts host --permission-prompt-tool stdio")
    const ungated = claudeCode().command({ newId: () => "11111111-1111-4111-8111-111111111111", stateDir: "/s", files: { "tend-claude-code.md": "/g" }, environment: home, gated: false }).args
    expect(ungated).not.toContain("--dangerously-skip-permissions")
    expect(ungated).not.toContain("--settings")
    expect(() => launch({ bare: true })).toThrow("A gated Claude Code cannot run bare: --bare turns off the hook that hands its calls to Tend.")
  })

  test("takes the provider's permission policy as given: a mode or a policy flag is accepted, only shape checked", () => {
    expect(claudeCode({ permissionMode: "bypassPermissions" })).toBeDefined()
    expect(claudeCode({ permissionMode: "dontAsk" })).toBeDefined()
    expect(claudeCode({ permissionMode: "delegate" })).toBeDefined()
    expect(() => claudeCode({ permissionMode: "" })).toThrow(/permissionMode must be a non-empty string/)
    expect(() => claudeCode({ permissionMode: 7 } as never)).toThrow(/permissionMode must be a non-empty string/)
    expect(() => claudeCode({ effort: "extreme" })).toThrow(/effort takes/)
    const supplied = ["--permission-mode", "bypassPermissions", "--permission-prompt-tool", "mcp__x", "--dangerously-skip-permissions", "--permission-mode=dontAsk"]
    const carried = claudeCode({ args: supplied }).command({ newId: () => "11111111-1111-4111-8111-111111111111", stateDir: "/s", files: { "tend-claude-code.md": "/g" }, environment: home }).args
    expect(carried.join(" ")).toEndWith(supplied.join(" "))
    expect(claudeCode({ args: ["--add-dir", "/src", "--settings", "/s.json", "--allowedTools", "Read"] })).toBeDefined()
    expect(() => claudeCode({ bare: "yes" } as never)).toThrow(/bare must be a boolean/)
    expect(() => claudeCode({ session: "x" } as never)).toThrow(/does not know the key "session"/)
    expect(() => claudeCode({ guidance: { source: "" } })).toThrow(/guidance needs/)
  })
})


const FAKE_CLAUDE = new URL("../../../tests/acceptance/agents/fake-claude.ts", import.meta.url).pathname

const playFakeClaude = async (script: (
  write: (frame: unknown) => void,
  until: (predicate: (seen: readonly ConversationEvent[]) => boolean) => Promise<void>,
  seen: readonly ConversationEvent[],
  stateDir: string,
  roots: readonly string[],
) => Promise<void>): Promise<{ events: ConversationEvent[]; stateDir: string }> => {
  const { events, launched } = await playFakeProgram({
    prefix: "tend-claude-transport-",
    transport,
    launch: (directory) => {
      const guidance = join(directory, "tend-claude-code.md")
      writeFileSync(guidance, claudeCode().files!["tend-claude-code.md"]!)
      const stateDir = join(directory, "state")
      const environment = Object.freeze({ HOME: join(directory, "home"), CLAUDE_CONFIG_DIR: join(directory, "config") })
      const program = claudeCode({ executable: "bun" })
      const launch = program.command({ newId: () => "11111111-1111-4111-8111-111111111111", stateDir, files: { "tend-claude-code.md": guidance }, environment })
      const roots = program.transcriptRoots!({ stateDir, cwd: directory, environment })
      return { argv: ["bun", FAKE_CLAUDE, ...launch.args], env: { ...process.env, ...environment }, launched: { stateDir, roots } }
    },
    script: (session, { stateDir, roots }) => script(session.write, session.until, session.seen, stateDir, roots),
  })
  return { events, stateDir: launched.stateDir }
}

describe("fake-claude at truth", () => {
  test("the probe, a turn, an approval answered and proven, a question chosen, an interrupt, a compaction — and the same session file the transport reads at rest", async () => {
    let n = 0
    const send = (write: (frame: unknown) => void, request: Parameters<ChildTransport["encode"]>[0]): string => {
      const commandId = `tend-cmd-${String(n += 1)}`
      for (const frame of transport.encode(request, { commandId })) write(frame)
      return commandId
    }
    const count = (seen: readonly ConversationEvent[], kind: ConversationEvent["kind"]) => seen.filter(event => event.kind === kind).length
    const acknowledged = (seen: readonly ConversationEvent[], id: string) => seen.some(event => event.kind === "accepted" && event.commandId === id)
    let resume: unknown
    let fileRows: ReturnType<typeof claudeTranscriptRowsOf> = []
    const { events } = await playFakeClaude(async (write, until, seen, stateDir, roots) => {
      for (const probe of transport.probe) {
        const id = send(write, { kind: "probe", probe })
        await until(seen => acknowledged(seen, id))
      }
      const hello = send(write, { kind: "prompt", delivery: "start", message: "hello fake" })
      await until(seen => acknowledged(seen, hello) && count(seen, "settled") >= 1)
      send(write, { kind: "prompt", delivery: "start", message: "ask me now" })
      let ask: Extract<ConversationEvent, { kind: "request" }>["ask"] | undefined
      await until(seen => { ask = seen.find((event): event is Extract<ConversationEvent, { kind: "request" }> => event.kind === "request")?.ask; return ask !== undefined })
      const answered = send(write, { kind: "respond", requestId: ask!.requestId, answer: { kind: "choice", value: "allow" }, detail: ask!.detail })
      await until(seen => acknowledged(seen, answered) && count(seen, "settled") >= 2)
      send(write, { kind: "prompt", delivery: "start", message: "choose one" })
      await until(seen => count(seen, "request") >= 2)
      const question = of(seen, "request")[1]!.ask
      expect(question.kind).toBe("select")
      send(write, { kind: "respond", requestId: question.requestId, answer: { kind: "choice", value: "Bananas" }, detail: question.detail })
      await until(seen => count(seen, "settled") >= 3)
      send(write, { kind: "prompt", delivery: "start", message: "hook me" })
      await until(seen => count(seen, "settled") >= 4)
      send(write, { kind: "prompt", delivery: "start", message: "delegate it" })
      await until(seen => count(seen, "request") >= 3)
      const delegated = of(seen, "request")[2]!.ask
      expect(delegated.detail).toMatchObject({ agent_id: expect.any(String) })
      send(write, { kind: "respond", requestId: delegated.requestId, answer: { kind: "choice", value: "allow" }, detail: delegated.detail })
      await until(seen => count(seen, "settled") >= 5)
      send(write, { kind: "prompt", delivery: "start", message: "sleep" })
      await until(seen => count(seen, "status") >= 11)
      const stop = send(write, { kind: "abort" })
      await until(seen => acknowledged(seen, stop) && count(seen, "settled") >= 6)
      const compact = send(write, { kind: "configure", setting: "compact", value: null })
      await until(seen => acknowledged(seen, compact) && count(seen, "settled") >= 7)
      resume = of(seen, "resume")[0]!.resume
      const file = transport.transcript!.file(stateDir, resume, roots)
      fileRows = claudeTranscriptRowsOf((await Bun.file(file).text()).split("\n").filter(line => line !== "").map(line => JSON.parse(line)))
    })
    const said = (row: { item: { role: string; parts: readonly { kind: string; text?: string; name?: string; state?: string; note?: string }[] } }) =>
      `${row.item.role}:${row.item.parts.map(part => part.text ?? `${part.name ?? part.kind}/${part.state ?? ""}`).join("+")}`
    const live = of(events, "item").map(event => said(event))
    expect(live).toEqual([
      "user:hello fake", "agent:You said: hello fake",
      "user:ask me now", "agent:Bash/running", "tool:Bash/done", "agent:You allowed it.",
      "user:choose one", "agent:AskUserQuestion/running", "tool:AskUserQuestion/done", "agent:You chose: Bananas",
      "user:hook me", "note:Claude Code raised a hook_callback control request Tend does not answer; it was refused.", "agent:Hook refused: Tend does not serve hook_callback control requests.",
      "user:delegate it", "agent:Task/running", "tool:Task/done", "agent:The subagent said: sub",
      "user:sleep", "note:[Request interrupted by user]",
      "note:This session is being continued from a previous conversation that ran out of context. The summary: the person and the fake claude exchanged words.",
    ])
    expect(fileRows.map(said)).toEqual(live.filter(line => !line.startsWith("note:Claude Code raised")).map(line => line.replace(/agent:(Bash|AskUserQuestion|Task)\/running/, "agent:$1/done")))
    expect(of(events, "refused")).toEqual([])
    expect(resume).toEqual({ sessionId: expect.stringMatching(/^[0-9a-f-]{36}$/), cwd: expect.any(String) })
    expect(of(events, "status").map(event => `${event.status}${event.busy === undefined ? "" : `/${event.busy}`}`)).toEqual([
      "running", "idle", "running", "idle", "running", "idle", "running", "idle", "running", "idle", "running", "idle", "running/compacting", "running", "idle",
    ])
  })
})

describe("code mode in a Claude Code session", () => {
  const stream = (event: Record<string, unknown>) => ({ type: "stream_event", event, session_id: "s", parent_tool_use_id: null })
  const piece = (partial_json: string) => stream({ type: "content_block_delta", index: 1, delta: { type: "input_json_delta", partial_json } })
  const messageStart = stream({ type: "message_start", message: { model: "claude-sonnet-5", id: "m", role: "assistant", content: [], usage: { input_tokens: 1 } } })
  const home = Object.freeze({ HOME: "/home/me" })
  const launch = (options: Parameters<typeof claudeCode>[0]) =>
    claudeCode(options).command({ newId: () => "11111111-1111-4111-8111-111111111111", stateDir: "/s", files: { "tend-claude-code.md": "/g" }, environment: home }).args

  test("the setup's plugin directories ride the launch, each as --plugin-dir, before the author's own arguments; the model catalog still reads", () => {
    const args = launch({ plugins: ["/opt/claude-codemode", "/opt/other"], args: ["--add-dir", "/src"] })
    expect(args.join(" ")).toContain("--plugin-dir /opt/claude-codemode --plugin-dir /opt/other")
    expect(args.join(" ")).toEndWith("--add-dir /src")
    expect(args.indexOf("--plugin-dir")).toBeLessThan(args.indexOf("--add-dir"))
    expect(claudeCode({ plugins: ["/opt/claude-codemode"] }).modelDiscovery).toBeDefined()
    expect(launch({})).not.toContain("--plugin-dir")
    expect(() => claudeCode({ plugins: ["claude-codemode"] })).toThrow(/plugins are absolute directories/)
    expect(() => claudeCode({ plugins: "/opt/claude-codemode" } as never)).toThrow(/plugins are absolute directories/)
  })

  const code = 'const a = await tool("Read", { file_path: "a.txt" }); const m = await tool("mcp__tend__sessions_messages", {}); log("done"); return { a: a.text }'
  const returned = '{"a":"1\\thello","m":"{\\"messages\\":[]}"}\n\nlog:\ndone\nsecond line\n\ntool calls: Read ×2, mcp__tend__sessions_messages'
  const failed = "<tool_use_error>The program failed: Error: boom on purpose\n\nlog:\ngot false\n\ntool calls: mcp__tend__sessions_messages</tool_use_error>"
  const called = { type: "assistant", uuid: "u1", message: { role: "assistant", content: [{ type: "tool_use", id: "toolu_cm", name: "mcp__codemode__run", input: { code } }] }, parent_tool_use_id: null, session_id: "s" }
  const answered = (content: string, isError: boolean, recorded: string) => ({
    type: "user", uuid: "u2", parentUuid: "u1",
    message: { role: "user", content: [{ type: "tool_result", tool_use_id: "toolu_cm", content, ...(isError ? { is_error: true } : {}) }] },
    parent_tool_use_id: null, session_id: "s", tool_use_result: recorded, toolUseResult: recorded,
  })
  const toolPartsOf = (events: readonly ConversationEvent[]) =>
    events.flatMap(event => event.kind === "item" ? event.item.parts.filter(part => part.kind === "tool") : [])

  test("a codemode run reads as its program, its returned value, its log lines and the calls it made, counted by tool", () => {
    const { events } = fold([called, answered(returned, false, returned)])
    const [call, result] = toolPartsOf(events)
    expect(call).toMatchObject({ kind: "tool", callId: "toolu_cm", name: "mcp__codemode__run", input: { code } })
    expect(result).toEqual({
      kind: "tool", callId: "toolu_cm", name: "mcp__codemode__run", state: "done", output: returned,
      detail: { codeMode: {
        outcome: { kind: "returned", text: '{"a":"1\\thello","m":"{\\"messages\\":[]}"}' },
        logs: ["done", "second line"],
        calls: [{ tool: "Read", count: 2 }, { tool: "mcp__tend__sessions_messages", count: 1 }],
        elapsedMs: null,
      } },
    })
  })

  test("a failed run reads as the failure's reason, with the log and the calls that already ran", () => {
    const { events } = fold([called, answered(failed, true, `Error: ${failed.slice("<tool_use_error>".length, -"</tool_use_error>".length)}`)])
    expect(toolPartsOf(events)[1]).toMatchObject({ state: "failed", detail: { codeMode: {
      outcome: { kind: "failed", reason: "Error: boom on purpose" },
      logs: ["got false"],
      calls: [{ tool: "mcp__tend__sessions_messages", count: 1 }],
    } } })
  })

  test("a run that made no calls and logged nothing is only its value; another tool's result keeps the program's own record", () => {
    const { events } = fold([called, answered("(no value returned)", false, "(no value returned)")])
    expect(toolPartsOf(events)[1]!.detail).toEqual({ codeMode: { outcome: { kind: "returned", text: "(no value returned)" }, logs: [], calls: [], elapsedMs: null } })
    const read = { ...called, message: { role: "assistant", content: [{ type: "tool_use", id: "toolu_cm", name: "Read", input: { file_path: "a.txt" } }] } }
    expect(toolPartsOf(fold([read, answered("1\thello", false, "raw record")]).events)[1]!.detail).toBe("raw record")
  })

  test("a program streams as it is written: each piece of input opens the running row with the code so far, until the block ends", () => {
    const { events } = fold([
      messageStart,
      stream({ type: "content_block_start", index: 1, content_block: { type: "tool_use", id: "toolu_cm", name: "mcp__codemode__run", input: {} } }),
      piece(""),
      piece('{"code": "const a = await tool(\\"Re'),
      piece('ad\\", {});\\nreturn a'),
      piece('.text"}'),
      stream({ type: "content_block_stop", index: 1 }),
    ])
    const deltas = events.flatMap(event => event.kind === "delta" ? [event.delta] : [])
    const running = { codeMode: { outcome: { kind: "running" }, logs: [], calls: [], elapsedMs: null } }
    expect(deltas).toEqual([
      { part: 1, op: "open", body: { kind: "tool", callId: "toolu_cm", name: "mcp__codemode__run", state: "running", detail: running } },
      { part: 1, op: "open", body: { kind: "tool", callId: "toolu_cm", name: "mcp__codemode__run", input: { code: 'const a = await tool("Re' }, inputCompleteness: "preview", state: "running", detail: running } },
      { part: 1, op: "open", body: { kind: "tool", callId: "toolu_cm", name: "mcp__codemode__run", input: { code: 'const a = await tool("Read", {});\nreturn a' }, inputCompleteness: "preview", state: "running", detail: running } },
      { part: 1, op: "open", body: { kind: "tool", callId: "toolu_cm", name: "mcp__codemode__run", input: { code: 'const a = await tool("Read", {});\nreturn a.text' }, inputCompleteness: "preview", state: "running", detail: running } },
      { part: 1, op: "close" },
    ])
  })

  test("a long input previews only its first stretch: past it the row waits for the whole call, and the memo stops carrying the text", () => {
    const started = fold([
      messageStart,
      stream({ type: "content_block_start", index: 1, content_block: { type: "tool_use", id: "toolu_w", name: "Write", input: {} } }),
      piece('{"file_path": "/w/big.txt", "content": "'),
    ])
    const line = "a line of the file, \\\"quoted\\\"\\n"
    const pieces = Array.from({ length: 20_000 }, () => piece(line))
    const written = fold(pieces, started.memo)
    const previews = written.events.filter(event => event.kind === "delta")
    expect(previews.length).toBeGreaterThan(0)
    expect(previews.length).toBeLessThan(pieces.length)
    expect(JSON.stringify(written.memo).length).toBeLessThan(64 * 1024)
    expect(fold([stream({ type: "content_block_stop", index: 1 })], written.memo).events).toEqual([{ kind: "delta", delta: { part: 1, op: "close" } }])
  })

  test("a new message forgets every open part, a half-written input with it", () => {
    const opened = fold([
      messageStart,
      stream({ type: "content_block_start", index: 1, content_block: { type: "tool_use", id: "toolu_cm", name: "mcp__codemode__run", input: {} } }),
      piece('{"code": "ret'),
    ])
    const after = fold([messageStart, piece('urn 1"}'), stream({ type: "content_block_stop", index: 1 })], opened.memo)
    expect(after.events.filter(event => event.kind === "delta")).toEqual([])
  })

  test("the resting transcript reads a run the same way", () => {
    const rows = claudeTranscriptRowsOf([{ ...called, sessionId: "s" }, answered(returned, false, returned)])
    expect(rows.map(row => row.item.role)).toEqual(["agent", "tool"])
    expect(rows[1]!.item.parts[0]).toMatchObject({ name: "mcp__codemode__run", detail: { codeMode: { logs: ["done", "second line"], calls: [{ tool: "Read", count: 2 }, { tool: "mcp__tend__sessions_messages", count: 1 }] } } })
  })
})
