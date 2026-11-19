import { describe, expect, test } from "bun:test"

import { itemRef, prompt, resumeToken } from "../index"
import { interruptFrame, promptFrame } from "./frames"
import { following, stopAnswer, translate } from "./translate"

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

  test("assistant thinking with words is one thinking item, named by the line's uuid, and empty thinking says nothing", () => {
    const item = itemRef("1da252cd-3d8d-457a-9a5e-1d5a6dfbfc02")
    const thought = THINKING.replace('"thinking":""', '"thinking":"The shelf is full."')
    expect(translate(thought)).toEqual([
      { kind: "item-opened", item, what: { kind: "thinking" } },
      { kind: "text-delta", item, text: "The shelf is full." },
      { kind: "item-closed", item, outcome: { kind: "done" } },
    ])
  })

  test("a call of Tend's tool opens a tool item under the tool's own name with its arguments, and its result is its whole output and closes it done", () => {
    const item = itemRef("toolu_01PHAoVStKcmpBwpyYTKUVKw")
    expect(translate(TOOL_USE)).toEqual([
      { kind: "item-opened", item, what: { kind: "tool", tool: "shelf_put" } },
      { kind: "tool-input", item, input: { item: "jam" } },
    ])
    expect(translate(TOOL_DONE)).toEqual([
      { kind: "tool-output", item, output: { kind: "whole", text: "On the shelf: jam" } },
      { kind: "item-closed", item, outcome: { kind: "done" } },
    ])
  })

  test("Claude Code's own tool opens a command item with its arguments, and a refused one closes blocked with why", () => {
    const bash = itemRef("toolu_01Hi8BoyLfkBA2XWAsdXQU9y")
    expect(translate(BASH)).toEqual([
      { kind: "item-opened", item: bash, what: { kind: "command", line: "true" } },
      { kind: "tool-input", item: bash, input: { command: "true", description: "Run true" } },
    ])
    const refused = itemRef("toolu_01YFLt2qm4ruxXr76mapgMWt")
    const why = "PreToolUse:Bash hook error: the gate refused this command"
    expect(translate(TOOL_REFUSED)).toEqual([
      { kind: "tool-output", item: refused, output: { kind: "whole", text: why } },
      { kind: "item-closed", item: refused, outcome: { kind: "blocked", why } },
    ])
  })

  test("a call that ran and reported an error closes failed with its result's words, and one rejected without the error flag is still blocked", () => {
    const failed = itemRef("toolu_01Hi8BoyLfkBA2XWAsdXQU9y")
    expect(translate(TOOL_FAILED)).toEqual([
      { kind: "tool-output", item: failed, output: { kind: "whole", text: "Exit code 1" } },
      { kind: "item-closed", item: failed, outcome: { kind: "failed", why: "Exit code 1" } },
    ])
    const unflagged = TOOL_REFUSED.replace('"is_error":true', '"is_error":false')
    expect(translate(unflagged)[1]).toMatchObject({ outcome: { kind: "blocked" } })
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
    const asked = { description: "Reply with pong", prompt: "Say pong.", subagent_type: "general-purpose" }
    expect(translate(agent("Agent", asked, "toolu_01Agent"))).toEqual([
      { kind: "item-opened", item: itemRef("toolu_01Agent"), what: { kind: "agent", name: "Reply with pong" } },
      { kind: "tool-input", item: itemRef("toolu_01Agent"), input: asked },
    ])
    expect(translate(agent("Task", { prompt: "Say pong.", subagent_type: "Explore" }, "toolu_01Task"))[0]).toEqual({ kind: "item-opened", item: itemRef("toolu_01Task"), what: { kind: "agent", name: "Explore" } })
    expect(translate(report)).toEqual([
      { kind: "tool-output", item: itemRef("toolu_01Agent"), output: { kind: "whole", text: "pong" } },
      { kind: "item-closed", item: itemRef("toolu_01Agent"), outcome: { kind: "done" } },
    ])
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

const streamed = (event: object, parent: string | null = null): string => line({ type: "stream_event", event, session_id: CONVERSATION, parent_tool_use_id: parent, uuid: "e0e1e2e3-0000-4000-8000-000000000001" })

const MESSAGE_START = streamed({ type: "message_start", message: { id: "msg_live", type: "message", role: "assistant", content: [], model: "claude-haiku-5-5" } })

const whole = (block: object): string =>
  line({ type: "assistant", message: { id: "msg_live", role: "assistant", content: [block] }, session_id: CONVERSATION, parent_tool_use_id: null, uuid: "f0f1f2f3-0000-4000-8000-000000000002" })

describe("Claude Code's stream, read along one run", () => {
  test("thinking and words open as they start, grow with each delta, and close when their block stops, and the whole blocks after them say nothing again", () => {
    const follow = following()
    const thinking = itemRef("msg_live.0")
    const words = itemRef("msg_live.1")
    const heard = [
      MESSAGE_START,
      streamed({ type: "content_block_start", index: 0, content_block: { type: "thinking", thinking: "", signature: "" } }),
      streamed({ type: "content_block_delta", index: 0, delta: { type: "thinking_delta", thinking: "The shelf " } }),
      streamed({ type: "content_block_delta", index: 0, delta: { type: "thinking_delta", thinking: "is full." } }),
      streamed({ type: "content_block_stop", index: 0 }),
      whole({ type: "thinking", thinking: "The shelf is full.", signature: "c2ln" }),
      streamed({ type: "content_block_start", index: 1, content_block: { type: "text", text: "" } }),
      streamed({ type: "content_block_delta", index: 1, delta: { type: "text_delta", text: "Jam is " } }),
      streamed({ type: "content_block_delta", index: 1, delta: { type: "text_delta", text: "on the floor." } }),
      streamed({ type: "content_block_stop", index: 1 }),
      whole({ type: "text", text: "Jam is on the floor." }),
    ].flatMap(follow)
    expect(heard).toEqual([
      { kind: "item-opened", item: thinking, what: { kind: "thinking" } },
      { kind: "text-delta", item: thinking, text: "The shelf " },
      { kind: "text-delta", item: thinking, text: "is full." },
      { kind: "item-closed", item: thinking, outcome: { kind: "done" } },
      { kind: "item-opened", item: words, what: { kind: "message" } },
      { kind: "text-delta", item: words, text: "Jam is " },
      { kind: "text-delta", item: words, text: "on the floor." },
      { kind: "item-closed", item: words, outcome: { kind: "done" } },
    ])
  })

  test("a tool opens once its call is whole, with its arguments, so it is never named by half its input", () => {
    const follow = following()
    const item = itemRef("toolu_live")
    const block = { type: "tool_use", id: "toolu_live", name: "Bash", input: {} }
    const heard = [
      MESSAGE_START,
      streamed({ type: "content_block_start", index: 0, content_block: block }),
      streamed({ type: "content_block_delta", index: 0, delta: { type: "input_json_delta", partial_json: '{"command":"ls"}' } }),
      streamed({ type: "content_block_stop", index: 0 }),
      whole({ ...block, input: { command: "ls" } }),
    ].flatMap(follow)
    expect(heard).toEqual([
      { kind: "item-opened", item, what: { kind: "command", line: "ls" } },
      { kind: "tool-input", item, input: { command: "ls" } },
    ])
  })

  test("a message's blocks are named apart from the next message's, a sub-agent's stream says nothing, and lines that are not the stream read as they always do", () => {
    const follow = following()
    const second = streamed({ type: "message_start", message: { id: "msg_next", role: "assistant", content: [] } })
    const opening = streamed({ type: "content_block_start", index: 0, content_block: { type: "text", text: "Hi" } })
    expect([MESSAGE_START, opening].flatMap(follow)).toEqual([
      { kind: "item-opened", item: itemRef("msg_live.0"), what: { kind: "message" } },
      { kind: "text-delta", item: itemRef("msg_live.0"), text: "Hi" },
    ])
    expect([second, opening].flatMap(follow)[0]).toEqual({ kind: "item-opened", item: itemRef("msg_next.0"), what: { kind: "message" } })
    expect(follow(streamed({ type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "x" } }, "toolu_parent"))).toEqual([])
    expect(follow(RESULT)).toEqual(translate(RESULT))
    expect(follow(TEXT)).toEqual(translate(TEXT))
  })
})

describe("the frames written to Claude Code", () => {
  test("a prompt is one user message of text", () => {
    const frame = (text: string): string => {
      const framed = promptFrame(prompt(text))
      return framed.kind === "frame" ? framed.frame : framed.why
    }
    expect(JSON.parse(frame("put jam on the shelf"))).toEqual({ type: "user", message: { role: "user", content: [{ type: "text", text: "put jam on the shelf" }] } })
    expect(frame("two\nlines")).not.toContain("\n")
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
