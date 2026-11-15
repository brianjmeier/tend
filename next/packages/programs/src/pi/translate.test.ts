import { describe, expect, test } from "bun:test"

import { WindowName, itemRef, type ModelRefusal } from "../index"
import { answerOf, refusalOf, translate } from "./translate"

const line = (frame: object): string => JSON.stringify(frame)

const spent = (reason: string): ModelRefusal => ({ kind: "spent", window: WindowName.spelled("budget"), resets: null, reason })

const ended = (message: object): string => line({ type: "message_end", message })

const failed = (errorMessage: string): string =>
  ended({ role: "assistant", content: [], responseId: "chatcmpl-1", usage: { input: 3, output: 0 }, stopReason: "error", errorMessage })

describe("how Pi's failures decode", () => {
  test("LiteLLM's budget 429 spends the budget window keeping its message, any other 429 is rate limited, a 401 or an expired key is signed out", () => {
    const budget = `429 ${JSON.stringify({ error: { message: "ExceededBudget: User=ana over budget", type: "budget_exceeded" } })}`
    expect(refusalOf(budget)).toEqual(spent("ExceededBudget: User=ana over budget"))
    expect(refusalOf("429 Budget has been exceeded! Current cost: 51.2, Max budget: 50.0")).toEqual(spent("Budget has been exceeded"))
    expect(refusalOf("429 Too many requests, slow down")).toEqual({ kind: "rate-limited", resets: null })
    expect(refusalOf("401 Invalid proxy server token passed")).toEqual({ kind: "signed-out" })
    expect(refusalOf("Your authentication token has expired. Please sign in again.")).toEqual({ kind: "signed-out" })
    expect(refusalOf("401: invalid api key, fetch failed")).toEqual({ kind: "signed-out" })
    expect(refusalOf("4290 is not a status")).toBeNull()
  })

  test("a 5xx, a dropped connection and a gateway's missing model-group 404 are server errors, asked again", () => {
    const modelGroup = "litellm.NotFoundError: NotFoundError: Fireworks_aiException - No fallback model group found for lookup_groups=fireworks/global/deepseek-v4-1-flash. Fallbacks=[]. Received Model Group=fireworks/global/deepseek-v4-1-flash"
    const errors = [
      "503 Service Unavailable",
      "500 Internal server error mentioning 429",
      "fetch failed",
      "read ECONNRESET",
      "connect ETIMEDOUT 10.0.0.1:443",
      "socket hang up",
      modelGroup,
      "404: Received Model Group=fireworks/global/deepseek-v4-1-flash",
    ]
    for (const error of errors) expect([error, refusalOf(error)]).toEqual([error, { kind: "server-error" }])
  })

  test("a plain missing model, a bad request, a forbidden call and a content filter are not asked again", () => {
    expect(refusalOf("404: model not found")).toBeNull()
    expect(refusalOf("400: bad request")).toBeNull()
    expect(refusalOf("403 forbidden, fetch failed")).toBeNull()
    expect(refusalOf("5000 is not a status")).toBeNull()
    expect(refusalOf("upstream said: finish_reason: content_filter")).toEqual({ kind: "content-refused" })
  })

  test("an assistant message that stopped on an error says why the model would not answer, after its usage", () => {
    expect(translate(failed("429 Too many requests"))).toEqual([
      { kind: "usage", inputTokens: 3, outputTokens: 0 },
      { kind: "model-refused", refusal: { kind: "rate-limited", resets: null } },
    ])
    const aborted = ended({ role: "assistant", content: [], usage: { input: 0, output: 0 }, stopReason: "aborted", errorMessage: "Request aborted" })
    expect(translate(aborted)).toEqual([{ kind: "usage", inputTokens: 0, outputTokens: 0 }])
  })
})

