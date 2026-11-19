import { describe, expect, test } from "bun:test"

import { ProgramName } from "../../../protocol/src/index"
import { checkTranslation } from "../contract"
import { itemRef, resumeToken, WindowName, type ProgramEvent } from "../index"
import { SCENARIOS, type Recording } from "../record"
import { CODEX_RATE_LIMITS_WARNING, CODEX_TAPE, CODEX_THREAD_ID, CODEX_USAGE_EXHAUSTED_TAPE } from "./fixtures"
import { codex } from "./index"
import { DECLINED, following, translate, TURN_FAILED } from "./translate"
import { fakeWorld, FAKE_START } from "../../../world/src/fake"

type Frame = Readonly<Record<string, unknown>>

const line = (frame: Frame): string => JSON.stringify(frame)

const read = (frame: Frame): readonly ProgramEvent[] => translate(line(frame))

const followed = (frames: readonly Frame[]): readonly ProgramEvent[] => {
  const follow = following()
  return frames.flatMap((frame) => follow(line(frame)))
}

const unfacted = (events: readonly ProgramEvent[]): readonly ProgramEvent[] => events.filter((event) => event.kind !== "facts")

const item = (method: "item/started" | "item/completed", body: Frame): Frame => ({ method, params: { threadId: "thr_1", turnId: "turn_1", item: body } })

const ref = itemRef

const command = (change: Frame): Frame => ({ type: "commandExecution", id: "item_5", command: "printf hello", cwd: "/work/app", status: "inProgress", aggregatedOutput: null, exitCode: null, ...change })

const tape = (frames: readonly Frame[]): Recording => ({
  program: ProgramName.spelled("codex"),
  version: "0.60.0",
  scenario: SCENARIOS[0],
  recorded: "2026-09-16T15:02:11.000Z",
  traffic: frames.map((frame) => ({ kind: "received", message: line(frame) })),
  events: [],
  transcript: [],
  checksum: "",
})

describe("the old transport's tape, read as Tend's program events", () => {
  test("the thread names the conversation; the turns start and end; the person's own words are not Codex's; an answer that carries the thread names it again; the reasoning, the reply and the command arrive as they are written; usage is the turn's last", () => {
    expect(unfacted(followed(CODEX_TAPE.slice(0, 37)))).toEqual([
      { kind: "resumable", token: resumeToken(CODEX_THREAD_ID) },
      { kind: "resumable", token: resumeToken(CODEX_THREAD_ID) },
      { kind: "turn-started" },
      { kind: "item-opened", item: ref("item_2"), what: { kind: "thinking" } },
      { kind: "text-delta", item: ref("item_2"), text: "**Recalling" },
      { kind: "text-delta", item: ref("item_2"), text: " the word**" },
      { kind: "item-closed", item: ref("item_2"), outcome: { kind: "done" } },
      { kind: "item-opened", item: ref("item_3"), what: { kind: "message" } },
      { kind: "text-delta", item: ref("item_3"), text: "mar" },
      { kind: "text-delta", item: ref("item_3"), text: "malade" },
      { kind: "item-closed", item: ref("item_3"), outcome: { kind: "done" } },
      { kind: "usage", inputTokens: 5_100, outputTokens: 100 },
      { kind: "turn-ended" },
      { kind: "turn-started" },
      { kind: "item-opened", item: ref("item_5"), what: { kind: "command", line: "printf hello" } },
      { kind: "tool-input", item: ref("item_5"), input: { command: "printf hello", cwd: "/work/app" } },
      { kind: "resumable", token: resumeToken(CODEX_THREAD_ID) },
      { kind: "tool-output", item: ref("item_5"), output: { kind: "grew", text: "hello" } },
      { kind: "tool-output", item: ref("item_5"), output: { kind: "whole", text: "hello" } },
      { kind: "item-closed", item: ref("item_5"), outcome: { kind: "done" } },
      { kind: "item-opened", item: ref("item_6"), what: { kind: "message" } },
      { kind: "text-delta", item: ref("item_6"), text: "Printed hello." },
      { kind: "item-closed", item: ref("item_6"), outcome: { kind: "done" } },
      { kind: "usage", inputTokens: 6_000, outputTokens: 100 },
      { kind: "turn-ended" },
      { kind: "resumable", token: resumeToken(CODEX_THREAD_ID) },
    ])
  })

  test("an interrupted turn closes what it left open as stopped before it ends; a compaction is compacting, then a reset context", () => {
    expect(unfacted(followed(CODEX_TAPE.slice(38)))).toEqual([
      { kind: "turn-started" },
      { kind: "item-opened", item: ref("item_8"), what: { kind: "message" } },
      { kind: "text-delta", item: ref("item_8"), text: "one, " },
      { kind: "item-closed", item: ref("item_8"), outcome: { kind: "stopped" } },
      { kind: "turn-ended" },
      { kind: "turn-started" },
      { kind: "compacting" },
      { kind: "context-reset", summary: null },
      { kind: "usage", inputTokens: 800, outputTokens: 100 },
      { kind: "turn-ended" },
    ])
  })

  test("each message reads alone: the same events a second time, and only items the message names", () => {
    checkTranslation(codex(fakeWorld(FAKE_START).world, { name: ProgramName.spelled("codex"), executable: "/opt/codex", homes: "/homes", passes: [] }), tape([...CODEX_TAPE, ...CODEX_USAGE_EXHAUSTED_TAPE, CODEX_RATE_LIMITS_WARNING]))
  })
})

