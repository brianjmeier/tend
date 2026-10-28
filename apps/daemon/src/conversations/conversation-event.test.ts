import { describe, expect, test } from "bun:test"

import type { ConversationEvent } from "../../../../packages/tend/src/index"
import { decodeConversationEvent, decodeProgramDescription } from "./conversation-event"

const refuse = (detail: string): never => { throw new Error(detail) }
const decode = (value: unknown) => decodeConversationEvent(value, "event", refuse)

describe("the seam's decoder", () => {
  test("every published kind round-trips whole, the program's own objects untouched", () => {
    const events: unknown[] = [
      { kind: "status", status: "idle", busy: "compacting" },
      { kind: "settled", cursor: "9" },
      { kind: "background", tasks: 2 },
      { kind: "item", item: { role: "agent", parts: [{ kind: "text", text: "hi" }], at: "now", detail: { raw: 1 } }, cursor: "1" },
      { kind: "delta", delta: { part: 0, op: "open", body: { kind: "thinking", text: "" } } },
      { kind: "request", ask: { requestId: "q1", kind: "permission", options: [{ value: "refuse", label: "Refuse" }], lean: "refuse", detail: { any: ["thing"] } } },
      { kind: "request", ask: { requestId: "q2", kind: "questions", title: "A few things", expiresAt: "2026-09-21T00:00:00Z", detail: { block: 1 }, questions: [
        { id: "scope", kind: "select", title: "Which scope?", options: [{ value: "dashboard", label: "dashboard-only", description: "the small one" }, { value: "shared", label: "shared" }] },
        { id: "lanes", kind: "select", message: "Which lanes?", multiple: true, options: [{ value: "a", label: "A" }, { value: "b", label: "B" }] },
        { id: "why", kind: "text", placeholder: "Why?" },
        { id: "code", kind: "secret", open: "https://example.test/sign-in" },
      ] } },
      { kind: "answered", requestId: "q1" },
      { kind: "statusLine", text: null },
      { kind: "chips", chips: [{ id: "context", label: "context", value: "4%" }, { label: "cost", value: "$1" }] },
      { kind: "widget", key: "branch", placement: "belowEditor", lines: ["accepted"] },
      { kind: "widget", key: "branch", placement: "aboveEditor", lines: null },
      { kind: "draft", text: "unsent" },
      { kind: "queue", queued: [{ delivery: "queue", message: "next" }] },
      { kind: "described", commandId: "tend-cmd-1", program: {
        label: "fake", detail: { palette: true },
        settings: [
          { id: "model", label: "Model", kind: "choice", value: "a", worn: true, options: [{ value: "a", label: "A", description: "the a" }] },
          { id: "voice", label: "Voice", kind: "text" },
          { id: "compact", label: "Compact", kind: "action" },
        ],
        commands: [{ id: "reload", label: "/reload", description: "Reload" }],
        chips: [],
      } },
      { kind: "history", commandId: "tend-cmd-2", next: "3", items: [{ item: { role: "user", parts: [] }, cursor: "2" }] },
      { kind: "resume", resume: { session: "/anything/at/all", nested: [1, { deep: true }] } },
      { kind: "accepted", commandId: "tend-cmd-3" },
      { kind: "accepted", commandId: "tend-cmd-5", disposition: "queued" },
      { kind: "refused", commandId: "tend-cmd-4", message: "no" },
      { kind: "refused", commandId: "tend-cmd-4", message: "busy", busy: "compacting" },
      { kind: "refused", commandId: "tend-cmd-4", message: "busy", busy: "processing" },
      { kind: "withdrawn", commandId: "tend-cmd-6", messages: ["first", "second"] },
      { kind: "exited", code: null, reason: "gone" },
      { kind: "limit", limit: { window: "five_hour", resetsAt: "2026-09-16T16:20:00.000Z", utilization: 0.87, exhausted: false, detail: "87% used." } },
      { kind: "limit", limit: { window: "usage", exhausted: true, detail: "You've hit your usage limit." } },
      { kind: "limit", limit: { window: "usage", exhausted: true, detail: "You've hit your usage limit." }, isTurnRefused: true },
    ]
    for (const event of events) expect(decode(event)).toEqual(event as ConversationEvent)
  })

  test("what is not published is refused by name: a stranger kind, an excess key, a role or a setting kind outside the vocabulary", () => {
    expect(() => decode({ kind: "weather", fine: true })).toThrow("event.kind is unknown")
    expect(() => decode({ kind: "status", status: "running", extra: 1 })).toThrow('event carries an unknown key "extra"')
    expect(() => decode({ kind: "status", status: "thinking" })).toThrow("event.status is unknown")
    expect(() => decode({ kind: "item", item: { role: "system", parts: [] } })).toThrow("event.item.role")
    expect(() => decode({ kind: "delta", delta: { part: 0, op: "append" } })).toThrow("event.delta")
    expect(() => decode({ kind: "widget", key: "k", placement: "sideways", lines: [] })).toThrow("event.placement is unknown")
    expect(() => decode({ kind: "widget", key: "k", placement: "aboveEditor", lines: [1] })).toThrow("event.lines must be an array of strings or null")
    expect(() => decode({ kind: "described", program: { settings: [{ id: "x", label: "X", kind: "slider" }] } })).toThrow("event.program.settings[0].kind is unknown")
    expect(() => decode({ kind: "described", program: { settings: [{ id: "x", label: "X", kind: "choice" }] } })).toThrow('event.program.settings[0] is missing "options"')
    expect(() => decode({ kind: "described", program: { settings: [{ id: "x", label: "X", kind: "action", value: "v" }] } })).toThrow('event.program.settings[0] carries an unknown key "value"')
    expect(() => decode({ kind: "described", program: { commands: [{ id: "c" }] } })).toThrow('event.program.commands[0] is missing "label"')
    expect(() => decode({ kind: "described", program: { chips: [{ label: "x", value: "y", tone: "warm" }] } })).toThrow('event.program.chips[0] carries an unknown key "tone"')
    expect(() => decode({ kind: "history", items: [{ item: { role: "user", parts: [] } }] })).toThrow('event.items[0] is missing "cursor"')
    expect(() => decode({ kind: "request", ask: { requestId: "q1", kind: "select", options: ["Refuse"] } })).toThrow("event.ask.options[0]")
    expect(() => decode({ kind: "request", ask: { requestId: "q1", kind: "select", options: [{ value: "refuse" }] } })).toThrow('event.ask.options[0] is missing "label"')
    expect(() => decode({ kind: "request", ask: { requestId: "q1", kind: "select", options: [{ value: "", label: "Refuse" }] } })).toThrow("event.ask.options[0].value")
    const questions = (ask: object) => decode({ kind: "request", ask: { requestId: "q1", kind: "questions", ...ask } })
    expect(() => questions({ questions: [] })).toThrow("event.ask.questions must hold between 1 and 32 questions")
    expect(() => questions({ questions: Array.from({ length: 33 }, (_, index) => ({ id: `q${index}`, kind: "text" })) })).toThrow("event.ask.questions must hold between 1 and 32 questions")
    expect(() => questions({ questions: [{ id: "a", kind: "text" }, { id: "a", kind: "text" }] })).toThrow("event.ask.questions carries duplicate question ids")
    expect(() => questions({ questions: [{ id: "", kind: "text" }] })).toThrow("event.ask.questions[0].id must be a non-empty string")
    expect(() => questions({ questions: [{ id: "a", kind: "editor" }] })).toThrow("event.ask.questions[0].kind is unknown")
    expect(() => questions({ questions: [{ id: "a", kind: "text", options: [{ value: "x", label: "X" }] }] })).toThrow('event.ask.questions[0] carries an unknown key "options"')
    expect(() => questions({ questions: [{ id: "a", kind: "select", open: "https://example.test/x" }] })).toThrow('event.ask.questions[0] carries an unknown key "open"')
    expect(() => questions({ questions: [{ id: "a", kind: "text", multiple: true }] })).toThrow('event.ask.questions[0] carries an unknown key "multiple"')
    expect(() => questions({ questions: [{ id: "a", kind: "secret", open: "not-a-web-address" }] })).toThrow("event.ask.questions[0].open must be a web address")
    expect(() => questions({ questions: [{ id: "a", kind: "select", options: [{ value: "x", label: "X", description: "the x" }] }] })).not.toThrow()
    expect(() => questions({ questions: [{ id: "a", kind: "select", options: [{ value: "x", label: "X", description: "the x", tone: "warm" }] }] })).toThrow('event.ask.questions[0].options[0] carries an unknown key "tone"')
    expect(() => questions({ questions: [{ id: "a", kind: "select", options: "x" }] })).toThrow("event.ask.questions[0].options must be an array")
    expect(() => questions({ questions: [{ id: "a", kind: "text" }], options: [{ value: "x", label: "X" }] })).toThrow("a single ask's fields ride a single ask alone")
    expect(() => questions({ questions: [{ id: "a", kind: "text" }], placeholder: "words" })).toThrow("a single ask's fields ride a single ask alone")
    expect(() => questions({})).toThrow("event.ask.questions must hold at least one question")
    expect(() => decode({ kind: "request", ask: { requestId: "q1", kind: "select", options: [], multiple: {} } })).toThrow("event.ask.multiple must be a boolean")
    expect(() => decode({ kind: "request", ask: { requestId: "q1", kind: "permission", options: [], multiple: true } })).toThrow("event.ask.multiple rides a select alone")
    expect(() => decode({ kind: "request", ask: { requestId: "q1", kind: "text", questions: [{ id: "a", kind: "text" }] } })).toThrow("event.ask.questions rides a questions ask alone")
    expect(() => decode({ kind: "refused", commandId: "c" })).toThrow('event is missing "message"')
    expect(() => decode({ kind: "withdrawn", commandId: "c", messages: ["a", 2] })).toThrow("event.messages[1]")
    expect(() => decode({ kind: "exited", code: 1.5 })).toThrow("event.code")
    expect(() => decode({ kind: "background", tasks: -1 })).toThrow("event.tasks must be a non-negative integer")
    expect(() => decode({ kind: "background", tasks: 1, extra: true })).toThrow('event carries an unknown key "extra"')
    expect(() => decode({ kind: "accepted", commandId: "c", disposition: "later" })).toThrow("event.disposition is unknown")
    expect(() => decode("status")).toThrow("event must be an object")
    const limit = (fields: object) => decode({ kind: "limit", limit: { window: "five_hour", exhausted: true, detail: "spent", ...fields } })
    expect(() => limit({ window: "" })).toThrow("event.limit.window")
    expect(() => limit({ exhausted: "yes" })).toThrow("event.limit.exhausted must be a boolean")
    expect(() => limit({ resetsAt: "soon" })).toThrow("event.limit.resetsAt must be a date")
    expect(() => limit({ utilization: -0.1 })).toThrow("event.limit.utilization must be a non-negative number")
    expect(() => limit({ utilization: "87%" })).toThrow("event.limit.utilization must be a non-negative number")
    expect(() => limit({ plan: "pro" })).toThrow('event.limit carries an unknown key "plan"')
    expect(() => decode({ kind: "limit", limit: { window: "five_hour", exhausted: true } })).toThrow('event.limit is missing "detail"')
    expect(() => decode({ kind: "limit", limit: { window: "five_hour", exhausted: true, detail: "spent" }, isTurnRefused: "yes" })).toThrow("event.isTurnRefused must be a boolean")
  })

  test("a partial description keeps only the keys it names", () => {
    expect(decodeProgramDescription({ label: "pi" }, "d", refuse)).toEqual({ label: "pi" })
    expect(decodeProgramDescription({ detail: null }, "d", refuse)).toEqual({ detail: null })
    expect(decodeProgramDescription({}, "d", refuse)).toEqual({})
  })
})
