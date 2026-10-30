
import { describe, expect, test } from "bun:test"
import { mkdirSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"

import { codex } from "./agents"
import {
  APPROVAL_POLICIES,
  CODEX_MEMO0,
  codexResumeOf,
  codexRolloutFileOf,
  codexDeveloperInstructionsOf,
  codexEffectiveChoiceOf,
  codexTranscriptRowsOf,
  codexTransport,
  type CodexMemo,
} from "./codex-transport"
import {
  CODEX_157_EMPTY_HISTORY_ANSWER,
  CODEX_157_HISTORY_ANSWER,
  CODEX_157_RESUME_TAPE,
  CODEX_157_START_TAPE,
  CODEX_157_TURN_STARTED,
  CODEX_HISTORY_ANSWER,
  CODEX_RATE_LIMITS_WARNING,
  CODEX_RESUME_TAPE,
  CODEX_ROLLOUT_LINES,
  CODEX_ROLLOUT_RELATIVE,
  CODEX_TAPE,
  CODEX_THREAD_ID,
  CODEX_USAGE_EXHAUSTED_TAPE,
} from "./codex-transport.fixtures"
import { DIRECT_CALLS, TEND_PRESENCE, tendSkillFor } from "./agent-guidance"

const TEND_MCP_OVERRIDES = [
  "-c", 'mcp_servers.tend.command="tend"',
  "-c", 'mcp_servers.tend.args=["mcp"]',
  "-c", 'mcp_servers.tend.env_vars=["TEND_SOCKET","TEND_SESSION_TOKEN"]',
]
import type { AgentProgram, ChildTransport, ConversationEvent } from "./index"
import { playFakeProgram } from "./test-support/play-fake-program"
import { ATTACHMENT_MANIFEST_HEADER } from "../../protocol/src/conversation-pages"

const transport = codexTransport({ guidance: "# Tend\n\nReach Tend through `tend`.", model: "gpt-5.3-codex" })

const fold = (frames: readonly unknown[], memo: unknown = transport.memo0): { events: ConversationEvent[]; memo: CodexMemo; replies: unknown[] } =>
  frames.reduce<{ events: ConversationEvent[]; memo: CodexMemo; replies: unknown[] }>((folded, frame) => {
    const { events, memo: next, reply } = transport.decode(frame, folded.memo)
    return { events: [...folded.events, ...events], memo: next as CodexMemo, replies: [...folded.replies, ...(reply ?? [])] }
  }, { events: [], memo: memo as CodexMemo, replies: [] })

const kinds = (events: readonly ConversationEvent[]): string[] => events.map(event => event.kind)
const optionsOf = (setting: unknown): string[] => (setting as { options?: { value: string }[] } | undefined)?.options?.map(option => option.value) ?? []
const valueOf = (setting: unknown): string | undefined => (setting as { value?: string } | undefined)?.value
const of = <Kind extends ConversationEvent["kind"]>(events: readonly ConversationEvent[], kind: Kind): Extract<ConversationEvent, { kind: Kind }>[] =>
  events.filter((event): event is Extract<ConversationEvent, { kind: Kind }> => event.kind === kind)
const said = (row: { item: { role: string; parts: readonly { kind: string; text?: string; name?: string; state?: string }[] } }): string =>
  `${row.item.role}:${row.item.parts.map(part => part.text ?? `${part.name ?? part.kind}/${part.state ?? ""}`).join("+")}`

const slice = (from: (frame: Record<string, unknown>) => boolean, to?: (frame: Record<string, unknown>) => boolean): Record<string, unknown>[] => {
  const start = CODEX_TAPE.findIndex(from)
  if (start === -1) throw new Error("the tape has no such start")
  const end = to === undefined ? CODEX_TAPE.length : CODEX_TAPE.findIndex((frame, index) => index > start && to(frame))
  return CODEX_TAPE.slice(start, end === -1 ? CODEX_TAPE.length : end)
}
const answers = (id: string) => (frame: Record<string, unknown>) => frame.id === id
const method = (name: string) => (frame: Record<string, unknown>) => frame.method === name

const described = (): CodexMemo => fold(slice(answers("tend-cmd-1#initialize"), answers("tend-cmd-2#prompt"))).memo

describe("continuing a manually interrupted Codex turn", () => {
  const started = { method: "turn/started", params: { threadId: CODEX_THREAD_ID, turn: { id: "turn_continue", status: "inProgress" } } }
  const stopped = { method: "turn/completed", params: { threadId: CODEX_THREAD_ID, turn: { id: "turn_continue", status: "interrupted" } } }
  const acknowledged = { id: "stop#abort#turn=turn_continue", result: {} }
  const offersContinue = (memo: unknown): boolean => {
    const result = transport.decode({ id: "read#describe", result: { data: [] } }, memo)
    return of(result.events, "described").some(event => event.program.settings?.some(setting => setting.id === "continue" && setting.kind === "action"))
  }

  for (const reversed of [false, true]) {
    test(`the manual stop is resumable when its acknowledgement arrives ${reversed ? "after" : "before"} settlement`, () => {
      const running = fold([started], described()).memo
      const frames = transport.encode({ kind: "abort" }, { commandId: "stop", memo: running })
      expect(frames).toEqual([{ id: acknowledged.id, method: "turn/interrupt", params: { threadId: CODEX_THREAD_ID, turnId: "turn_continue" } }])
      const settled = fold(reversed ? [stopped, acknowledged] : [acknowledged, stopped], running)
      expect(offersContinue(settled.memo)).toBe(true)
      expect(transport.encode({ kind: "configure", setting: "continue", value: null }, { commandId: "go", memo: settled.memo })).toEqual([
        { id: "go#continue#turn=turn_continue", method: "turn/start", params: { threadId: CODEX_THREAD_ID, input: [], model: "gpt-5.3-codex" } },
      ])
      const accepted = fold([{ id: "go#continue#turn=turn_continue", result: { turn: { id: "next", status: "inProgress" } } }], settled.memo)
      expect(offersContinue(accepted.memo)).toBe(false)
      expect(of(accepted.events, "accepted")).toEqual([{ kind: "accepted", commandId: "go" }])
      expect(of(accepted.events, "item")).toEqual([])
      expect(() => transport.encode({ kind: "configure", setting: "continue", value: null }, { commandId: "again", memo: accepted.memo })).toThrow(/manually interrupted/)
    })
  }

  test("completion, failure, and an interruption without a manual stop never offer Continue", () => {
    for (const status of ["completed", "failed", "interrupted"]) {
      const settled = fold([started, { ...stopped, params: { ...stopped.params, turn: { ...stopped.params.turn, status } } }], described())
      expect(offersContinue(settled.memo)).toBe(false)
      expect(() => transport.encode({ kind: "configure", setting: "continue", value: null }, { commandId: "go", memo: settled.memo })).toThrow(/manually interrupted/)
    }
  })

  test("a later turn consumes the continuation and a late stop acknowledgement cannot re-enable it", () => {
    const interrupted = fold([started, acknowledged, stopped], described())
    const next = { method: "turn/started", params: { threadId: CODEX_THREAD_ID, turn: { id: "later", status: "inProgress" } } }
    const later = fold([next, acknowledged], interrupted.memo)
    expect(offersContinue(later.memo)).toBe(false)
    expect(() => transport.encode({ kind: "configure", setting: "continue", value: null }, { commandId: "go", memo: later.memo })).toThrow(/manually interrupted/)
  })

  test("a refused continuation keeps the action available for retry", () => {
    const interrupted = fold([started, acknowledged, stopped], described())
    const refused = fold([{ id: "go#continue#turn=turn_continue", error: { code: -32600, message: "Try again." } }], interrupted.memo)
    expect(of(refused.events, "refused")).toEqual([{ kind: "refused", commandId: "go", message: "Try again." }])
    expect(offersContinue(refused.memo)).toBe(true)
  })
})

const threadRequestOf = (
  of: ChildTransport,
  options: { readonly configured?: string; readonly resume?: unknown; readonly commandId?: string } = {},
): { id: string; method: string; params: Record<string, unknown> } => {
  const frames = of.encode({ kind: "describe" }, { commandId: options.commandId ?? "tend-cmd-1", memo: CODEX_MEMO0, resume: options.resume }) as { id?: string; method: string }[]
  const read = frames.find(frame => frame.method === "config/read")
  if (read === undefined) throw new Error("the describe read no configuration")
  const decoded = of.decode({ id: read.id, result: { config: { developer_instructions: options.configured ?? null }, origins: {} } }, of.memo0)
  expect(decoded.events).toEqual([])
  expect(decoded.reply).toHaveLength(1)
  return decoded.reply![0] as { id: string; method: string; params: Record<string, unknown> }
}

test("config/read's layered model and effort are effective facts; a null answer says neither", () => {
  expect(codexEffectiveChoiceOf({ config: { model: "gpt-configured", model_reasoning_effort: "high" } })).toEqual({ model: "gpt-configured", effort: "high" })
  expect(codexEffectiveChoiceOf({ config: { model: null, model_reasoning_effort: null } })).toEqual({})
})

describe("decode folds the protocol into Tend's events", () => {
  test("a model-list upgrade marks only that offered Codex model as legacy", () => {
    const transport = codexTransport()
    const memo: CodexMemo = { ...CODEX_MEMO0, initialized: true, threadId: "thr_1" }
    const decoded = transport.decode({ id: "tend-cmd-1#describe", result: { data: [
      { id: "gpt-5.6-sol", model: "gpt-5.6-sol", displayName: "GPT-5.6 Sol", hidden: false, upgrade: "gpt-6-sol" },
      { id: "gpt-6-sol", model: "gpt-6-sol", displayName: "GPT-6 Sol", hidden: false },
    ] } }, memo)
    const updated = decoded.memo as CodexMemo
    expect(updated.facts.models).toMatchObject([
      { value: "gpt-5.6-sol", legacy: true },
      { value: "gpt-6-sol" },
    ])
    expect(updated.facts.models?.[1]).not.toHaveProperty("legacy")
  })

  test("the describe: the thread names the identity and the facts, the models answer the description, the describe is described and accepted once both have", () => {
    const { events, memo } = fold(slice(answers("tend-cmd-1#initialize"), answers("tend-cmd-2#prompt")))
    expect(kinds(events)).toEqual(["resume", "described", "accepted"])
    expect(of(events, "resume")[0]!.resume).toEqual({ threadId: CODEX_THREAD_ID, rollout: CODEX_ROLLOUT_RELATIVE })
    const last = of(events, "described").at(-1)!
    expect(last.commandId).toBe("tend-cmd-1")
    expect(last.program.label).toBe("Codex")
    const settings = Object.fromEntries((last.program.settings ?? []).map(setting => [setting.id, setting]))
    expect(settings.model).toMatchObject({ kind: "choice", label: "Model (next turn)", value: "gpt-5.3-codex", worn: true })
    expect(optionsOf(settings.model)).toEqual(["gpt-5.3-codex", "gpt-5.3-codex-spark"])
    expect(settings.effort).toMatchObject({ kind: "choice", label: "Reasoning (next turn)", value: "medium", worn: true })
    expect(optionsOf(settings.effort)).toEqual(["low", "medium", "high", "xhigh"])
    expect(settings.permissionMode).toMatchObject({ kind: "choice", label: "Approvals (next turn)", value: "on-request", worn: true })
    expect(optionsOf(settings.permissionMode)).toEqual(APPROVAL_POLICIES.map(policy => policy.value))
    expect(settings.serviceTier).toMatchObject({ kind: "text", label: "Service tier (next turn)", worn: true })
    expect(valueOf(settings.serviceTier)).toBeUndefined()
    expect(settings.compact).toEqual({ id: "compact", label: "Compact the context", kind: "action" })
    expect(last.program.chips).toEqual([{ label: "sandbox", value: "workspaceWrite" }])
    expect(memo.initialized).toBe(true)
    expect(memo.threadId).toBe(CODEX_THREAD_ID)
    expect(memo.facts.codexHome).toBe("/work/state/codex")
  })

  test("the models answering before the thread hold the acknowledgement until the thread does", () => {
    const frames = slice(answers("tend-cmd-1#initialize"), answers("tend-cmd-2#prompt"))
    const reordered = [frames[0]!, frames[1]!, frames[4]!, frames[2]!, frames[3]!]
    const { events } = fold(reordered)
    expect(kinds(events)).toEqual(["resume", "described", "accepted"])
    expect(of(events, "described")[0]!.commandId).toBe("tend-cmd-1")
    expect(of(events, "described")[0]!.program.settings?.find(setting => setting.id === "model")).toMatchObject({ value: "gpt-5.3-codex" })
    expect(of(events, "accepted")[0]!.commandId).toBe("tend-cmd-1")
  })

  test("a turn: the prompt is accepted, the run pill, the person's item, the reasoning and the message paint by part, the items land whole, the usage is a context chip, the turn settles", () => {
    const { events, memo } = fold(slice(answers("tend-cmd-2#prompt"), answers("tend-cmd-3#describe")), described())
    expect(kinds(events)).toEqual([
      "accepted", "status", "item",
      "delta", "delta", "delta", "delta", "delta", "item",
      "delta", "delta", "delta", "delta", "item",
      "chips", "status", "settled", "chips",
    ])
    expect(of(events, "item").map(said)).toEqual(["user:What is the secret word?", "agent:**Recalling the word**", "agent:marmalade"])
    const deltas = of(events, "delta").map(event => event.delta)
    expect(deltas[0]).toEqual({ part: 0, op: "open", body: { kind: "thinking", text: "" } })
    expect(deltas[1]).toEqual({ part: 0, op: "append", text: "\n\n" })
    expect(deltas[2]).toEqual({ part: 0, op: "append", text: "**Recalling" })
    expect(deltas[4]).toEqual({ part: 0, op: "close" })
    expect(deltas[5]).toEqual({ part: 1, op: "open", body: { kind: "text", text: "" } })
    expect(deltas[6]).toEqual({ part: 1, op: "append", text: "mar" })
    expect(deltas[8]).toEqual({ part: 1, op: "close" })
    expect(of(events, "status").map(event => event.status)).toEqual(["running", "idle"])
    expect(of(events, "settled")[0]!.cursor).toBe("turn_1")
    expect(of(events, "chips")[0]!.chips).toEqual([{ id: "context", label: "context", value: "5.2k / 258k (2%)" }, { label: "sandbox", value: "workspaceWrite" }])
    expect(memo.parts).toEqual({})
    expect(memo.turnId).toBeUndefined()
  })

  test("a command behind an approval: the tool paints on its own part, the request is a permission ask with the program's decisions, the reply is proven, the resolved request is answered, the result is a tool row", () => {
    const { events } = fold(slice(answers("tend-cmd-4#prompt"), answers("tend-cmd-6#configure#effort=high")), described())
    expect(kinds(events)).toEqual([
      "accepted", "status", "item", "delta", "request", "accepted", "answered", "delta", "item", "item",
      "delta", "delta", "delta", "item", "chips", "status", "settled", "chips",
    ])
    const ask = of(events, "request")[0]!.ask
    expect(ask).toMatchObject({ requestId: "7", kind: "permission", title: "Run a command", message: "printf hello\n\nThe sandbox does not allow this write." })
    expect(ask.options).toEqual([
      { value: "accept", label: "Allow" },
      { value: "acceptForSession", label: "Allow for this session", description: "Codex stops asking about this for the rest of the session." },
      { value: "decline", label: "Deny" },
    ])
    expect(ask.detail).toMatchObject({ id: 7, method: "item/commandExecution/requestApproval", decisions: ["accept", "acceptForSession", "decline"], itemId: "item_5" })
    expect(of(events, "request")[0]!.gated).toEqual({ calls: [{ kind: "shell", tool: "shell", subject: "printf hello" }], allow: "accept", refuse: "decline" })
    expect(of(events, "answered")[0]!.requestId).toBe("7")
    expect(of(events, "item").map(said)).toEqual(["user:print hello", "agent:shell/done", "tool:shell/done", "agent:Printed hello."])
    const result = of(events, "item")[2]!.item.parts[0]!
    expect(result).toMatchObject({ kind: "tool", callId: "item_5", name: "shell", state: "done", output: "hello" })
    expect(of(events, "delta")[0]!.delta).toEqual({ part: 0, op: "open", body: { kind: "tool", callId: "item_5", name: "shell", input: { command: "printf hello", cwd: "/work/app" }, state: "running" } })
  })

  test("configure: an effort proven by the thread read is the configured value moving and an acceptance; an interrupted turn is an aborted note and settles; a compaction turn is busy and lands as a note", () => {
    const { events, memo } = fold(slice(answers("tend-cmd-6#configure#effort=high"), method("thread/status/changed")), described())
    expect(kinds(events).slice(0, 2)).toEqual(["described", "accepted"])
    expect(of(events, "described")[0]!.program.settings?.find(setting => setting.id === "effort")).toMatchObject({ value: "high" })
    expect(of(events, "accepted").map(event => event.commandId)).toEqual(["tend-cmd-6", "tend-cmd-8", "tend-cmd-9", "tend-cmd-10"])
    expect(of(events, "item").map(said)).toEqual(["user:count forever", "note:Turn interrupted.", "note:Codex compacted its context."])
    expect(of(events, "item")[1]!.item.parts[0]).toMatchObject({ kind: "note", note: "aborted" })
    expect(of(events, "item")[2]!.item.parts[0]).toMatchObject({ kind: "note", note: "compaction" })
    expect(of(events, "status").map(event => `${event.status}${event.busy === undefined ? "" : `/${event.busy}`}`)).toEqual(["running", "idle", "running/compacting", "idle"])
    expect(memo.compacting).toBe(false)
    expect(memo.configured.effort).toBe("high")
    expect(memo.facts.effort).toBe("medium")
    expect(of(events, "chips").at(-1)!.chips[0]).toEqual({ id: "context", label: "context", value: "880 / 258k (0%)" })
  })

  test("the whole tape at once: no refusal, and the memo weighs a turn, not a transcript", () => {
    const { events, memo, replies } = fold(CODEX_TAPE)
    expect(of(events, "refused")).toEqual([])
    expect(replies).toEqual([{ id: "tend-cmd-1#thread", method: "thread/start", params: { developerInstructions: "# Tend\n\nReach Tend through `tend`.", model: "gpt-5.3-codex" } }])
    expect(Buffer.byteLength(JSON.stringify(memo))).toBeLessThan(4_000)
    expect(memo.parts).toEqual({})
    expect(memo.changes).toEqual({})
  })

  test("strangers yield nothing and leave the memo alone; a warning is a system note", () => {
    const memo = described()
    for (const frame of [
      { method: "thread/status/changed", params: { threadId: CODEX_THREAD_ID, status: { type: "idle" } } },
      { method: "turn/diff/updated", params: {} },
      { method: "rawResponseItem/completed", params: {} },
      { method: "hook/started", params: {} },
      { method: "account/rateLimits/updated", params: { rateLimits: { limitId: "codex", primary: null, secondary: null } } },
      { id: 42, result: {} },
      { id: "no-hash", result: {} },
      { id: "tend-cmd-99#unknownstep", result: {} },
      { id: "#prompt", result: {} },
      "not a frame", 42, null, [],
    ]) {
      expect(transport.decode(frame, memo)).toEqual({ events: [], memo })
    }
    expect(transport.decode({ method: "warning", params: { threadId: CODEX_THREAD_ID, message: "The model was rerouted." } }, memo).events).toEqual([
      { kind: "item", item: { role: "note", parts: [{ kind: "note", text: "The model was rerouted.", note: "system" }], detail: { threadId: CODEX_THREAD_ID, message: "The model was rerouted." } } },
    ])
    expect(transport.decode(undefined, undefined)).toEqual({ events: [], memo: CODEX_MEMO0 })
  })

  test("a refused step of the describe refuses the describe, in the program's words", () => {
    const initialized = fold([CODEX_TAPE[0]!]).memo
    const { events } = fold([{ id: "tend-cmd-1#thread", error: { code: -32600, message: "Thread not found: thr_x" } }], initialized)
    expect(kinds(events)).toEqual(["described", "refused"])
    expect(of(events, "described")[0]!.commandId).toBe("tend-cmd-1")
    expect(of(events, "described")[0]!.program.label).toBe("Codex")
    expect(of(events, "refused")).toEqual([{ kind: "refused", commandId: "tend-cmd-1", message: "Thread not found: thr_x" }])
    const modelsFirst = fold([CODEX_TAPE[4]!], initialized)
    expect(modelsFirst.events).toEqual([])
    expect(modelsFirst.memo.describeWaiting).toBe("tend-cmd-1")
    expect(kinds(fold([{ id: "tend-cmd-1#thread", error: { code: -32600, message: "no thread" } }], modelsFirst.memo).events)).toEqual(["described", "refused"])
    expect(fold([{ id: "tend-cmd-1#initialize", error: { code: -32601, message: "Method not found: initialize" } }]).events).toEqual([{ kind: "refused", commandId: "tend-cmd-1", message: "Method not found: initialize" }])
  })

  test("a build that lacks a step of the describe says nothing of itself before the refusal, whichever order its answers come in", () => {
    const initialized = fold([CODEX_TAPE[0]!]).memo
    const configured = fold([CODEX_TAPE[1]!], initialized).memo
    const modelsFirst = fold([CODEX_TAPE[4]!, { id: "tend-cmd-1#thread", error: { code: -32601, message: "Method not found: thread/start" } }], configured)
    expect(modelsFirst.events).toEqual([{ kind: "refused", commandId: "tend-cmd-1", message: "Method not found: thread/start" }])
    const threadFirst = fold([CODEX_TAPE[2]!, CODEX_TAPE[3]!, { id: "tend-cmd-1#describe", error: { code: -32601, message: "Method not found: model/list" } }], configured)
    expect(kinds(threadFirst.events)).toEqual(["resume", "refused"])
    expect(of(threadFirst.events, "refused")).toEqual([{ kind: "refused", commandId: "tend-cmd-1", message: "Method not found: model/list" }])
    for (const code of [-32602, -32700]) {
      expect(kinds(fold([{ id: "tend-cmd-1#thread", error: { code, message: "no" } }], configured).events)).toEqual(["refused"])
    }
    expect(kinds(fold([{ id: "tend-cmd-1#thread", error: { message: "no" } }], configured).events)).toEqual(["refused"])
  })

  test("a resume Codex declines for a reason of its own is a revive refused with the thread kept, whether the thread waited for the configuration or not", () => {
    const initialized = fold([CODEX_TAPE[0]!]).memo
    const resumeId = `tend-cmd-1#thread#resume=${encodeURIComponent("thr_missing")}`
    const revive = "Codex could not resume its thread (Thread not found: thr_missing); the conversation was not revived and its thread is kept for the next try."
    for (const memo of [initialized, fold([CODEX_TAPE[4]!], initialized).memo]) {
      const { events } = fold([{ id: resumeId, error: { code: -32600, message: "Thread not found: thr_missing" } }], memo)
      expect(kinds(events)).toEqual(["described", "refused"])
      expect(of(events, "refused")).toEqual([{ kind: "refused", commandId: "tend-cmd-1", message: revive }])
    }
    expect(fold([{ id: resumeId, error: { code: -32601, message: "Method not found: thread/resume" } }], initialized).events)
      .toEqual([{ kind: "refused", commandId: "tend-cmd-1", message: "Method not found: thread/resume" }])
  })

  test("the resume tape: thread/resume names the same thread and rollout, and the memo carries the id every later request needs", () => {
    const { events, memo } = fold(CODEX_RESUME_TAPE)
    expect(kinds(events)).toEqual(["resume", "described", "accepted"])
    expect(of(events, "resume")[0]!.resume).toEqual({ threadId: CODEX_THREAD_ID, rollout: CODEX_ROLLOUT_RELATIVE })
    expect(memo.threadId).toBe(CODEX_THREAD_ID)
  })

  test("a standing child's history is the thread read: every turn's items as rows, a call as its two rows, the compaction as a note", () => {
    const { events } = fold([CODEX_HISTORY_ANSWER], described())
    expect(kinds(events)).toEqual(["history", "accepted"])
    const history = of(events, "history")[0]!
    expect(history.commandId).toBe("tend-cmd-11")
    expect(history.next).toBeUndefined()
    expect(history.items.map(said)).toEqual([
      "user:What is the secret word?", "agent:**Recalling the word**", "agent:marmalade",
      "user:print hello", "agent:shell/done", "tool:shell/done", "agent:Printed hello.",
      "user:count forever", "note:Turn interrupted.",
      "note:Codex compacted its context.",
    ])
    expect(history.items.map(row => row.cursor)).toEqual(["item_1", "item_2", "item_3", "item_4", "item_5/call", "item_5", "item_6", "item_7", "turn_3/interrupted", "item_9"])
    expect(history.items[4]!.item.detail).toMatchObject({ turnId: "turn_2", type: "commandExecution" })
  })
})


describe("a usage limit is read from the rate-limit snapshot and the turn's error", () => {
  test("the recorded exhaustion: a spent window, then the turn it refused, with the program's own words; only the refusal names a refused turn", () => {
    const { events, memo } = fold(CODEX_USAGE_EXHAUSTED_TAPE)
    const window = { window: "7_day", resetsAt: "2026-09-15T10:18:20.000Z" }
    expect(of(events, "limit")).toEqual([
      { kind: "limit", limit: { ...window, utilization: 1, exhausted: true, detail: "Codex's 7_day limit is reached." } },
      { kind: "limit", limit: { ...window, exhausted: true, detail: "You've hit your usage limit. ... try again at Sep 15th, 2026 7:18 AM.", reason: "You've hit your usage limit" }, isTurnRefused: true },
    ])
    expect(kinds(events).slice(-5)).toEqual(["item", "limit", "status", "settled", "chips"])
    expect(memo.facts.limit?.exhausted).toBe(true)
  })

  test("a rolling update reports its fullest window, used but not spent", () => {
    expect(of(fold([CODEX_RATE_LIMITS_WARNING]).events, "limit")).toEqual([{ kind: "limit", limit: {
      window: "5_hour",
      resetsAt: "2026-09-15T05:26:40.000Z",
      utilization: 0.87,
      exhausted: false,
      detail: "Codex's 5_hour limit is 87% used.",
    } }])
  })

  test("a usage-limit failure with no snapshot before it names no window", () => {
    const failed = CODEX_USAGE_EXHAUSTED_TAPE[1]!
    expect(of(fold([failed]).events, "limit")).toEqual([
      { kind: "limit", limit: { window: "usage", exhausted: true, detail: "You've hit your usage limit. ... try again at Sep 15th, 2026 7:18 AM.", reason: "You've hit your usage limit" }, isTurnRefused: true },
    ])
  })

  test("any other turn failure is the error that ended the turn, and no limit", () => {
    const { events } = fold([{ method: "turn/completed", params: { threadId: CODEX_THREAD_ID, turn: { id: "turn_9", status: "failed", error: { message: "Too many requests.", codexErrorInfo: "rateLimitExceeded", additionalDetails: null } } } }])
    expect(of(events, "limit")).toEqual([])
    expect(of(events, "item").map(event => event.item.parts)).toEqual([[{ kind: "note", text: "Too many requests.", note: "error" }]])
  })
})

describe("a server request is a Tend ask, and the desk's answer is the program's reply", () => {
  const memo = described()
  const context = { commandId: "tend-cmd-5", memo }
  const decodeOne = (frame: unknown) => transport.decode(frame, memo)

  test("a gated file change is one edit per file it touches; a change whose files Tend never heard of stays the person's ask", () => {
    const started = transport.decode({ method: "item/started", params: { item: { type: "fileChange", id: "item_20", changes: [{ path: "/work/app/a.ts", kind: "update", diff: "-1\n+2\n" }, { path: "/work/app/b.ts", kind: "add", diff: "+b\n" }], status: "inProgress" }, threadId: CODEX_THREAD_ID, turnId: "turn_5", startedAtMs: 1 } }, memo)
    const known = transport.decode({ id: 9, method: "item/fileChange/requestApproval", params: { threadId: CODEX_THREAD_ID, turnId: "turn_5", itemId: "item_20", startedAtMs: 1 } }, started.memo)
    expect(of(known.events, "request")[0]!.gated).toEqual({ calls: [{ kind: "edit", tool: "apply_patch", subject: "/work/app/a.ts" }, { kind: "edit", tool: "apply_patch", subject: "/work/app/b.ts" }], allow: "accept", refuse: "decline" })
    const unknown = decodeOne({ id: 10, method: "item/fileChange/requestApproval", params: { threadId: CODEX_THREAD_ID, turnId: "turn_5", itemId: "item_99", startedAtMs: 1 } })
    expect(of(unknown.events, "request")[0]!.gated).toBeUndefined()
  })

  test("a file change: the changes the item started with are the message; accept, accept for the session, deny", () => {
    const started = transport.decode({ method: "item/started", params: { item: { type: "fileChange", id: "item_20", changes: [{ path: "/work/app/a.ts", kind: "update", diff: "-1\n+2\n" }, { path: "/work/app/b.ts", kind: "add", diff: "+b\n" }], status: "inProgress" }, threadId: CODEX_THREAD_ID, turnId: "turn_5", startedAtMs: 1 } }, memo)
    expect(started.events[0]).toEqual({ kind: "delta", delta: { part: 0, op: "open", body: { kind: "tool", callId: "item_20", name: "apply_patch", input: { paths: ["/work/app/a.ts", "/work/app/b.ts"] }, state: "running" } } })
    expect((started.memo as CodexMemo).changes).toEqual({ item_20: [{ kind: "update", path: "/work/app/a.ts" }, { kind: "add", path: "/work/app/b.ts" }] })
    const { events } = transport.decode({ id: 9, method: "item/fileChange/requestApproval", params: { threadId: CODEX_THREAD_ID, turnId: "turn_5", itemId: "item_20", startedAtMs: 1, reason: "Outside the writable roots.", grantRoot: null } }, started.memo)
    const ask = of(events, "request")[0]!.ask
    expect(ask).toMatchObject({ requestId: "9", kind: "permission", title: "Change files", message: "update /work/app/a.ts\nadd /work/app/b.ts\n\nOutside the writable roots." })
    expect(ask.options!.map(option => option.value)).toEqual(["accept", "acceptForSession", "decline"])
    for (const [value, decision] of [["accept", "accept"], ["acceptForSession", "acceptForSession"], ["decline", "decline"]] as const) {
      const [reply, proof] = transport.encode({ kind: "respond", requestId: "9", answer: { kind: "choice", value }, detail: ask.detail }, context)
      expect(reply).toEqual({ id: 9, result: { decision } })
      expect(proof).toEqual({ id: "tend-cmd-5#respond", method: "thread/read", params: { threadId: CODEX_THREAD_ID, includeTurns: false } })
    }
    expect(transport.encode({ kind: "respond", requestId: "9", answer: { kind: "cancelled" }, detail: ask.detail }, context)[0]).toEqual({ id: 9, result: { decision: "decline" } })
    expect(transport.encode({ kind: "respond", requestId: "9", answer: { kind: "text", text: "no" }, detail: ask.detail }, context)[0]).toEqual({ id: 9, result: { decision: "decline" } })
    expect(() => transport.encode({ kind: "respond", requestId: "9", answer: { kind: "choice", value: "cancel" }, detail: ask.detail }, context)).toThrow(/takes "accept", "acceptForSession", "decline", not "cancel"/)
    expect(() => transport.encode({ kind: "respond", requestId: "9", answer: { kind: "choice", value: "accept" } }, context)).toThrow(/was not remembered/)
  })

  test("a file change whose diff is larger than the memo's bound leaves the memo light: the memo keeps each change's kind and path, never its diff", () => {
    const diff = `+${"x".repeat(1024)}\n`.repeat(400)
    const { memo: weighedMemo, events } = transport.decode({ method: "item/started", params: { item: { type: "fileChange", id: "item_30", changes: [{ path: "/work/app/generated.ts", kind: "update", diff }], status: "inProgress" }, threadId: CODEX_THREAD_ID, turnId: "turn_5", startedAtMs: 1 } }, memo)
    const weighed = weighedMemo as CodexMemo
    expect(diff.length).toBeGreaterThan(256 * 1024)
    expect(Buffer.byteLength(JSON.stringify(weighed))).toBeLessThan(4_000)
    expect(weighed.changes).toEqual({ item_30: [{ kind: "update", path: "/work/app/generated.ts" }] })
    expect(of(events, "delta")[0]!.delta).toMatchObject({ op: "open", body: { name: "apply_patch", input: { paths: ["/work/app/generated.ts"] } } })
    const ask = of(transport.decode({ id: 11, method: "item/fileChange/requestApproval", params: { threadId: CODEX_THREAD_ID, turnId: "turn_5", itemId: "item_30", startedAtMs: 1, reason: null, grantRoot: null } }, weighed).events, "request")[0]!.ask
    expect(ask.message).toBe("update /work/app/generated.ts")
    expect(Buffer.byteLength(JSON.stringify(ask))).toBeLessThan(4_000)
  })

  test("a command's decisions are the program's list less cancel; a stdin write is named as one", () => {
    const { events } = decodeOne({ id: 10, method: "item/commandExecution/requestApproval", params: { kind: "writeStdin", threadId: CODEX_THREAD_ID, turnId: "turn_5", itemId: "item_21", startedAtMs: 1, command: "y", cwd: "/work/app", availableDecisions: ["accept", "decline", "cancel"] } })
    const ask = of(events, "request")[0]!.ask
    expect(ask).toMatchObject({ kind: "permission", title: "Write to a running command", message: "y" })
    expect(ask.options!.map(option => option.value)).toEqual(["accept", "decline"])
    expect(() => transport.encode({ kind: "respond", requestId: "10", answer: { kind: "choice", value: "acceptForSession" }, detail: ask.detail }, context)).toThrow(/takes "accept", "decline"/)
  })

  test("a tool's one question with options is a select that takes the person's words; the answer is keyed by the question's id", () => {
    const { events } = decodeOne({ id: 11, method: "item/tool/requestUserInput", params: { threadId: CODEX_THREAD_ID, turnId: "turn_5", itemId: "item_22", questions: [{ id: "fruit", header: "Fruit", question: "Which fruit do you prefer?", isOther: true, isSecret: false, options: [{ label: "Apples", description: "Crisp" }, { label: "Bananas", description: "Soft" }] }], isBlocking: true, autoResolutionMs: null } })
    const ask = of(events, "request")[0]!.ask
    expect(ask).toMatchObject({ requestId: "11", kind: "select", title: "Fruit", message: "Which fruit do you prefer?", allowFreeform: true })
    expect(ask.options).toEqual([{ value: "Apples", label: "Apples", description: "Crisp" }, { value: "Bananas", label: "Bananas", description: "Soft" }])
    expect(transport.encode({ kind: "respond", requestId: "11", answer: { kind: "choice", value: "Bananas" }, detail: ask.detail }, context)[0]).toEqual({ id: 11, result: { answers: { fruit: { answers: ["Bananas"] } } } })
    expect(transport.encode({ kind: "respond", requestId: "11", answer: { kind: "text", text: "my own words" }, detail: ask.detail }, context)[0]).toEqual({ id: 11, result: { answers: { fruit: { answers: ["my own words"] } } } })
    expect(transport.encode({ kind: "respond", requestId: "11", answer: { kind: "cancelled" }, detail: ask.detail }, context)[0]).toEqual({ id: 11, result: { answers: { fruit: { answers: [] } } } })
  })

  const userInput = (id: number, questions: readonly Record<string, unknown>[]) =>
    decodeOne({ id, method: "item/tool/requestUserInput", params: { threadId: CODEX_THREAD_ID, turnId: "turn_5", itemId: `item_${String(id)}`, questions, isBlocking: true, autoResolutionMs: null } })

  test("one question without options is a text ask, a secret one a secret ask; several are one questions ask answered on each provider id", () => {
    const one = of(userInput(12, [{ id: "words", header: "Words", question: "What should the note say?", isOther: false, isSecret: false, options: null }]).events, "request")[0]!.ask
    expect(one).toMatchObject({ kind: "text", title: "Words", message: "What should the note say?" })
    const secret = of(userInput(13, [{ id: "token", header: "Token", question: "Paste the token.", isOther: false, isSecret: true, options: null }]).events, "request")[0]!.ask
    expect(secret).toMatchObject({ kind: "secret", title: "Token", message: "Paste the token." })
    const several = of(userInput(14, [
      { id: "words", header: "Words", question: "What should the note say?", isOther: false, isSecret: false, options: null },
      { id: "title", header: "Title", question: "And its title?", isOther: false, isSecret: false, options: null },
    ]).events, "request")[0]!.ask
    expect(several).toMatchObject({ kind: "questions", questions: [
      { id: "words", kind: "text", title: "Words", message: "What should the note say?" },
      { id: "title", kind: "text", title: "Title", message: "And its title?" },
    ] })
    expect(several.options).toBeUndefined()
  })

  test("a group keeps each question's own answer: choice for a select, words for a text, each under the provider's exact id", () => {
    const ask = of(userInput(15, [
      { id: "fruit", header: "Fruit", question: "Which fruit?", isOther: false, isSecret: false, options: [{ label: "Apples", description: "Crisp" }, { label: "Bananas", description: "Soft" }] },
      { id: "note", header: "Note", question: "What should the note say?", isOther: false, isSecret: false, options: null },
    ]).events, "request")[0]!.ask
    expect(ask).toMatchObject({ kind: "questions", questions: [
      { id: "fruit", kind: "select", title: "Fruit", message: "Which fruit?", options: [{ value: "Apples", label: "Apples", description: "Crisp" }, { value: "Bananas", label: "Bananas", description: "Soft" }] },
      { id: "note", kind: "text", title: "Note", message: "What should the note say?" },
    ] })
    const [reply, proof] = transport.encode({ kind: "respond", requestId: "15", answer: { kind: "answers", answers: [
      { questionId: "note", answer: { kind: "text", text: "a reply" } },
      { questionId: "fruit", answer: { kind: "choice", value: "Bananas" } },
    ] }, detail: ask.detail }, context)
    expect(reply).toEqual({ id: 15, result: { answers: { note: { answers: ["a reply"] }, fruit: { answers: ["Bananas"] } } } })
    expect(proof).toEqual({ id: "tend-cmd-5#respond", method: "thread/read", params: { threadId: CODEX_THREAD_ID, includeTurns: false } })
    expect(transport.encode({ kind: "respond", requestId: "15", answer: { kind: "cancelled" }, detail: ask.detail }, context)[0]).toEqual({ id: 15, result: { answers: { fruit: { answers: [] }, note: { answers: [] } } } })
    const encode = (answer: unknown) => () => transport.encode({ kind: "respond", requestId: "15", answer: answer as never, detail: ask.detail }, context)
    expect(encode({ kind: "answers", answers: [{ questionId: "fruit", answer: { kind: "choice", value: "Bananas" } }] })).toThrow(/answer for every one/)
    expect(encode({ kind: "answers", answers: [{ questionId: "fruit", answer: { kind: "choice", value: "Bananas" } }, { questionId: "note", answer: { kind: "text", text: "a reply" } }, { questionId: "extra", answer: { kind: "text", text: "x" } }] })).toThrow(/no question "extra"/)
    expect(encode({ kind: "answers", answers: [{ questionId: "fruit", answer: { kind: "choice", value: "Bananas" } }, { questionId: "fruit", answer: { kind: "choice", value: "Apples" } }] })).toThrow(/answered twice for "fruit"/)
    expect(encode({ kind: "answers", answers: [{ questionId: "fruit", answer: { kind: "choice", value: "Cherries" } }, { questionId: "note", answer: { kind: "text", text: "a reply" } }] })).toThrow(/takes one of its options/)
    expect(encode({ kind: "answers", answers: [{ questionId: "fruit", answer: { kind: "text", text: "my own words" } }, { questionId: "note", answer: { kind: "text", text: "a reply" } }] })).toThrow(/takes one of its options/)
    expect(encode({ kind: "answers", answers: [{ questionId: "fruit", answer: { kind: "choices", values: ["Bananas"] } }, { questionId: "note", answer: { kind: "text", text: "a reply" } }] })).toThrow(/takes one answer/)
    expect(encode({ kind: "text", text: "one answer for all" })).toThrow(/answer for each of its questions/)
  })

  test("a group keeps every provider id exactly, __proto__ included, as its own enumerable JSON key", () => {
    const ask = of(userInput(19, [
      { id: "__proto__", header: "Proto", question: "First?", isOther: false, isSecret: false, options: null },
      { id: "note", header: "Note", question: "Second?", isOther: false, isSecret: false, options: null },
    ]).events, "request")[0]!.ask
    expect(ask).toMatchObject({ kind: "questions", questions: [{ id: "__proto__", kind: "text" }, { id: "note", kind: "text" }] })
    const [reply] = transport.encode({ kind: "respond", requestId: "19", answer: { kind: "answers", answers: [
      { questionId: "__proto__", answer: { kind: "text", text: "first words" } },
      { questionId: "note", answer: { kind: "text", text: "second words" } },
    ] }, detail: ask.detail }, context)
    const result = (reply as { result: { answers: Record<string, { answers: string[] }> } }).result.answers
    expect(Object.keys(result).sort()).toEqual(["__proto__", "note"])
    expect(Object.getPrototypeOf(result)).toBe(Object.prototype)
    expect(JSON.stringify(reply)).toContain('"__proto__":{"answers":["first words"]}')
    expect(result["note"]).toEqual({ answers: ["second words"] })
  })

  test("a select that allows the person's own words takes them; a text question refuses a choice; a group that cannot be read is the person's to decline", () => {
    const freeform = of(userInput(16, [{ id: "fruit", header: "Fruit", question: "Which fruit?", isOther: true, isSecret: false, options: [{ label: "Apples" }] }]).events, "request")[0]!.ask
    expect(freeform).toMatchObject({ kind: "select", allowFreeform: true })
    expect(transport.encode({ kind: "respond", requestId: "16", answer: { kind: "text", text: "my own words" }, detail: freeform.detail }, context)[0]).toEqual({ id: 16, result: { answers: { fruit: { answers: ["my own words"] } } } })
    const text = of(userInput(17, [{ id: "note", header: "Note", question: "Words?", isOther: false, isSecret: false, options: null }]).events, "request")[0]!.ask
    expect(() => transport.encode({ kind: "respond", requestId: "17", answer: { kind: "choice", value: "x" }, detail: text.detail }, context)).toThrow(/takes words/)
    for (const questions of [
      [],
      [{ id: "a", question: "?" }, { id: "a", question: "again?" }],
      [{ id: "", question: "?" }],
      [{ id: "a" }],
      [{ id: "a", question: "?", options: [{ description: "no label" }] }],
    ]) {
      const declineOnly = userInput(18, questions)
      expect(declineOnly.reply).toBeUndefined()
      expect(of(declineOnly.events, "request").map(event => event.ask.options)).toEqual([[{ value: "decline", label: "Decline" }]])
      expect(of(declineOnly.events, "request")[0]!.ask.message).toContain("requestUserInput")
    }
  })

  const permissionsParams = (turnId: string) => ({
    threadId: CODEX_THREAD_ID, turnId, itemId: "item_26", environmentId: null, startedAtMs: 1, cwd: "/work/app", reason: "Read the system config.",
    permissions: { network: { enabled: true }, fileSystem: { read: ["/etc/app.conf"], write: null, entries: [{ path: { type: "glob_pattern", pattern: "/work/app/**" }, access: "write" }, { path: { type: "special", value: { kind: "tmpdir" } }, access: "read" }] } },
  })

  test("a request for more permissions is a Tend permission ask; allow grants exactly what was asked, for the turn or the session; deny grants nothing (C7)", () => {
    const { events, reply, memo: after } = decodeOne({ id: 15, method: "item/permissions/requestApproval", params: permissionsParams("turn_5") })
    expect(reply).toBeUndefined()
    expect(of(events, "item")).toEqual([])
    expect((after as CodexMemo).refusals).toEqual([])
    const ask = of(events, "request")[0]!.ask
    expect(ask).toMatchObject({
      requestId: "15",
      kind: "permission",
      title: "Grant more permissions",
      message: "Network access\nread /etc/app.conf\nwrite /work/app/**\nread (tmpdir)\n\nRead the system config.\n\nIn /work/app",
    })
    expect(ask.options).toEqual([
      { value: "turn", label: "Allow for this turn" },
      { value: "session", label: "Allow for this session", description: "Codex keeps these permissions for the rest of the session." },
      { value: "deny", label: "Deny" },
    ])
    const requested = permissionsParams("turn_5").permissions
    const answer = (given: unknown) => transport.encode({ kind: "respond", requestId: "15", answer: given as never, detail: ask.detail }, context)
    const [turn, proof] = answer({ kind: "choice", value: "turn" })
    expect(turn).toEqual({ id: 15, result: { permissions: { network: requested.network, fileSystem: requested.fileSystem }, scope: "turn" } })
    expect(proof).toEqual({ id: "tend-cmd-5#respond", method: "thread/read", params: { threadId: CODEX_THREAD_ID, includeTurns: false } })
    expect(answer({ kind: "choice", value: "session" })[0]).toEqual({ id: 15, result: { permissions: { network: requested.network, fileSystem: requested.fileSystem }, scope: "session" } })
    for (const denial of [{ kind: "choice", value: "deny" }, { kind: "cancelled" }, { kind: "text", text: "not today" }]) {
      expect(answer(denial)[0]).toEqual({ id: 15, result: { permissions: {}, scope: "turn" } })
    }
    expect(() => answer({ kind: "choice", value: "always" })).toThrow(/takes "turn", "session" or "deny", not "always"/)
    const networkOnly = of(decodeOne({ id: 16, method: "item/permissions/requestApproval", params: { ...permissionsParams("turn_5"), reason: null, permissions: { network: { enabled: true }, fileSystem: null } } }).events, "request")[0]!.ask
    expect(networkOnly.message).toBe("Network access\n\nIn /work/app")
    expect(transport.encode({ kind: "respond", requestId: "16", answer: { kind: "choice", value: "session" }, detail: networkOnly.detail }, context)[0])
      .toEqual({ id: 16, result: { permissions: { network: { enabled: true } }, scope: "session" } })
  })

  test("an interrupted turn's standing permissions request is withdrawn by the program's own resolution, like any other ask", () => {
    const asked = transport.decode({ id: 17, method: "item/permissions/requestApproval", params: permissionsParams("turn_5") }, memo)
    expect(of(asked.events, "request").map(event => event.ask.requestId)).toEqual(["17"])
    const withdrawn = fold([
      { method: "serverRequest/resolved", params: { threadId: CODEX_THREAD_ID, requestId: 17 } },
      { method: "turn/completed", params: { threadId: CODEX_THREAD_ID, turn: { id: "turn_5", items: [], status: "interrupted", error: null } } },
    ], asked.memo)
    expect(of(withdrawn.events, "answered")).toEqual([{ kind: "answered", requestId: "17" }])
    expect(withdrawn.replies).toEqual([])
  })

  const elicit = (id: number, params: Record<string, unknown>) =>
    decodeOne({ id, method: "mcpServer/elicitation/request", params: { threadId: CODEX_THREAD_ID, turnId: "turn_5", serverName: "tracker", _meta: null, ...params } })

  test("an MCP form elicitation is a Tend ask answered with the MCP result on the server's id; a cancel is the program's cancel (C7)", () => {
    const form = elicit(20, { mode: "form", message: "File the bug where?", requestedSchema: {
      type: "object",
      properties: {
        project: { type: "string", title: "Project", oneOf: [{ const: "web", title: "Web app" }, { const: "api", title: "API" }] },
        title: { type: "string", title: "Title", description: "One line." },
        priority: { type: "integer", title: "Priority" },
      },
      required: ["project", "title"],
    } })
    expect(form.reply).toBeUndefined()
    const ask = of(form.events, "request")[0]!.ask
    expect(ask).toMatchObject({ requestId: "20", kind: "questions", title: "tracker asks", message: "File the bug where?", questions: [
      { id: "project", kind: "select", title: "Project", options: [{ value: "web", label: "Web app" }, { value: "api", label: "API" }] },
      { id: "title", kind: "text", title: "Title", message: "One line." },
      { id: "priority", kind: "text", title: "Priority", placeholder: "A whole number" },
    ] })
    const answer = (given: unknown) => transport.encode({ kind: "respond", requestId: "20", answer: given as never, detail: ask.detail }, context)
    const [accepted, proof] = answer({ kind: "answers", answers: [
      { questionId: "project", answer: { kind: "choice", value: "api" } },
      { questionId: "title", answer: { kind: "text", text: "Crash on save" } },
      { questionId: "priority", answer: { kind: "text", text: "" } },
    ] })
    expect(accepted).toEqual({ id: 20, result: { action: "accept", content: { project: "api", title: "Crash on save" }, _meta: null } })
    expect(proof).toEqual({ id: "tend-cmd-5#respond", method: "thread/read", params: { threadId: CODEX_THREAD_ID, includeTurns: false } })
    expect(answer({ kind: "cancelled" })[0]).toEqual({ id: 20, result: { action: "cancel", content: null, _meta: null } })
    expect(() => answer({ kind: "answers", answers: [
      { questionId: "project", answer: { kind: "choice", value: "api" } },
      { questionId: "title", answer: { kind: "text", text: "Crash" } },
      { questionId: "priority", answer: { kind: "text", text: "high" } },
    ] })).toThrow(/The field "priority" takes a whole number, not "high"/)
  })

  test("a URL elicitation is a permission carrying its address to open on a press; decline and done are the program's own actions", () => {
    const { events } = elicit(21, { mode: "url", message: "Sign in to the tracker.", url: "https://tracker.example/auth?c=1", elicitationId: "el_1" })
    const ask = of(events, "request")[0]!.ask
    expect(ask).toMatchObject({ requestId: "21", kind: "permission", title: "tracker asks", message: "Sign in to the tracker.\n\nhttps://tracker.example/auth?c=1", open: "https://tracker.example/auth?c=1" })
    expect(ask.options!.map(option => option.value)).toEqual(["accept", "decline"])
    const answer = (value: string) => transport.encode({ kind: "respond", requestId: "21", answer: { kind: "choice", value }, detail: ask.detail }, context)[0]
    expect(answer("accept")).toEqual({ id: 21, result: { action: "accept", content: null, _meta: null } })
    expect(answer("decline")).toEqual({ id: 21, result: { action: "decline", content: null, _meta: null } })
  })

  test("a form Tend cannot render whole is still the person's: a card with the server's words whose one answer is to decline", () => {
    const { events, reply } = elicit(22, { mode: "openai/form", message: "Pick a date.", requestedSchema: { type: "object", properties: { when: { type: "object", properties: {} } } } })
    expect(reply).toBeUndefined()
    const ask = of(events, "request")[0]!.ask
    expect(ask).toMatchObject({ kind: "permission", title: "tracker asks" })
    expect(ask.message).toStartWith("Pick a date.")
    expect(ask.options).toEqual([{ value: "decline", label: "Decline" }])
    expect(transport.encode({ kind: "respond", requestId: "22", answer: { kind: "choice", value: "decline" }, detail: ask.detail }, context)[0])
      .toEqual({ id: 22, result: { action: "decline", content: null, _meta: null } })
  })

  test("a requestUserInput group Tend cannot show is the person's to decline: no reply until they do, then the decline on its id (C7)", () => {
    const { events, reply } = decodeOne({ id: 31, method: "item/tool/requestUserInput", params: { threadId: CODEX_THREAD_ID, turnId: "turn_5", itemId: "i1", questions: [] } })
    expect(reply).toBeUndefined()
    const ask = of(events, "request")[0]!.ask
    expect(ask).toMatchObject({ requestId: "31", kind: "permission", options: [{ value: "decline", label: "Decline" }] })
    expect(ask.message).toContain("carried no questions")
    expect(transport.encode({ kind: "respond", requestId: ask.requestId, answer: { kind: "choice", value: "decline" }, detail: ask.detail }, context)[0])
      .toEqual({ id: 31, error: { code: -32601, message: "The person declined questions Tend could not show them (requestUserInput carried no questions Tend can ask.)." } })
    expect(() => transport.encode({ kind: "respond", requestId: ask.requestId, answer: { kind: "text", text: "x" }, detail: ask.detail }, context)).toThrow(/decline them/)
  })

  test("a request Tend does not serve is refused at once with a JSON-RPC error on its id and printed; one without an id is only printed", () => {
    const { events, reply } = decodeOne({ id: 15, method: "item/tool/call", params: { threadId: CODEX_THREAD_ID, turnId: "turn_5", callId: "c1", tool: "x", arguments: {} } })
    expect(events).toEqual([{ kind: "item", item: { role: "note", parts: [{ kind: "note", text: "Codex raised a item/tool/call request Tend does not answer; it was refused.", note: "system" }], detail: expect.any(Object) } }])
    expect(reply).toEqual([{ id: 15, error: { code: -32601, message: "Tend does not serve item/tool/call requests." } }])
    for (const name of ["account/chatgptAuthTokens/refresh", "later/request"]) {
      const refused = decodeOne({ id: 16, method: name, params: {} })
      expect(refused.reply).toEqual([{ id: 16, error: { code: -32601, message: `Tend does not serve ${name} requests.` } }])
      expect(of(refused.events, "request")).toEqual([])
    }
    const unanswerable = decodeOne({ id: null, method: "item/tool/call", params: {} })
    expect(unanswerable.reply).toBeUndefined()
    expect(unanswerable.events[0]).toMatchObject({ kind: "item", item: { role: "note" } })
    const refusedMemo = transport.decode({ id: 15, method: "item/tool/call", params: { threadId: CODEX_THREAD_ID, turnId: "turn_2", callId: "c1", tool: "x", arguments: {} } }, memo).memo as CodexMemo
    expect(refusedMemo.refusals).toEqual([{ turnId: "turn_2", text: "Codex raised a item/tool/call request Tend does not answer; it was refused." }])
    const reread = of(fold([CODEX_HISTORY_ANSWER], refusedMemo).events, "history")[0]!
    expect(reread.items.map(said)[7]).toBe("note:Codex raised a item/tool/call request Tend does not answer; it was refused.")
    expect(reread.items[7]!.cursor).toBe("turn_2/refused/0")
  })
})


describe("encode turns every verb into the app server's requests", () => {
  const memo = described()
  const context = { commandId: "tend-cmd-2", memo }

  test("the describe probe is the handshake on a fresh memo, and the model list alone afterwards; a resume names the thread", () => {
    const fresh = transport.encode({ kind: "probe", probe: { kind: "describe" } }, { commandId: "tend-cmd-1", memo: CODEX_MEMO0 })
    expect(fresh).toEqual([
      { id: "tend-cmd-1#initialize", method: "initialize", params: { clientInfo: { name: "tend", title: "Tend", version: "0" }, capabilities: {} } },
      { method: "initialized" },
      { id: "tend-cmd-1#config", method: "config/read", params: { cwd: "." } },
      { id: "tend-cmd-1#describe", method: "model/list", params: {} },
    ])
    expect(threadRequestOf(transport)).toEqual({ id: "tend-cmd-1#thread", method: "thread/start", params: { developerInstructions: "# Tend\n\nReach Tend through `tend`.", model: "gpt-5.3-codex" } })
    const resumed = transport.encode({ kind: "describe" }, { commandId: "tend-cmd-1", memo: CODEX_MEMO0, resume: { threadId: CODEX_THREAD_ID, rollout: CODEX_ROLLOUT_RELATIVE } })
    expect(resumed[2]).toEqual({ id: `tend-cmd-1#config#resume=${encodeURIComponent(CODEX_THREAD_ID)}`, method: "config/read", params: { cwd: "." } })
    expect(threadRequestOf(transport, { resume: { threadId: CODEX_THREAD_ID, rollout: CODEX_ROLLOUT_RELATIVE } })).toEqual({ id: `tend-cmd-1#thread#resume=${encodeURIComponent(CODEX_THREAD_ID)}`, method: "thread/resume", params: { threadId: CODEX_THREAD_ID, developerInstructions: "# Tend\n\nReach Tend through `tend`.", model: "gpt-5.3-codex" } })
    expect(transport.encode({ kind: "describe" }, { commandId: "tend-cmd-3", memo })).toEqual([{ id: "tend-cmd-3#describe", method: "model/list", params: {} }])
    expect(threadRequestOf(transport, { resume: { threadId: CODEX_THREAD_ID } })).toMatchObject({ method: "thread/resume" })
    expect(() => transport.encode({ kind: "probe", probe: { kind: "history" } }, { commandId: "tend-cmd-1", memo: CODEX_MEMO0 })).toThrow(/probe describe first/)
  })

  test("a conversation with skills cannot start its thread or accept the probe until Codex registers them", () => {
    const skills = { root: "/state/sess-1/tend-skills", names: ["day-assistant"] }
    const fresh = transport.encode({ kind: "probe", probe: { kind: "describe" } }, { commandId: "tend-cmd-1", memo: CODEX_MEMO0, skills }) as { id?: string; method: string; params?: unknown }[]
    expect(fresh).toEqual([
      { id: "tend-cmd-1#initialize", method: "initialize", params: { clientInfo: { name: "tend", title: "Tend", version: "0" }, capabilities: {} } },
      { method: "initialized" },
      { id: "tend-cmd-1#skills", method: "skills/extraRoots/set", params: { extraRoots: ["/state/sess-1/tend-skills/skills"] } },
    ])
    const initialized = transport.decode({ id: "tend-cmd-1#initialize", result: {} }, CODEX_MEMO0)
    const registered = transport.decode({ id: "tend-cmd-1#skills", result: {} }, initialized.memo)
    expect(registered.events).toEqual([])
    expect(registered.reply).toEqual([
      { id: "tend-cmd-1#config", method: "config/read", params: { cwd: "." } },
      { id: "tend-cmd-1#describe", method: "model/list", params: {} },
    ])
    expect(codexTransport().decode({ id: "tend-cmd-1#skills", result: {} }, initialized.memo).reply).toEqual([
      { id: "tend-cmd-1#thread", method: "thread/start", params: {} },
      { id: "tend-cmd-1#describe", method: "model/list", params: {} },
    ])
    const configured = transport.decode({ id: "tend-cmd-1#config", result: { config: { developer_instructions: "Always answer in French." } } }, registered.memo)
    expect(configured.reply).toEqual([
      { id: "tend-cmd-1#thread", method: "thread/start", params: { developerInstructions: "Always answer in French.\n\n# Tend\n\nReach Tend through `tend`.", model: "gpt-5.3-codex" } },
    ])
    const models = transport.decode({ id: "tend-cmd-1#describe", result: { data: [] } }, configured.memo)
    expect(of(models.events, "accepted")).toEqual([])
    const threaded = transport.decode({ id: "tend-cmd-1#thread", result: { thread: { id: CODEX_THREAD_ID } } }, models.memo)
    expect(of(threaded.events, "accepted")).toEqual([{ kind: "accepted", commandId: "tend-cmd-1" }])
    expect(of(threaded.events, "described")[0]).toMatchObject({ commandId: "tend-cmd-1", program: { label: "Codex" } })
    expect(transport.encode({ kind: "describe" }, { commandId: "tend-cmd-3", memo: threaded.memo, skills })).toEqual([{ id: "tend-cmd-3#describe", method: "model/list", params: {} }])
  })

  test("a skills refusal rejects the whole describe without starting a thread", () => {
    const initialized = transport.decode({ id: "tend-cmd-1#initialize", result: {} }, CODEX_MEMO0)
    const absent = transport.decode({ id: "tend-cmd-1#skills", error: { code: -32601, message: "Method not found: skills/extraRoots/set" } }, initialized.memo)
    expect(absent.reply ?? []).toEqual([])
    expect(absent.events).toEqual([{ kind: "refused", commandId: "tend-cmd-1", message: "Method not found: skills/extraRoots/set" }])
    const declined = transport.decode({ id: "tend-cmd-1#skills", error: { code: -32600, message: "Cannot register skills" } }, initialized.memo)
    expect(declined.reply ?? []).toEqual([])
    expect(of(declined.events, "accepted")).toEqual([])
    expect(of(declined.events, "refused")).toEqual([{ kind: "refused", commandId: "tend-cmd-1", message: "Cannot register skills" }])
  })

  test("a delayed skills acknowledgement resumes the thread named on the record", () => {
    const skills = { root: "/state/sess-1/tend-skills", names: ["day-assistant"] }
    const fresh = transport.encode({ kind: "probe", probe: { kind: "describe" } }, { commandId: "tend-cmd-1", memo: CODEX_MEMO0, resume: { threadId: CODEX_THREAD_ID }, skills }) as { id?: string; method: string }[]
    const skillsId = `tend-cmd-1#skills#resume=${encodeURIComponent(CODEX_THREAD_ID)}`
    expect(fresh.map(frame => frame.method)).toEqual(["initialize", "initialized", "skills/extraRoots/set"])
    expect(fresh[2]!.id).toBe(skillsId)
    const registered = transport.decode({ id: skillsId, result: {} }, CODEX_MEMO0)
    const configId = `tend-cmd-1#config#resume=${encodeURIComponent(CODEX_THREAD_ID)}`
    expect(registered.reply).toEqual([
      { id: configId, method: "config/read", params: { cwd: "." } },
      { id: "tend-cmd-1#describe", method: "model/list", params: {} },
    ])
    const configured = transport.decode({ id: configId, result: { config: { developer_instructions: "Keep it short." } } }, registered.memo)
    expect(configured.reply).toEqual([
      { id: `tend-cmd-1#thread#resume=${encodeURIComponent(CODEX_THREAD_ID)}`, method: "thread/resume", params: { threadId: CODEX_THREAD_ID, developerInstructions: "Keep it short.\n\n# Tend\n\nReach Tend through `tend`.", model: "gpt-5.3-codex" } },
    ])
  })

  test("explicit launch options ride the thread start and every turn exactly; provider-reported facts never do", () => {
    const launched = codexTransport({ guidance: "g", approvalPolicy: "never", sandbox: "danger-full-access", effort: "high" })
    expect(threadRequestOf(launched)).toEqual({ id: "tend-cmd-1#thread", method: "thread/start", params: { developerInstructions: "g", approvalPolicy: "never", sandbox: "danger-full-access" } })
    const threaded: CodexMemo = { ...CODEX_MEMO0, initialized: true, threadId: "thr_1" }
    expect(launched.encode({ kind: "prompt", delivery: "start", message: "hi" }, { commandId: "tend-cmd-2", memo: threaded })).toEqual([
      { id: "tend-cmd-2#prompt", method: "turn/start", params: { threadId: "thr_1", input: [{ type: "text", text: "hi", textElements: [] }], effort: "high", approvalPolicy: "never" } },
    ])
    const reported: CodexMemo = { ...threaded, facts: { approvalPolicy: "never" } }
    expect((codexTransport({ guidance: "g" }).encode({ kind: "prompt", delivery: "start", message: "hi" }, { commandId: "tend-cmd-2", memo: reported })[0] as { params: Record<string, unknown> }).params).not.toHaveProperty("approvalPolicy")
  })

  test("Tend's guidance follows the person's own developer instructions, never replaces them; a configuration it cannot read starts no thread", () => {
    const mine = "Always answer in French."
    expect(threadRequestOf(transport, { configured: mine }).params.developerInstructions).toBe(`${mine}\n\n# Tend\n\nReach Tend through \`tend\`.`)
    expect(threadRequestOf(transport, { configured: mine, resume: { threadId: CODEX_THREAD_ID } }).params).toMatchObject({ threadId: CODEX_THREAD_ID, developerInstructions: `${mine}\n\n# Tend\n\nReach Tend through \`tend\`.` })
    expect(threadRequestOf(transport, { configured: "  \n" }).params.developerInstructions).toBe("# Tend\n\nReach Tend through `tend`.")
    expect(codexDeveloperInstructionsOf(undefined, "g")).toBe("g")
    const refused = transport.decode({ id: "tend-cmd-1#config", error: { code: -32603, message: "failed to read configuration layers" } }, { ...CODEX_MEMO0, describeWaiting: "tend-cmd-1" })
    expect(refused.reply ?? []).toEqual([])
    expect(refused.events).toEqual([{ kind: "refused", commandId: "tend-cmd-1", message: "Codex could not read its configuration, so Tend did not start a thread that would replace your developer instructions: failed to read configuration layers" }])
    const afterHandshake = transport.decode({ id: "tend-cmd-1#config", error: { code: -32603, message: "failed to read configuration layers" } }, fold([CODEX_TAPE[0]!]).memo)
    expect(kinds(afterHandshake.events)).toEqual(["described", "refused"])
    expect(kinds(transport.decode({ id: "tend-cmd-1#config", error: { code: -32601, message: "Method not found: config/read" } }, fold([CODEX_TAPE[0]!]).memo).events)).toEqual(["refused"])
    const plain = codexTransport().encode({ kind: "describe" }, { commandId: "tend-cmd-1", memo: CODEX_MEMO0 }) as { method: string; params?: Record<string, unknown> }[]
    expect(plain.map(frame => frame.method)).toEqual(["initialize", "initialized", "thread/start", "model/list"])
    expect(plain[2]!.params).not.toHaveProperty("developerInstructions")
  })

  test("a launch that names no approval policy or sandbox states none, so the program's own configuration decides", () => {
    const bare = codexTransport()
    const [, , start] = bare.encode({ kind: "describe" }, { commandId: "tend-cmd-1", memo: CODEX_MEMO0 }) as { params: Record<string, unknown> }[]
    expect(start.params).not.toHaveProperty("approvalPolicy")
    expect(start.params).not.toHaveProperty("sandbox")
    const threaded: CodexMemo = { ...CODEX_MEMO0, initialized: true, threadId: "thr_1" }
    const [turn] = bare.encode({ kind: "prompt", delivery: "start", message: "hi" }, { commandId: "tend-cmd-2", memo: threaded }) as { params: Record<string, unknown> }[]
    expect(turn.params).not.toHaveProperty("approvalPolicy")
    const reported: CodexMemo = { ...threaded, facts: { approvalPolicy: "never", sandbox: "read-only" } }
    expect((bare.encode({ kind: "prompt", delivery: "start", message: "hi" }, { commandId: "tend-cmd-2", memo: reported })[0] as { params: Record<string, unknown> }).params).not.toHaveProperty("approvalPolicy")
  })

  test("an accepted configure is one proven read on the same thread; model, effort and serviceTier ride the next turn/start and the running turn is untouched", () => {
    const running: CodexMemo = { ...memo, turnId: "turn_9" }
    expect(transport.encode({ kind: "configure", setting: "model", value: "gpt-5.3-codex-spark" }, { commandId: "tend-cmd-8", memo: running })).toEqual([
      { id: "tend-cmd-8#configure#model=gpt-5.3-codex-spark", method: "thread/read", params: { threadId: CODEX_THREAD_ID, includeTurns: false } },
    ])
    const { memo: afterModel } = fold([{ id: "tend-cmd-8#configure#model=gpt-5.3-codex-spark", result: {} }], running)
    expect(afterModel.turnId).toBe("turn_9")
    expect(afterModel.facts.model).toBe("gpt-5.3-codex")
    expect(afterModel.configured.model).toBe("gpt-5.3-codex-spark")
    const { memo: afterEffort } = fold([{ id: "tend-cmd-8#configure#effort=xhigh", result: {} }], afterModel)
    const { memo: afterTier } = fold([{ id: "tend-cmd-8#configure#serviceTier=priority", result: {} }], afterEffort)
    expect(afterTier.turnId).toBe("turn_9")
    const [turn] = transport.encode({ kind: "prompt", delivery: "start", message: "next" }, { commandId: "tend-cmd-9", memo: afterTier }) as { params: Record<string, unknown> }[]
    expect(turn.params).toMatchObject({ threadId: CODEX_THREAD_ID, model: "gpt-5.3-codex-spark", effort: "xhigh", serviceTier: "priority" })
  })

  test("serviceTier is provider-owned text: blank resets to null, the setting says next turn, and a malformed value is refused", () => {
    const { events } = fold([{ id: "tend-cmd-8#configure#serviceTier=priority", result: {} }], memo)
    const described = of(events, "described")[0]!
    const tier = described.program.settings!.find(setting => setting.id === "serviceTier")
    expect(tier).toMatchObject({ kind: "text", label: "Service tier (next turn)", value: "priority", worn: true })
    const { memo: reset } = fold([{ id: "tend-cmd-8#configure#serviceTier=", result: {} }], memo)
    expect(reset.configured.serviceTier).toBeNull()
    const [turn] = transport.encode({ kind: "prompt", delivery: "start", message: "x" }, { commandId: "tend-cmd-9", memo: reset }) as { params: Record<string, unknown> }[]
    expect(turn.params).toHaveProperty("serviceTier", null)
    expect(() => transport.encode({ kind: "configure", setting: "serviceTier", value: 7 }, { commandId: "tend-cmd-8", memo })).toThrow(/takes a string/)
  })

  test("a prompt is a turn start wearing the lane's explicit facts; images are local files, other attachments are named in the manifest; steer speaks into the running turn", () => {
    const [start] = transport.encode({ kind: "prompt", delivery: "start", message: "look", attachments: [
      { name: "shot.png", mimeType: "image/png", sizeBytes: 10, path: "/tmp/shot.png", note: null, base64: "AAAA" },
      { name: "notes.txt", mimeType: "text/plain", sizeBytes: 5, path: "/tmp/notes.txt", note: null },
      { name: "tend-board-state.txt", mimeType: "text/plain", sizeBytes: 8000, path: "/tmp/board.txt", note: "The Board state snapshot. Read the complete file before acting on the Board." },
    ] }, context)
    expect(start).toEqual({ id: "tend-cmd-2#prompt", method: "turn/start", params: {
      threadId: CODEX_THREAD_ID,
      input: [{ type: "text", text: `look\n\n${ATTACHMENT_MANIFEST_HEADER}\n[Attached file "notes.txt" (text/plain, 5 bytes) is saved at: /tmp/notes.txt]\n[Attached file "tend-board-state.txt" (text/plain, 8000 bytes) is saved at: /tmp/board.txt] The Board state snapshot. Read the complete file before acting on the Board.`, textElements: [] }, { type: "localImage", path: "/tmp/shot.png" }],
      model: "gpt-5.3-codex",
    } })
    expect(() => transport.encode({ kind: "prompt", message: "x", delivery: "steer" }, context)).toThrow(/no running turn to steer/)
    const running: CodexMemo = { ...memo, turnId: "turn_9" }
    expect(transport.encode({ kind: "prompt", message: "also", delivery: "steer" }, { commandId: "tend-cmd-2", memo: running })).toEqual([
      { id: "tend-cmd-2#steer", method: "turn/steer", params: { threadId: CODEX_THREAD_ID, input: [{ type: "text", text: "also", textElements: [] }], expectedTurnId: "turn_9" } },
    ])
    const echoed = fold([{ method: "item/started", params: { item: { type: "userMessage", id: "item_9", clientId: null, content: [{ type: "text", text: "also", textElements: [] }] }, threadId: CODEX_THREAD_ID, turnId: "turn_9", startedAtMs: 1 } }], running)
    expect(echoed.events.map(event => event.kind === "item" ? [event.item.role, event.item.parts[0]] : event.kind)).toEqual([["user", { kind: "text", text: "also" }]])
    expect(() => transport.encode({ kind: "prompt", delivery: "start", message: "x", attachments: Array.from({ length: 9 }, () => ({ name: "a", mimeType: "text/plain", sizeBytes: 1, path: "/a", note: null })) }, context)).toThrow(/at most 8 attachments/)
    expect(() => transport.encode({ kind: "prompt", delivery: "start", message: "x" }, { commandId: "tend-cmd-2", memo: CODEX_MEMO0 })).toThrow(/has no thread yet/)
  })

  test("abort interrupts the running turn and is nothing to do when none runs; history is the thread read, with turns once one started; compact starts one", () => {
    expect(transport.encode({ kind: "abort" }, context)).toEqual([])
    expect(transport.encode({ kind: "abort" }, { commandId: "tend-cmd-2", memo: { ...memo, turnId: "turn_9" } })).toEqual([{ id: "tend-cmd-2#abort#turn=turn_9", method: "turn/interrupt", params: { threadId: CODEX_THREAD_ID, turnId: "turn_9" } }])
    expect(transport.encode({ kind: "history" }, context)).toEqual([{ id: "tend-cmd-2#history", method: "thread/read", params: { threadId: CODEX_THREAD_ID, includeTurns: false } }])
    const prompted = fold(slice(answers("tend-cmd-2#prompt"), method("item/started")), memo).memo
    expect(transport.encode({ kind: "history" }, { commandId: "tend-cmd-3", memo: prompted })).toEqual([{ id: "tend-cmd-3#history", method: "thread/read", params: { threadId: CODEX_THREAD_ID, includeTurns: true } }])
    expect(transport.encode({ kind: "configure", setting: "compact", value: null }, context)).toEqual([{ id: "tend-cmd-2#compact", method: "thread/compact/start", params: { threadId: CODEX_THREAD_ID } }])
  })

  test("Codex 0.157 refuses to list the turns of a fresh thread: its history is read without them, empty, until a turn starts; a resume that answers turns is read with them", () => {
    const fresh = fold(CODEX_157_START_TAPE).memo
    expect(transport.encode({ kind: "history" }, { commandId: "tend-cmd-2", memo: fresh })).toEqual([{ id: "tend-cmd-2#history", method: "thread/read", params: { threadId: CODEX_THREAD_ID, includeTurns: false } }])
    const empty = fold([CODEX_157_EMPTY_HISTORY_ANSWER], fresh).events
    expect(empty).toEqual([{ kind: "history", items: [], commandId: "tend-cmd-2" }, { kind: "accepted", commandId: "tend-cmd-2" }])
    const started = fold([CODEX_157_TURN_STARTED], fresh).memo
    expect(transport.encode({ kind: "history" }, { commandId: "tend-cmd-3", memo: started })[0]).toMatchObject({ params: { includeTurns: true } })
    const resumed = fold(CODEX_157_RESUME_TAPE).memo
    expect(transport.encode({ kind: "history" }, { commandId: "tend-cmd-3", memo: resumed })[0]).toMatchObject({ params: { includeTurns: true } })
    const history = of(fold([CODEX_157_HISTORY_ANSWER], resumed).events, "history")[0]!
    expect(history.items.map(said)).toEqual(["user:Say only: hello", "agent:hello"])
  })

  test("configure: model, effort, serviceTier and permissionMode are proven reads carrying the value; a model the list lacks, an unknown effort, fork and a stranger are refused in words", () => {
    expect(transport.encode({ kind: "configure", setting: "model", value: "gpt-5.3-codex-spark" }, context)).toEqual([{ id: "tend-cmd-2#configure#model=gpt-5.3-codex-spark", method: "thread/read", params: { threadId: CODEX_THREAD_ID, includeTurns: false } }])
    expect(transport.encode({ kind: "configure", setting: "model", value: { provider: "openai", modelId: "gpt-5.3-codex" } }, context)[0]).toMatchObject({ id: "tend-cmd-2#configure#model=gpt-5.3-codex" })
    expect(transport.encode({ kind: "configure", setting: "effort", value: "xhigh" }, context)[0]).toMatchObject({ id: "tend-cmd-2#configure#effort=xhigh" })
    expect(transport.encode({ kind: "configure", setting: "permissionMode", value: "untrusted" }, context)[0]).toMatchObject({ id: "tend-cmd-2#configure#permissionMode=untrusted" })
    expect(transport.encode({ kind: "configure", setting: "permissionMode", value: "never" }, context)[0]).toMatchObject({ id: "tend-cmd-2#configure#permissionMode=never" })
    expect(transport.encode({ kind: "configure", setting: "permissionMode", value: "granular" }, context)[0]).toMatchObject({ id: "tend-cmd-2#configure#permissionMode=granular" })
    expect(() => transport.encode({ kind: "configure", setting: "model", value: "no-such-model" }, context)).toThrow(/Codex lists no model "no-such-model"/)
    expect(() => transport.encode({ kind: "configure", setting: "effort", value: "extreme" }, context)).toThrow(/"effort" setting takes "low", "medium", "high", "xhigh"/)
    expect(() => transport.encode({ kind: "configure", setting: "fork", value: "item_1" }, context)).toThrow(/no fork/)
    expect(() => transport.encode({ kind: "configure", setting: "outputStyle", value: "x" }, context)).toThrow(/no setting "outputStyle"/)
    const { events, memo: next } = fold([{ id: "tend-cmd-2#configure#model=gpt-5.3-codex-spark", result: {} }], memo)
    expect(kinds(events)).toEqual(["described", "accepted"])
    expect(next.configured.model).toBe("gpt-5.3-codex-spark")
    expect(next.facts.model).toBe("gpt-5.3-codex")
    const effortSetting = of(events, "described")[0]!.program.settings!.find(setting => setting.id === "effort")
    expect(optionsOf(effortSetting)).toEqual(["low", "medium"])
    expect(fold([{ id: "tend-cmd-2#configure#permissionMode=untrusted", result: {} }], memo).memo.configured.approvalPolicy).toBe("untrusted")
  })

  test("the Approvals menu carries every known policy including never; a policy Tend does not label leads under its own name", () => {
    const granular: CodexMemo = { ...memo, facts: { ...memo.facts, approvalPolicy: "granular" } }
    const leads = fold([{ id: "tend-cmd-3#describe", result: { data: [] } }], granular).events[0] as Extract<ConversationEvent, { kind: "described" }>
    expect(optionsOf(leads.program.settings!.find(setting => setting.id === "permissionMode"))).toEqual(["granular", "on-request", "untrusted", "never"])
    const never: CodexMemo = { ...memo, facts: { ...memo.facts, approvalPolicy: "never" } }
    const shows = fold([{ id: "tend-cmd-3#describe", result: { data: [] } }], never).events[0] as Extract<ConversationEvent, { kind: "described" }>
    const setting = shows.program.settings!.find(candidate => candidate.id === "permissionMode")
    expect(valueOf(setting)).toBe("never")
    expect(optionsOf(setting)).toEqual(["on-request", "untrusted", "never"])
  })
})


describe("the resting transcript is the program's own rollout, in file order", () => {
  test("the person's words, the reasoning, the answer, a call resolved by its output, the interruption and the compaction print; the program's own context lines do not", () => {
    const rows = codexTranscriptRowsOf(CODEX_ROLLOUT_LINES)
    expect(rows.map(said)).toEqual([
      "user:What is the secret word?", "agent:**Recalling the word**", "agent:marmalade",
      "user:print hello", "agent:shell/done", "tool:shell/done", "agent:Printed hello.",
      "user:count forever", "note:Turn interrupted.",
      "note:The person asked for the secret word and had hello printed.",
    ])
    expect(rows[4]!.item.parts[0]).toMatchObject({ kind: "tool", callId: "call_1", name: "shell", input: { command: ["bash", "-lc", "printf hello"] }, state: "done" })
    expect(rows[5]!.item.parts[0]).toMatchObject({ kind: "tool", callId: "call_1", state: "done", output: "hello" })
    expect(rows[0]!.item.at).toBe("2026-09-16T15:02:20.000Z")
    expect(rows.map(row => row.cursor)).toEqual(["line:4", "line:5", "line:6", "line:9", "line:10", "line:11", "line:12", "line:14", "line:15", "line:16"])
    expect(rows[9]!.item.parts[0]).toMatchObject({ kind: "note", note: "compaction" })
  })

  test("only the program's own context blocks are dropped: a person's message that is one XML element still prints", () => {
    const user = (text: string) => ({ type: "response_item", payload: { type: "message", role: "user", content: [{ type: "input_text", text }] } })
    const rows = codexTranscriptRowsOf([
      user("<environment_context>\n  <cwd>/work/app</cwd>\n</environment_context>"),
      user("<user_instructions>\n\nBe brief.\n\n</user_instructions>"),
      user("<div>hello there</div>"),
      user("<environment_context>quoted, then more words"),
      user("  <custom_tag>\nsomething the program does not write\n</custom_tag>"),
    ])
    expect(rows.map(said)).toEqual(["user:<div>hello there</div>", "user:<environment_context>quoted, then more words", "user:  <custom_tag>\nsomething the program does not write\n</custom_tag>"])
  })

  test("select pages forward from a cursor and says whether more follows; lines that are not records are skipped", () => {
    const first = transport.transcript!.select([...CODEX_ROLLOUT_LINES, "junk", 7], { limit: 4 })
    expect(first.items.map(said)).toEqual(["user:What is the secret word?", "agent:**Recalling the word**", "agent:marmalade", "user:print hello"])
    expect(first.next).toBe("line:9")
    const second = transport.transcript!.select(CODEX_ROLLOUT_LINES, { cursor: first.next, limit: 100 })
    expect(second.items.map(said)[0]).toBe("agent:shell/done")
    expect(second.next).toBeUndefined()
    expect(transport.transcript!.select([], { limit: 10 })).toEqual({ items: [] })
  })

  test("without captured roots the file is the legacy private home; a name that escapes, or no rollout, stands on a name that reads empty", () => {
    expect(codexRolloutFileOf("/s", { threadId: CODEX_THREAD_ID, rollout: CODEX_ROLLOUT_RELATIVE })).toBe(`/s/codex/${CODEX_ROLLOUT_RELATIVE}`)
    expect(codexRolloutFileOf("/s")).toBe("/s/codex/rollout.jsonl")
    expect(codexRolloutFileOf("/s", { threadId: CODEX_THREAD_ID })).toBe("/s/codex/rollout.jsonl")
    expect(codexRolloutFileOf("/s", { threadId: CODEX_THREAD_ID, rollout: "../../etc/passwd" })).toBe("/s/codex/rollout.jsonl")
    expect(codexRolloutFileOf("/s", { threadId: CODEX_THREAD_ID, rollout: "/etc/passwd" })).toBe("/s/codex/rollout.jsonl")
    expect(codexResumeOf({ threadId: "x" })).toBeUndefined()
    expect(codexResumeOf({ threadId: CODEX_THREAD_ID, rollout: "a/../b" })).toEqual({ threadId: CODEX_THREAD_ID })
    const elsewhere = fold([CODEX_TAPE[0]!, { id: "tend-cmd-1#thread", result: { thread: { id: CODEX_THREAD_ID, path: "/elsewhere/rollout.jsonl", cwd: "/w" } } }]).events
    expect(of(elsewhere, "resume")[0]!.resume).toEqual({ threadId: CODEX_THREAD_ID })
  })

  test("with captured roots the rollout opens under the subtree it names and nowhere else; a rollout the roots lack reads as missing under the state directory", () => {
    const roots = ["/home/u/.codex/sessions", "/home/u/.codex/archived_sessions"] as const
    expect(codexRolloutFileOf("/s", { threadId: CODEX_THREAD_ID, rollout: "sessions/2026/09/16/rollout-a.jsonl" }, roots)).toBe("/home/u/.codex/sessions/2026/09/16/rollout-a.jsonl")
    expect(codexRolloutFileOf("/s", { threadId: CODEX_THREAD_ID, rollout: "archived_sessions/2026/09/16/rollout-a.jsonl" }, roots)).toBe("/home/u/.codex/archived_sessions/2026/09/16/rollout-a.jsonl")
    const canonical = ["/tmp/transcript-store", "/tmp/archive-store"] as const
    expect(codexRolloutFileOf("/s", { threadId: CODEX_THREAD_ID, rollout: "sessions/2026/09/16/rollout-a.jsonl" }, canonical)).toBe("/tmp/transcript-store/2026/09/16/rollout-a.jsonl")
    expect(codexRolloutFileOf("/s", { threadId: CODEX_THREAD_ID, rollout: "archived_sessions/2026/09/16/rollout-a.jsonl" }, canonical)).toBe("/tmp/archive-store/2026/09/16/rollout-a.jsonl")
    expect(codexRolloutFileOf("/s", { threadId: CODEX_THREAD_ID, rollout: "other/a.jsonl" }, canonical)).toBe("/s/codex/rollout.jsonl")
    expect(codexRolloutFileOf("/s", { threadId: CODEX_THREAD_ID, rollout: "archived_sessions/a.jsonl" }, ["/tmp/other/sessions"])).toBe("/s/codex/rollout.jsonl")
    expect(codexRolloutFileOf("/s", { threadId: CODEX_THREAD_ID }, roots)).toBe("/s/codex/rollout.jsonl")
  })
})


describe("codex() is a whole program with its transport", () => {
  test("declares the transport: steers mid-turn, a describe probe, the rollout as the transcript, no prepared files; the default guidance is the neutral reference alone", () => {
    const program = codex()
    expect(program.id).toBe("codex")
    expect(program.label).toBe("Codex")
    expect(program.transport.deliveries).toEqual(["steer"])
    expect(program.transport.probe).toEqual([{ kind: "describe" }])
    expect(program.transport.liveHistory).toBeUndefined()
    expect(program.transport.transcript!.file("/s", { threadId: CODEX_THREAD_ID, rollout: "sessions/a.jsonl" })).toBe("/s/codex/sessions/a.jsonl")
    expect(program.files).toBeUndefined()
    expect(program.skills?.tend).toBe(tendSkillFor(DIRECT_CALLS))
    const start = threadRequestOf(program.transport as ChildTransport)
    expect(start.params.developerInstructions).toBe(TEND_PRESENCE)
    expect(threadRequestOf(codex({ guidance: false }).transport as ChildTransport).params.developerInstructions).toBe(TEND_PRESENCE)
  })

  test("gated, Codex asks before every command and every file change, so Tend's gate answers each; a policy of its own in the station refuses the launch", () => {
    const gated = codex().command({ newId: () => "11111111-1111-4111-8111-111111111111", stateDir: "/s", gated: true })
    expect(gated.args).toEqual(["app-server", ...TEND_MCP_OVERRIDES, "-c", 'approval_policy="untrusted"', "-c", 'sandbox_mode="read-only"'])
    expect(codex().command({ newId: () => "11111111-1111-4111-8111-111111111111", stateDir: "/s", gated: false }).args).toEqual(["app-server", ...TEND_MCP_OVERRIDES])
    expect(() => codex({ approvalPolicy: "never" }).command({ newId: () => "11111111-1111-4111-8111-111111111111", stateDir: "/s", gated: true })).toThrow("A gated Codex takes its approval policy and sandbox from Tend; drop approvalPolicy and sandbox from codex(...).")
  })

  test("the launch: app-server with the extra args passed exactly, the same argv and no forced environment at every revive", () => {
    const program = codex({ model: "gpt-5.3-codex", approvalPolicy: "never", sandbox: "danger-full-access", effort: "high", args: ["-c", "model_provider=azure"] })
    const first = program.command({ newId: () => "11111111-1111-4111-8111-111111111111", stateDir: "/s" })
    expect(first).toEqual({ executable: "codex", args: ["app-server", ...TEND_MCP_OVERRIDES, "-c", "model_provider=azure"] })
    expect(first.env).toBeUndefined()
    expect(program.command({ newId: () => "11111111-1111-4111-8111-111111111111", stateDir: "/s", resume: { threadId: CODEX_THREAD_ID } })).toEqual(first)
    expect(program.command({ newId: () => "11111111-1111-4111-8111-111111111111", stateDir: "/s", environment: { CODEX_HOME: "/home/u/.codex" } })).toEqual(first)
    expect(threadRequestOf(program.transport as ChildTransport).params).toMatchObject({ model: "gpt-5.3-codex", approvalPolicy: "never", sandbox: "danger-full-access" })
  })

  test("the read roots come from the captured environment, never the ambient process: CODEX_HOME, else HOME/.codex, relative resolved against the canonical cwd", () => {
    const program = codex()
    const home = { HOME: "/home/u" }
    expect(program.transcriptRoots!({ stateDir: "/s", cwd: "/work/app", environment: home })).toEqual(["/home/u/.codex/sessions", "/home/u/.codex/archived_sessions"])
    expect(program.transcriptRoots!({ stateDir: "/s", cwd: "/work/app", environment: { CODEX_HOME: "/opt/codex" } })).toEqual(["/opt/codex/sessions", "/opt/codex/archived_sessions"])
    expect(program.transcriptRoots!({ stateDir: "/s", cwd: "/work/app", environment: { CODEX_HOME: "rel-home" } })).toEqual(["/work/app/rel-home/sessions", "/work/app/rel-home/archived_sessions"])
    expect(program.transcriptRoots!({ stateDir: "/s", cwd: "/work/app", environment: { HOME: "rel-home" } })).toEqual(["/work/app/rel-home/.codex/sessions", "/work/app/rel-home/.codex/archived_sessions"])
    expect(() => program.transcriptRoots!({ stateDir: "/s", environment: { CODEX_HOME: "rel-home" } })).toThrow(/no captured working directory/)
    expect(() => program.transcriptRoots!({ stateDir: "/s", environment: { HOME: "rel-home" } })).toThrow(/no captured working directory/)
    expect(() => program.transcriptRoots!({ stateDir: "/s", cwd: "/work/app", environment: { CODEX_HOME: "" } })).toThrow(/CODEX_HOME is set but empty/)
    expect(() => program.transcriptRoots!({ stateDir: "/s", cwd: "/work/app", environment: {} })).toThrow(/neither CODEX_HOME nor HOME/)
    const previous = process.env.CODEX_HOME
    try {
      process.env.CODEX_HOME = "/ambient"
      expect(program.transcriptRoots!({ stateDir: "/s", cwd: "/work/app", environment: home })).toEqual(["/home/u/.codex/sessions", "/home/u/.codex/archived_sessions"])
    } finally {
      if (previous === undefined) delete process.env.CODEX_HOME
      else process.env.CODEX_HOME = previous
    }
  })

  test("explicit options pass exactly; only malformed options are refused at definition time", () => {
    const permissive = codex({ approvalPolicy: "never", sandbox: "danger-full-access", args: ["-a", "never", "--full-auto", "-s", "danger-full-access", "-c", "sandbox_mode=danger-full-access", "-capproval_policy=never"] })
    expect(permissive.command({ newId: () => "11111111-1111-4111-8111-111111111111", stateDir: "/s" }).args).toEqual(["app-server", ...TEND_MCP_OVERRIDES, "-a", "never", "--full-auto", "-s", "danger-full-access", "-c", "sandbox_mode=danger-full-access", "-capproval_policy=never"])
    expect(() => codex({ approvalPolicy: "" })).toThrow(/approvalPolicy must be a non-empty string/)
    expect(() => codex({ sandbox: "" })).toThrow(/sandbox must be a non-empty string/)
    expect(() => codex({ approvalPolicy: 7 } as never)).toThrow(/approvalPolicy must be a non-empty string/)
    expect(() => codex({ sandbox: 7 } as never)).toThrow(/sandbox must be a non-empty string/)
    expect(() => codex({ effort: "extreme" })).toThrow(/effort takes/)
    expect(() => codex({ session: "x" } as never)).toThrow(/does not know the key "session"/)
    expect(() => codex({ guidance: { source: "" } })).toThrow(/guidance needs/)
    expect(() => codex({ model: "" })).toThrow(/model must be a non-empty string/)
  })
})


const FAKE_CODEX = new URL("../../../tests/acceptance/agents/fake-codex.ts", import.meta.url).pathname

const playFakeCodex = async (program: AgentProgram, script: (
  write: (frame: unknown) => void,
  until: (predicate: (seen: readonly ConversationEvent[]) => boolean) => Promise<void>,
  seen: readonly ConversationEvent[],
  memoNow: () => unknown,
  stateDir: string,
  roots: readonly string[],
) => Promise<void>): Promise<{ events: ConversationEvent[] }> => {
  const { events } = await playFakeProgram({
    prefix: "tend-codex-transport-",
    transport: program.transport as ChildTransport,
    launch: (directory) => {
      const stateDir = join(directory, "state")
      const inherited: Record<string, string> = {}
      for (const [key, value] of Object.entries(process.env)) if (value !== undefined) inherited[key] = value
      const environment = Object.freeze({ ...inherited, CODEX_HOME: join(directory, "codex-home") })
      const launch = program.command({ newId: () => "11111111-1111-4111-8111-111111111111", stateDir, environment })
      const roots = program.transcriptRoots === undefined ? [] : program.transcriptRoots({ stateDir, cwd: directory, environment })
      return { argv: ["bun", FAKE_CODEX, ...launch.args], env: { ...environment, ...launch.env }, launched: { stateDir, roots } }
    },
    script: (session, { stateDir, roots }) => script(session.write, session.until, session.seen, session.memo, stateDir, roots),
  })
  return { events }
}

describe("fake-codex at truth", () => {
  test("a thread wears the person's configured developer instructions, then Tend's guidance", async () => {
    const program = codex({ executable: "bun" })
    const mine = "Always answer in French."
    let said = ""
    await playFakeCodex(program, async (write, until, seen, memoNow, _stateDir, roots) => {
      mkdirSync(dirname(roots[0]!), { recursive: true })
      writeFileSync(join(dirname(roots[0]!), "config.toml"), `developer_instructions = ${JSON.stringify(mine)}\n`)
      let n = 0
      const send = (request: Parameters<ChildTransport["encode"]>[0]): string => {
        const commandId = `tend-cmd-${String(n += 1)}`
        for (const frame of program.transport.encode(request, { commandId, memo: memoNow() })) write(frame)
        return commandId
      }
      const probe = send({ kind: "probe", probe: { kind: "describe" } })
      await until(seen => seen.some(event => event.kind === "accepted" && event.commandId === probe))
      send({ kind: "prompt", delivery: "start", message: "say your instructions" })
      await until(seen => seen.some(event => event.kind === "settled"))
      said = JSON.stringify(seen.filter(event => event.kind === "item"))
    })
    expect(said).toContain(JSON.stringify(`Your developer instructions: ${mine}\n\n${TEND_PRESENCE}`).slice(1, -1))
  })

  test("the probe, a turn, a command approved, a file change declined, a question chosen, permissions granted for the turn, an MCP form answered, a steer, an interrupt, a compaction — and the rollout the transport reads at rest", async () => {
    const program = codex({ executable: "bun" })
    let n = 0
    const send = (write: (frame: unknown) => void, memo: unknown, request: Parameters<ChildTransport["encode"]>[0]): string => {
      const commandId = `tend-cmd-${String(n += 1)}`
      for (const frame of program.transport.encode(request, { commandId, memo })) write(frame)
      return commandId
    }
    const count = (seen: readonly ConversationEvent[], kind: ConversationEvent["kind"]) => seen.filter(event => event.kind === kind).length
    const acknowledged = (seen: readonly ConversationEvent[], id: string) => seen.some(event => event.kind === "accepted" && event.commandId === id)
    let resume: unknown
    let fileRows: ReturnType<typeof codexTranscriptRowsOf> = []
    const { events } = await playFakeCodex(program, async (write, until, seen, memoNow, stateDir, roots) => {
      for (const probe of program.transport.probe) {
        const id = send(write, memoNow(), { kind: "probe", probe })
        await until(seen => acknowledged(seen, id))
      }
      const hello = send(write, memoNow(), { kind: "prompt", delivery: "start", message: "hello fake" })
      await until(seen => acknowledged(seen, hello) && count(seen, "settled") >= 1)
      send(write, memoNow(), { kind: "prompt", delivery: "start", message: "ask me now" })
      await until(seen => count(seen, "request") >= 1)
      const ask = of(seen, "request")[0]!.ask
      expect(ask.kind).toBe("permission")
      const steered = send(write, memoNow(), { kind: "prompt", message: "queued via steer", delivery: "steer" })
      await until(seen => acknowledged(seen, steered))
      const answered = send(write, memoNow(), { kind: "respond", requestId: ask.requestId, answer: { kind: "choice", value: "accept" }, detail: ask.detail })
      await until(seen => acknowledged(seen, answered) && count(seen, "settled") >= 3)
      send(write, memoNow(), { kind: "prompt", delivery: "start", message: "change it" })
      await until(seen => count(seen, "request") >= 2)
      const change = of(seen, "request")[1]!.ask
      expect(change).toMatchObject({ kind: "permission", title: "Change files" })
      send(write, memoNow(), { kind: "respond", requestId: change.requestId, answer: { kind: "choice", value: "decline" }, detail: change.detail })
      await until(seen => count(seen, "settled") >= 4)
      send(write, memoNow(), { kind: "prompt", delivery: "start", message: "choose one" })
      await until(seen => count(seen, "request") >= 3)
      const question = of(seen, "request")[2]!.ask
      expect(question.kind).toBe("select")
      send(write, memoNow(), { kind: "respond", requestId: question.requestId, answer: { kind: "choice", value: "Bananas" }, detail: question.detail })
      await until(seen => count(seen, "settled") >= 5)
      send(write, memoNow(), { kind: "prompt", delivery: "start", message: "permit me" })
      await until(seen => count(seen, "request") >= 4)
      const permissions = of(seen, "request")[3]!.ask
      expect(permissions).toMatchObject({ kind: "permission", title: "Grant more permissions" })
      send(write, memoNow(), { kind: "respond", requestId: permissions.requestId, answer: { kind: "choice", value: "turn" }, detail: permissions.detail })
      await until(seen => count(seen, "settled") >= 6)
      send(write, memoNow(), { kind: "prompt", delivery: "start", message: "elicit" })
      await until(seen => count(seen, "request") >= 5)
      const form = of(seen, "request")[4]!.ask
      expect(form).toMatchObject({ kind: "questions", title: "tracker asks", message: "File a bug?" })
      send(write, memoNow(), { kind: "respond", requestId: form.requestId, answer: { kind: "answers", answers: [
        { questionId: "title", answer: { kind: "text", text: "Crash on save" } },
        { questionId: "urgent", answer: { kind: "choice", value: "true" } },
      ] }, detail: form.detail })
      await until(seen => count(seen, "settled") >= 7)
      const effort = send(write, memoNow(), { kind: "configure", setting: "effort", value: "high" })
      await until(seen => acknowledged(seen, effort))
      send(write, memoNow(), { kind: "prompt", delivery: "start", message: "sleep" })
      await until(seen => count(seen, "status") >= 15)
      const stop = send(write, memoNow(), { kind: "abort" })
      await until(seen => acknowledged(seen, stop) && count(seen, "settled") >= 8)
      const compact = send(write, memoNow(), { kind: "configure", setting: "compact", value: null })
      await until(seen => acknowledged(seen, compact) && count(seen, "settled") >= 9)
      const history = send(write, memoNow(), { kind: "history" })
      await until(seen => acknowledged(seen, history))
      resume = of(seen, "resume")[0]!.resume
      const file = program.transport.transcript!.file(stateDir, resume, roots)
      fileRows = codexTranscriptRowsOf((await Bun.file(file).text()).split("\n").filter(line => line !== "").map(line => JSON.parse(line)))
    })
    const live = of(events, "item").map(said)
    expect(live).toEqual([
      "user:hello fake", "agent:Considering.", "agent:You said: hello fake",
      "user:ask me now", "agent:shell/done", "tool:shell/done", "agent:You accepted it.",
      "user:queued via steer", "agent:Considering.", "agent:You said: queued via steer",
      "user:change it", "agent:apply_patch/failed", "tool:apply_patch/failed", "agent:You declined the change.",
      "user:choose one", "agent:You chose: Bananas",
      "user:permit me", "agent:Permissions granted for this turn: read /etc/hosts.",
      "user:elicit", "agent:Elicitation accept: title=Crash on save, urgent=true",
      "user:sleep", "note:Turn interrupted.",
      "note:Codex compacted its context.",
    ])
    expect(fileRows.map(said)).toEqual([
      "user:hello fake", "agent:Considering.", "agent:You said: hello fake",
      "user:ask me now", "agent:shell/done", "tool:shell/done", "agent:You accepted it.",
      "user:queued via steer", "agent:Considering.", "agent:You said: queued via steer",
      "user:change it", "agent:apply_patch/done", "tool:apply_patch/done", "agent:You declined the change.",
      "user:choose one", "agent:You chose: Bananas",
      "user:permit me", "agent:Permissions granted for this turn: read /etc/hosts.",
      "user:elicit", "agent:Elicitation accept: title=Crash on save, urgent=true",
      "user:sleep", "note:Turn interrupted.",
      "note:The person and the fake codex exchanged words.",
    ])
    const history = of(events, "history")[0]!
    expect(history.items.map(said).filter(line => !line.startsWith("agent:Considering"))).toEqual(live.filter(line => !line.startsWith("agent:Considering")))
    expect(of(events, "refused")).toEqual([])
    expect(resume).toEqual({ threadId: expect.stringMatching(/^thr_/), rollout: expect.stringMatching(/^sessions\/\d{4}\/\d{2}\/\d{2}\/rollout-.*\.jsonl$/) })
    expect(of(events, "status").map(event => `${event.status}${event.busy === undefined ? "" : `/${event.busy}`}`)).toEqual([
      "running", "idle", "running", "idle", "running", "idle", "running", "idle", "running", "idle", "running", "idle", "running", "idle", "running", "idle", "running/compacting", "idle",
    ])
  })

  test("a build that refuses initialize refuses the probe in its own words", async () => {
    const program = codex({ executable: "bun", args: ["--old"] })
    const { events } = await playFakeCodex(program, async (write, until) => {
      for (const frame of program.transport.encode({ kind: "probe", probe: { kind: "describe" } }, { commandId: "tend-cmd-1", memo: CODEX_MEMO0 })) write(frame)
      await until(seen => seen.some(event => event.kind === "refused"))
    })
    expect(of(events, "refused")[0]).toEqual({ kind: "refused", commandId: "tend-cmd-1", message: "Method not found: initialize" })
  })
})
