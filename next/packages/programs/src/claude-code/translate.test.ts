import { describe, expect, test } from "bun:test"

import { itemRef, prompt, resumeToken } from "../index"
import { interruptFrame, promptFrame } from "./frames"
import { stopAnswer, translate } from "./translate"

const CONVERSATION = "9157e6bf-384f-4d96-b46a-a9cb3f156f41"

const line = (frame: object): string => JSON.stringify(frame)

const INIT = line({ type: "system", subtype: "init", cwd: "/work", session_id: CONVERSATION, tools: ["Task", "Bash"], mcp_servers: [] })

const HOOK_STARTED = line({ type: "system", subtype: "hook_started", hook_id: "ac5a42b3", hook_name: "SessionStart:startup", session_id: CONVERSATION })

const REPLAY = line({
  type: "user",
  message: { role: "user", content: [{ text: "put jam on the shelf", type: "text" }] },
  session_id: CONVERSATION,
  parent_tool_use_id: null,
  uuid: "73eacf26-e45c-4525-aff8-f317d539144f",
  isReplay: true,
})

const INTERRUPTED = line({
  type: "user",
  message: { role: "user", content: [{ type: "text", text: "[Request interrupted by user]" }] },
  parent_tool_use_id: null,
  session_id: CONVERSATION,
  uuid: "6b88d6f2-316a-4cc3-91c2-52245eaf07c6",
})

const THINKING = line({
  type: "assistant",
  message: { model: "claude-haiku-5-5", id: "msg_1", type: "message", role: "assistant", content: [{ type: "thinking", thinking: "", signature: "" }] },
  session_id: CONVERSATION,
  uuid: "1da252cd-3d8d-457a-9a5e-1d5a6dfbfc02",
})

const TOOL_USE = line({
  type: "assistant",
  message: { role: "assistant", content: [{ type: "tool_use", id: "toolu_01PHAoVStKcmpBwpyYTKUVKw", name: "mcp__tend_d1299cda6a5f3fe7__shelf_put", input: { item: "jam" }, caller: { type: "direct" } }] },
  session_id: CONVERSATION,
  uuid: "8fd6dce4-8276-4bc4-ae5d-b177b1132d0c",
})

const BASH = line({
  type: "assistant",
  message: { role: "assistant", content: [{ type: "tool_use", id: "toolu_01Hi8BoyLfkBA2XWAsdXQU9y", name: "Bash", input: { command: "true", description: "Run true" } }] },
  uuid: "5d76c39c-a71e-4c7e-9d3f-0d1f2a3b4c5d",
})

const TOOL_DONE = line({
  type: "user",
  message: { role: "user", content: [{ tool_use_id: "toolu_01PHAoVStKcmpBwpyYTKUVKw", type: "tool_result", content: [{ type: "text", text: "On the shelf: jam" }] }] },
  uuid: "8c3e5df3-84ac-41b2-bb76-38ee1af49aab",
  tool_result_meta: [{ id: "toolu_01PHAoVStKcmpBwpyYTKUVKw", permission_decision: { decision: "accept", source: "config", reason_type: "mode" } }],
})

const TOOL_REFUSED = line({
  type: "user",
  message: { role: "user", content: [{ type: "tool_result", content: "PreToolUse:Bash hook error: the gate refused this command", is_error: true, tool_use_id: "toolu_01YFLt2qm4ruxXr76mapgMWt" }] },
  uuid: "611159ac-fe2e-4ecd-be95-66a09e956d43",
  tool_result_meta: [{ id: "toolu_01YFLt2qm4ruxXr76mapgMWt", non_execution_kind: "permission-rule", permission_decision: { decision: "reject", source: "hook", reason_type: "hook" } }],
})