describe("a Pi rpc line becomes the program's events", () => {
  test("the agent's start and settling start and end the turn, and a compaction says how it ended", () => {
    expect(translate(line({ type: "agent_start" }))).toEqual([{ kind: "turn-started" }])
    expect(translate(line({ type: "agent_end", messages: [] }))).toEqual([])
    expect(translate(line({ type: "agent_settled", aborted: false }))).toEqual([{ kind: "turn-ended" }])
    expect(translate(line({ type: "compaction_start" }))).toEqual([{ kind: "compacting" }])
    expect(translate(line({ type: "compaction_end", result: { summary: "…" } }))).toEqual([{ kind: "context-reset" }])
    expect(translate(line({ type: "compaction_end", aborted: true }))).toEqual([{ kind: "compaction-failed" }])
  })

  test("an assistant message's words are one message item named by its response id, else its timestamp", () => {
    const item = itemRef("chatcmpl-1")
    const said = { role: "assistant", content: [{ type: "thinking", thinking: "hm" }, { type: "text", text: "Jam is " }, { type: "text", text: "shelved." }], responseId: "chatcmpl-1", usage: { input: 5, output: 2 }, stopReason: "stop" }
    expect(translate(ended(said))).toEqual([
      { kind: "item-opened", item, what: { kind: "message" } },
      { kind: "text-delta", item, text: "Jam is shelved." },
      { kind: "item-closed", item, outcome: { kind: "done" } },
      { kind: "usage", inputTokens: 5, outputTokens: 2 },
    ])
    const stamped = translate(ended({ role: "assistant", content: [{ type: "text", text: "hi" }], timestamp: 1793355081295 }))
    expect(stamped[0]).toEqual({ kind: "item-opened", item: itemRef("1793355081295"), what: { kind: "message" } })
    expect(translate(ended({ role: "user", content: [{ type: "text", text: "go" }], timestamp: 1 }))).toEqual([])
  })

  test("Pi's own tool opens a command item and Tend's tool a tool item under the tool's own name; a call another tool made says nothing", () => {
    const start = (toolName: string, args: object, nested: boolean): string =>
      line({ type: "tool_execution_start", toolCallId: "call_1", toolName, args, ...(nested ? { parentToolCallId: "call_0" } : {}) })
    expect(translate(start("bash", { command: "true" }, false))).toEqual([{ kind: "item-opened", item: itemRef("call_1"), what: { kind: "command", line: "true" } }])
    expect(translate(start("read", { path: "a.ts" }, false))).toEqual([{ kind: "item-opened", item: itemRef("call_1"), what: { kind: "command", line: "read {\"path\":\"a.ts\"}" } }])
    expect(translate(start("mcp__tend_00112233445566ff__shelf_put", { item: "jam" }, false))).toEqual([{ kind: "item-opened", item: itemRef("call_1"), what: { kind: "tool", tool: "shelf_put" } }])
    expect(translate(start("bash", { command: "true" }, true))).toEqual([])
  })

  test("a tool's end closes its item done, failed with its words when it errs, or blocked with the gate's words when its error carries them", () => {
    const end = (text: string, isError: boolean): string =>
      line({ type: "tool_execution_end", toolCallId: "call_1", toolName: "bash", result: { content: [{ type: "text", text }] }, isError })
    expect(translate(end("(no output)", false))).toEqual([{ kind: "item-closed", item: itemRef("call_1"), outcome: { kind: "done" } }])
    expect(translate(end("exit 1", true))).toEqual([{ kind: "item-closed", item: itemRef("call_1"), outcome: { kind: "failed", why: "exit 1" } }])
    expect(translate(end("Tend's gate: the gate refused this command", true))).toEqual([
      { kind: "item-closed", item: itemRef("call_1"), outcome: { kind: "blocked", why: "Tend's gate: the gate refused this command" } },
    ])
  })

  test("a failed call whose own output names the gate further in reads failed, not blocked", () => {
    const said = "grep: no rule matched \"Tend's gate\""
    const end = line({ type: "tool_execution_end", toolCallId: "call_1", toolName: "bash", result: { content: [{ type: "text", text: said }] }, isError: true })
    expect(translate(end)).toEqual([{ kind: "item-closed", item: itemRef("call_1"), outcome: { kind: "failed", why: said } }])
  })

  test("a line that is not JSON, or says nothing Tend reads, gives no event", () => {
    expect(translate("not json")).toEqual([])
    expect(translate(line({ type: "message_update" }))).toEqual([])
    expect(translate(line({ type: "extension_error", error: "no loaded extension connects MCP servers" }))).toEqual([])
  })
})

describe("Pi's answer to a command", () => {
  test("is read by the command's id, and a refusal keeps Pi's words", () => {
    expect(answerOf(line({ id: "tend-1", type: "response", command: "prompt", success: true }))).toEqual({ id: "tend-1", success: true, error: "no reason given" })
    expect(answerOf(line({ id: "tend-2", type: "response", command: "prompt", success: false, error: "No model selected" }))).toEqual({ id: "tend-2", success: false, error: "No model selected" })
    expect(answerOf(line({ type: "response", command: "abort", success: true }))).toBeNull()
    expect(answerOf(line({ type: "agent_start" }))).toBeNull()
  })
})