describe("an item's outcome is true", () => {
  test("a command that completed with a non-zero exit, or that Codex says failed, closes failed; one Tend's gate declined closes blocked", () => {
    expect(read(item("item/completed", command({ status: "completed", exitCode: 1, aggregatedOutput: "no" })))).toEqual([
      { kind: "tool-output", item: ref("item_5"), output: { kind: "whole", text: "no" } },
      { kind: "item-closed", item: ref("item_5"), outcome: { kind: "failed", why: "`printf hello` exited 1" } },
    ])
    expect(read(item("item/completed", command({ status: "failed" })))[1]).toEqual({ kind: "item-closed", item: ref("item_5"), outcome: { kind: "failed", why: "Codex says `printf hello` failed" } })
    expect(read(item("item/completed", command({ status: "declined" })))).toEqual([
      { kind: "tool-output", item: ref("item_5"), output: { kind: "whole", text: "" } },
      { kind: "item-closed", item: ref("item_5"), outcome: { kind: "blocked", why: DECLINED } },
    ])
  })

  test("a file change names each path it touches, and closes with each change and its diff", () => {
    const change = { type: "fileChange", id: "item_7", changes: [{ path: "/work/app/a.ts", kind: { type: "update" }, diff: "+a" }, { path: "/work/app/b.ts", kind: "add", diff: "+b" }], status: "inProgress" }
    expect(read(item("item/started", change))).toEqual([
      { kind: "item-opened", item: ref("item_7"), what: { kind: "command", line: "apply_patch /work/app/a.ts /work/app/b.ts" } },
      { kind: "tool-input", item: ref("item_7"), input: { paths: ["/work/app/a.ts", "/work/app/b.ts"] } },
    ])
    expect(read(item("item/completed", { ...change, status: "completed" }))).toEqual([
      { kind: "tool-output", item: ref("item_7"), output: { kind: "whole", text: "update /work/app/a.ts\n+a\nadd /work/app/b.ts\n+b" } },
      { kind: "tool-edits", item: ref("item_7"), edits: [{ kind: "numbered", path: "/work/app/a.ts", diff: "+a" }, { kind: "numbered", path: "/work/app/b.ts", diff: "+b" }] },
      { kind: "item-closed", item: ref("item_7"), outcome: { kind: "done" } },
    ])
    expect(read(item("item/completed", { ...change, status: "declined" }))[1]).toEqual({ kind: "item-closed", item: ref("item_7"), outcome: { kind: "blocked", why: DECLINED } })
  })

  test("an MCP call to Tend's own server is Tend's tool; any other server's is named by server and tool; its result or its error is its output", () => {
    const tends = { type: "mcpToolCall", id: "item_8", server: "tend_00112233445566ff", tool: "shelf_put", arguments: { item: "jam" }, status: "inProgress", result: null, error: null }
    expect(read(item("item/started", tends))).toEqual([
      { kind: "item-opened", item: ref("item_8"), what: { kind: "tool", tool: "shelf_put" } },
      { kind: "tool-input", item: ref("item_8"), input: { item: "jam" } },
    ])
    expect(read(item("item/completed", { ...tends, status: "completed", result: { content: [] } }))).toEqual([
      { kind: "tool-output", item: ref("item_8"), output: { kind: "whole", text: '{"content":[]}' } },
      { kind: "item-closed", item: ref("item_8"), outcome: { kind: "done" } },
    ])
    const other = { ...tends, server: "docs", tool: "search", arguments: { q: "jam" } }
    expect(read(item("item/started", other))[0]).toEqual({ kind: "item-opened", item: ref("item_8"), what: { kind: "command", line: 'docs/search {"q":"jam"}' } })
    expect(read(item("item/completed", { ...other, status: "failed", error: { message: "the docs are down" } }))).toEqual([
      { kind: "tool-output", item: ref("item_8"), output: { kind: "whole", text: "the docs are down" } },
      { kind: "item-closed", item: ref("item_8"), outcome: { kind: "failed", why: "the docs are down" } },
    ])
  })

  test("a dynamic tool that did not succeed fails; a web search and an image view are named by what they read and close done", () => {
    const dynamic = { type: "dynamicToolCall", id: "item_9", tool: "lookup", arguments: { id: 1 }, status: "completed", success: false }
    expect(read(item("item/started", dynamic))[0]).toEqual({ kind: "item-opened", item: ref("item_9"), what: { kind: "command", line: 'lookup {"id":1}' } })
    expect(read(item("item/completed", dynamic))).toEqual([{ kind: "item-closed", item: ref("item_9"), outcome: { kind: "failed", why: 'Codex says `lookup {"id":1}` failed' } }])
    const search = { type: "webSearch", id: "item_10", query: "jam recipes" }
    expect(read(item("item/started", search))).toEqual([
      { kind: "item-opened", item: ref("item_10"), what: { kind: "command", line: "web_search jam recipes" } },
      { kind: "tool-input", item: ref("item_10"), input: { query: "jam recipes" } },
    ])
    expect(read(item("item/completed", search))).toEqual([{ kind: "item-closed", item: ref("item_10"), outcome: { kind: "done" } }])
    expect(read(item("item/started", { type: "imageView", id: "item_11", path: "/work/app/a.png" }))[0]).toEqual({ kind: "item-opened", item: ref("item_11"), what: { kind: "command", line: "view_image /work/app/a.png" } })
  })
})