const TOOL_FAILED = line({
  type: "user",
  message: { role: "user", content: [{ type: "tool_result", content: "Exit code 1", is_error: true, tool_use_id: "toolu_01Hi8BoyLfkBA2XWAsdXQU9y" }] },
  uuid: "5c2b9a41-7e0d-4f3a-9b6c-2d8e1f0a3b47",
  tool_result_meta: [{ id: "toolu_01Hi8BoyLfkBA2XWAsdXQU9y", permission_decision: { decision: "accept" } }],
})

const TEXT = line({
  type: "assistant",
  message: { role: "assistant", content: [{ type: "text", text: "Jam is " }, { type: "text", text: "on the shelf." }] },
  session_id: CONVERSATION,
  uuid: "f2fe710a-a4fd-4a61-a50d-013d7992f441",
})

const RESULT = line({
  type: "result",
  subtype: "success",
  is_error: false,
  duration_api_ms: 10416,
  stop_reason: "end_turn",
  session_id: CONVERSATION,
  usage: { input_tokens: 8, cache_creation_input_tokens: 54141, output_tokens: 753 },
})

describe("a Claude Code line becomes the program's events", () => {
  test("init says how to resume the conversation, and other system lines say nothing", () => {
    expect(translate(INIT)).toEqual([{ kind: "resumable", token: resumeToken(CONVERSATION) }])
    expect(translate(HOOK_STARTED)).toEqual([])
  })

  test("the person's words replayed start the turn; other user words do not", () => {
    expect(translate(REPLAY)).toEqual([{ kind: "turn-started" }])
    expect(translate(INTERRUPTED)).toEqual([])
  })

  test("assistant text is one message item, opened, said and closed, named by the line's uuid", () => {
    const item = "f2fe710a-a4fd-4a61-a50d-013d7992f441"
    expect(translate(TEXT)).toEqual([
      { kind: "item-opened", item: itemRef(item), what: { kind: "message" } },
      { kind: "text-delta", item: itemRef(item), text: "Jam is on the shelf." },
      { kind: "item-closed", item: itemRef(item), outcome: { kind: "done" } },
    ])
    expect(translate(THINKING)).toEqual([])
  })

  test("a call of Tend's tool opens a tool item under the tool's own name, and its result closes it done", () => {
    const item = itemRef("toolu_01PHAoVStKcmpBwpyYTKUVKw")
    expect(translate(TOOL_USE)).toEqual([{ kind: "item-opened", item, what: { kind: "tool", tool: "shelf_put" } }])
    expect(translate(TOOL_DONE)).toEqual([{ kind: "item-closed", item, outcome: { kind: "done" } }])
  })

  test("Claude Code's own tool opens a command item, and a refused one closes blocked with why", () => {
    expect(translate(BASH)).toEqual([{ kind: "item-opened", item: itemRef("toolu_01Hi8BoyLfkBA2XWAsdXQU9y"), what: { kind: "command", line: "true" } }])
    expect(translate(TOOL_REFUSED)).toEqual([
      { kind: "item-closed", item: itemRef("toolu_01YFLt2qm4ruxXr76mapgMWt"), outcome: { kind: "blocked", why: "PreToolUse:Bash hook error: the gate refused this command" } },
    ])
  })

  test("a call that ran and reported an error closes failed with its result's words, and one rejected without the error flag is still blocked", () => {
    expect(translate(TOOL_FAILED)).toEqual([{ kind: "item-closed", item: itemRef("toolu_01Hi8BoyLfkBA2XWAsdXQU9y"), outcome: { kind: "failed", why: "Exit code 1" } }])
    const unflagged = TOOL_REFUSED.replace('"is_error":true', '"is_error":false')
    expect(translate(unflagged)[0]).toMatchObject({ outcome: { kind: "blocked" } })
  })

  test("a sub-agent call opens an agent item named by its description, or by its kind when it has none, and its report closes it", () => {
    const agent = (name: string, input: object, id: string): string =>
      line({ type: "assistant", message: { role: "assistant", content: [{ type: "tool_use", id, name, input }] }, uuid: "0c1d2e3f-0000-4000-8000-00000000000a" })
    const report = line({
      type: "user",
      message: { role: "user", content: [{ tool_use_id: "toolu_01Agent", type: "tool_result", content: [{ type: "text", text: "pong" }] }] },
      uuid: "0c1d2e3f-0000-4000-8000-00000000000b",
      tool_use_result: { status: "completed", agentId: "a0b1c2d3e4f5a6b7c", content: [{ type: "text", text: "pong" }] },
    })
    expect(translate(agent("Agent", { description: "Reply with pong", prompt: "Say pong.", subagent_type: "general-purpose" }, "toolu_01Agent"))).toEqual([
      { kind: "item-opened", item: itemRef("toolu_01Agent"), what: { kind: "agent", name: "Reply with pong" } },
    ])
    expect(translate(agent("Task", { prompt: "Say pong.", subagent_type: "Explore" }, "toolu_01Task"))).toEqual([
      { kind: "item-opened", item: itemRef("toolu_01Task"), what: { kind: "agent", name: "Explore" } },
    ])
    expect(translate(report)).toEqual([{ kind: "item-closed", item: itemRef("toolu_01Agent"), outcome: { kind: "done" } }])
  })

  test("compaction starting says compacting, a failed one says so, and its boundary resets the context", () => {
    const status = (fields: object): string => line({ type: "system", subtype: "status", session_id: CONVERSATION, uuid: "0c1d2e3f-0000-4000-8000-00000000000c", ...fields })
    expect(translate(status({ status: "compacting" }))).toEqual([{ kind: "compacting" }])
    expect(translate(status({ status: null, compact_result: "success" }))).toEqual([])
    expect(translate(status({ status: null, compact_result: "failed" }))).toEqual([{ kind: "compaction-failed" }])
    const boundary = line({ type: "system", subtype: "compact_boundary", session_id: CONVERSATION, compact_metadata: { trigger: "manual", pre_tokens: 900, post_tokens: 300 } })
    expect(translate(boundary)).toEqual([{ kind: "context-reset" }])
  })

  test("a result gives its usage and ends the turn", () => {
    expect(translate(RESULT)).toEqual([{ kind: "usage", inputTokens: 8, outputTokens: 753 }, { kind: "turn-ended" }])
  })

  test("a line that is not JSON, or not Claude Code's, says nothing, and every line reads the same however often", () => {
    expect(translate("not json")).toEqual([])
    expect(translate(line({ type: "control_response", response: { subtype: "success", request_id: "tend-stop-1" } }))).toEqual([])
    const all = [INIT, REPLAY, TOOL_USE, TOOL_DONE, TEXT, RESULT]
    const first = all.map(translate)
    expect([...all].reverse().map(translate).reverse()).toEqual(first)
  })
})

describe("the frames written to Claude Code", () => {
  test("a prompt is one user message of text", () => {
    expect(JSON.parse(promptFrame(prompt("put jam on the shelf")))).toEqual({ type: "user", message: { role: "user", content: [{ type: "text", text: "put jam on the shelf" }] } })
    expect(promptFrame(prompt("two\nlines"))).not.toContain("\n")
  })

  test("a stop is an interrupt request, and Claude Code's answer to it is read by its id", () => {
    expect(JSON.parse(interruptFrame("tend-stop-1"))).toEqual({ type: "control_request", request_id: "tend-stop-1", request: { subtype: "interrupt" } })
    const success = line({ type: "control_response", response: { subtype: "success", request_id: "tend-stop-1", response: { still_queued: [] } } })
    expect(stopAnswer(success)).toEqual({ request: "tend-stop-1", interrupt: { kind: "accepted" } })
    const failed = line({ type: "control_response", response: { subtype: "error", request_id: "tend-stop-2", error: "nothing to interrupt" } })
    expect(stopAnswer(failed)).toEqual({ request: "tend-stop-2", interrupt: { kind: "refused", why: "Claude Code would not interrupt its turn: nothing to interrupt" } })
    expect(stopAnswer(RESULT)).toBeNull()
  })
})