describe("the rest of what Codex says", () => {
  test("a reasoning's second summary part starts a new paragraph, and its raw text grows it too", () => {
    expect(read({ method: "item/reasoning/summaryPartAdded", params: { itemId: "item_2", summaryIndex: 1 } })).toEqual([{ kind: "text-delta", item: ref("item_2"), text: "\n\n" }])
    expect(read({ method: "item/reasoning/textDelta", params: { itemId: "item_2", delta: "raw" } })).toEqual([{ kind: "text-delta", item: ref("item_2"), text: "raw" }])
  })

  test("a reply that starts with words says them at once", () => {
    expect(read(item("item/started", { type: "agentMessage", id: "item_3", text: "Hi" }))).toEqual([
      { kind: "item-opened", item: ref("item_3"), what: { kind: "message" } },
      { kind: "text-delta", item: ref("item_3"), text: "Hi" },
    ])
  })

  test("a turn that failed tells why in a failed message of its own; a compaction Codex could not finish says so", () => {
    expect(read({ method: "turn/completed", params: { turn: { id: "turn_6", status: "failed", error: { message: "stream disconnected" } } } })).toEqual([
      { kind: "item-opened", item: ref("turn_6"), what: { kind: "message" } },
      { kind: "text-delta", item: ref("turn_6"), text: "stream disconnected" },
      { kind: "item-closed", item: ref("turn_6"), outcome: { kind: "failed", why: "stream disconnected" } },
      { kind: "turn-ended" },
    ])
    expect(read({ method: "turn/completed", params: { turn: { id: "turn_7", status: "failed", error: null } } })[1]).toEqual({ kind: "text-delta", item: ref("turn_7"), text: TURN_FAILED })
    expect(read(item("item/completed", { type: "contextCompaction", id: "item_9", status: "failed" }))).toEqual([{ kind: "compaction-failed" }])
    expect(read({ method: "thread/compacted", params: { threadId: "thr_1" } })).toEqual([{ kind: "context-reset", summary: null }])
  })

  test("a spent usage limit refuses the turn in the program's words, in the window the last snapshot named, or in no named window without one", () => {
    expect(followed(CODEX_USAGE_EXHAUSTED_TAPE)).toEqual([
      { kind: "model-refused", refusal: { kind: "spent", window: WindowName.spelled("7_day"), resets: "2026-09-15T10:18:20.000Z", reason: "You've hit your usage limit" } },
      { kind: "turn-ended" },
    ])
    expect(read(CODEX_USAGE_EXHAUSTED_TAPE[1]!)).toEqual([
      { kind: "model-refused", refusal: { kind: "spent", window: WindowName.spelled("usage"), resets: null, reason: "You've hit your usage limit" } },
      { kind: "turn-ended" },
    ])
    expect(followed([CODEX_RATE_LIMITS_WARNING, CODEX_USAGE_EXHAUSTED_TAPE[1]!])[1]).toEqual({ kind: "model-refused", refusal: { kind: "spent", window: WindowName.spelled("5_hour"), resets: "2026-09-15T05:26:40.000Z", reason: "You've hit your usage limit" } })
  })

  test("what Tend has no event for yet, the person's own words, a plan, Codex's questions and lines that do not read are nothing", () => {
    const strangers: readonly Frame[] = [
      CODEX_RATE_LIMITS_WARNING,
      { method: "model/rerouted", params: { toModel: "gpt-5" } },
      { method: "warning", params: { message: "careful" } },
      { method: "serverRequest/resolved", params: { requestId: 7 } },
      item("item/started", { type: "userMessage", id: "item_1", content: [{ type: "text", text: "hi" }] }),
      item("item/started", { type: "plan", id: "item_12", text: "1. jam" }),
      { id: 7, method: "item/commandExecution/requestApproval", params: { command: "ls" } },
      { id: "tend-1", result: {} },
    ]
    for (const frame of strangers) expect([frame, read(frame)]).toEqual([frame, []])
    expect(translate("not json")).toEqual([])
    expect(translate("[1]")).toEqual([])
  })
})

describe("Codex's facts under the box and its usage limits", () => {
  const factsIn = (frames: readonly Frame[]) => followed(frames).filter((event) => event.kind === "facts")

  test("the recorded tape's context is the last turn's tokens without its reasoning against the model's window, then the sandbox the thread runs in, after each usage and each turn", () => {
    const facts = [{ id: "context", label: "context", value: "5.2k / 258k (2%)" }, { id: "sandbox", label: "sandbox", value: "workspaceWrite" }]
    expect(factsIn(CODEX_TAPE.slice(0, 20))).toEqual([{ kind: "facts", facts }, { kind: "facts", facts }])
    expect(factsIn(CODEX_TAPE).at(-1)).toEqual({ kind: "facts", facts: [{ id: "context", label: "context", value: "880 / 258k (0%)" }, facts[1]!] })
  })

  test("a window Codex does not name prints the tokens alone, a sandbox named as a word prints as given, and no usage and no sandbox say no facts", () => {
    const unwindowed = { method: "thread/tokenUsage/updated", params: { tokenUsage: { last: { totalTokens: 41_200, reasoningOutputTokens: 0, inputTokens: 41_000, outputTokens: 200 } } } }
    expect(factsIn([{ id: "tend-cmd-1#thread", result: { thread: { id: "thr_1" }, sandbox: "readOnly" } }, unwindowed])).toEqual([
      { kind: "facts", facts: [{ id: "context", label: "context", value: "41.2k" }, { id: "sandbox", label: "sandbox", value: "readOnly" }] },
    ])
    expect(factsIn([{ method: "turn/completed", params: { turn: { id: "turn_1", status: "completed" } } }])).toEqual([])
  })

  test("the rate limits' fuller window, short of spent, is a warning with its share used; a spent one is no warning, and none named says nothing", () => {
    expect(followed([CODEX_RATE_LIMITS_WARNING])).toEqual([{ kind: "limit-warning", window: WindowName.spelled("5_hour"), utilization: 0.87 }])
    expect(followed([CODEX_USAGE_EXHAUSTED_TAPE[0]!])).toEqual([])
    expect(followed([CODEX_TAPE.at(-2)!])).toEqual([])
  })

  test("one compaction writes one reset: the item's close and a thread/compacted after it in the same turn are one", () => {
    const compacted = { method: "thread/compacted", params: { threadId: CODEX_THREAD_ID, turnId: "turn_4" } }
    const resets = (frames: readonly Frame[]) => followed(frames).filter((event) => event.kind === "context-reset")
    expect(resets(CODEX_TAPE)).toEqual([{ kind: "context-reset", summary: null }])
    expect(resets([...CODEX_TAPE.slice(46, 49), compacted, ...CODEX_TAPE.slice(49)])).toEqual([{ kind: "context-reset", summary: null }])
    expect(resets([CODEX_TAPE[46]!, compacted, CODEX_TAPE[48]!])).toEqual([{ kind: "context-reset", summary: null }])
    expect(resets([CODEX_TAPE[46]!, compacted, CODEX_TAPE[51]!, CODEX_TAPE[46]!, compacted])).toHaveLength(2)
  })
})
