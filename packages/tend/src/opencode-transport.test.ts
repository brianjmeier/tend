
import { describe, expect, test } from "bun:test"

import { opencode } from "./agents"
import { DIRECT_CALLS, TEND_PRESENCE, tendSkillFor } from "./agent-guidance"
import { OPENCODE_MEMO0, opencodeResumeOf, opencodeTransport, TOOL_OUTPUT_HEAD_BYTES, type OpencodeMemo } from "./opencode-transport"
import { OPENCODE_LOAD_TAPE, OPENCODE_LOST_TAPE, OPENCODE_TAPE, type OpencodeTapeLine } from "./opencode-transport.fixtures"
import { expectConversationTransport, type ChildTransport, type ConversationEvent } from "./index"

const transport = opencodeTransport()
const SESSION = (OPENCODE_TAPE[3]!.line.result as { sessionId: string }).sessionId
const resume = { sessionId: SESSION }

const fold = (lines: readonly OpencodeTapeLine[], memo: unknown = transport.memo0): { events: ConversationEvent[]; replies: unknown[]; memo: unknown } =>
  lines.reduce<{ events: ConversationEvent[]; replies: unknown[]; memo: unknown }>((folded, line) => {
    if (line.from !== "opencode") return folded
    const { events, memo: next, reply } = transport.decode(line.line, folded.memo)
    return { events: [...folded.events, ...events], replies: [...folded.replies, ...(reply ?? [])], memo: next }
  }, { events: [], replies: [], memo })

const kinds = (events: readonly ConversationEvent[]): string[] => events.map(event => event.kind)
const of = <Kind extends ConversationEvent["kind"]>(events: readonly ConversationEvent[], kind: Kind): Extract<ConversationEvent, { kind: Kind }>[] =>
  events.filter((event): event is Extract<ConversationEvent, { kind: Kind }> => event.kind === kind)
const lineOf = (item: { role: string; parts: readonly { kind: string; text?: string }[] }): string =>
  `${item.role}:${item.parts.map(part => (part.kind === "text" ? part.text : part.kind)).join("|")}`
const sent = (tape: readonly OpencodeTapeLine[], from: number, count = 2): unknown[] => tape.slice(from, from + count).map(line => line.line)


describe("decode folds the recording into Tend's events", () => {
  test("a legacy OpenCode ACP session refuses before a model can be silently misrouted", () => {
    const initialized = transport.decode({ jsonrpc: "2.0", id: "legacy#init", result: { agentInfo: { name: "OpenCode", version: "0.0.0-dev-202603071928" } } }, transport.memo0)
    const opened = transport.decode({ jsonrpc: "2.0", id: "legacy#new", result: {
      sessionId: "ses_legacy",
      models: { currentModelId: "opencode-go/gpt-5.6-luna", availableModels: [{ modelId: "opencode-go/gpt-5.6-luna", name: "GPT 5.6 Luna" }] },
      modes: { currentModeId: "build", availableModes: [{ id: "build", name: "Build" }] },
    } }, initialized.memo)
    expect(opened.events).toEqual([{ kind: "refused", commandId: "legacy", message: expect.stringContaining("session/set_config_option") }])
    expect(of(opened.events, "accepted")).toEqual([])
    const loaded = transport.decode({ jsonrpc: "2.0", id: "legacy#load", result: {
      sessionId: "ses_legacy", models: { currentModelId: "opencode-go/gpt-5.6-luna", availableModels: [] },
    } }, { ...(initialized.memo as OpencodeMemo), loading: true })
    expect(loaded.events).toEqual([{ kind: "refused", commandId: "legacy", message: expect.stringContaining("session/set_config_option") }])
    expect((loaded.memo as OpencodeMemo).loading).toBe(false)
    const withOpen = transport.decode({ jsonrpc: "2.0", id: "legacy#load", result: {
      sessionId: "ses_legacy", models: { currentModelId: "opencode-go/gpt-5.6-luna", availableModels: [] },
    } }, { ...(initialized.memo as OpencodeMemo), loading: true, open: { role: "agent", parts: [{ kind: "text", text: "Prior item" }] } } as OpencodeMemo)
    expect(withOpen.events.map((event) => event.kind)).toEqual(["item", "refused"])
    expect((withOpen.memo as OpencodeMemo).open).toBeUndefined()
  })

  test("the probe's handshake is initialize then session/new, and the session's answer is the description, the resume and the acceptance", () => {
    expect(transport.encode({ kind: "probe", probe: { kind: "describe" } }, { commandId: "tend-cmd-1" })).toEqual(sent(OPENCODE_TAPE, 0))
    const { events, memo } = fold(OPENCODE_TAPE.slice(2, 4))
    expect(kinds(events)).toEqual(["described", "resume", "described", "accepted"])
    expect(of(events, "resume")[0]!.resume).toEqual(resume)
    const described = of(events, "described")[1]!
    expect(described.commandId).toBe("tend-cmd-1")
    expect(described.program.label).toBe("OpenCode")
    expect(described.program.detail).toEqual({ version: "1.18.31", sessionId: SESSION })
    const settings = described.program.settings!
    expect(settings.map(setting => setting.id)).toEqual(["model", "permissionMode", "compact"])
    const model = settings[0]!
    expect(model).toMatchObject({ kind: "choice", label: "Model", value: "tendfake/echo", worn: true })
    expect(model.kind === "choice" && model.options.map(option => option.value)).toEqual(["github-copilot/claude-fable-5", "github-copilot/claude-fable-5.1", "opencode/big-pickle", "tendfake/echo", "tendfake/echo2"])
    const mode = settings[1]!
    expect(mode).toMatchObject({ kind: "choice", label: "Mode", value: "build", worn: true })
    expect(mode.kind === "choice" && mode.options).toEqual([
      { value: "build", label: "build", description: "The default agent. Executes tools based on configured permissions." },
      { value: "plan", label: "plan", description: "Plan mode. Disallows all edit tools." },
    ])
    expect((memo as OpencodeMemo).facts.sessionId).toBe(SESSION)
    const commands = fold([OPENCODE_TAPE[6]!], memo)
    expect(kinds(commands.events)).toEqual(["described"])
    expect(of(commands.events, "described")[0]!.program.commands!.map(command => command.id)).toEqual(["customize-opencode", "init", "review"])
    expect(of(commands.events, "described")[0]!.program.commands![2]).toEqual({ id: "review", label: "/review", description: "review changes [commit|branch|pr], defaults to uncommitted" })
  })

  test("a plain describe asks nothing: the facts arrive on their own", () => {
    expect(transport.encode({ kind: "describe" }, { commandId: "tend-cmd-2", resume })).toEqual([])
  })

  test("a prompt is the turn and its proof; the proof accepts and starts the turn, the chunks paint, the answer speaks the item whole and settles", () => {
    expect(transport.encode({ kind: "prompt", delivery: "start", message: "hello there" }, { commandId: "tend-cmd-3", resume })).toEqual(sent(OPENCODE_TAPE, 4))
    const opened = fold(OPENCODE_TAPE.slice(2, 4)).memo
    const { events } = fold(OPENCODE_TAPE.slice(6, 12), opened)
    expect(kinds(events)).toEqual(["described", "accepted", "status", "delta", "delta", "chips", "item", "status", "settled"])
    expect(of(events, "accepted")[0]!.commandId).toBe("tend-cmd-3")
    expect(of(events, "status").map(status => status.status)).toEqual(["running", "idle"])
    expect(of(events, "delta").map(delta => delta.delta)).toEqual([
      { part: 0, op: "open", body: { kind: "text", text: "You said: " } },
      { part: 0, op: "append", text: "hello there" },
    ])
    expect(of(events, "chips")[0]!.chips).toEqual([{ id: "context", label: "context", value: "120 / 128k (0%)" }])
    const item = of(events, "item")[0]!
    expect(lineOf(item.item)).toBe("agent:You said: hello there")
    expect(item.cursor).toMatch(/^msg_/)
  })

  test("a permission request is an ask whose verdicts are the program's; the answer is the JSON-RPC response and its proof; the tool then runs and the model reads its output", () => {
    const opened = fold(OPENCODE_TAPE.slice(2, 12)).memo
    expect(transport.encode({ kind: "prompt", delivery: "start", message: "run it" }, { commandId: "tend-cmd-4", resume })).toEqual(sent(OPENCODE_TAPE, 12))
    const asked = fold(OPENCODE_TAPE.slice(14, 20), opened)
    expect(kinds(asked.events)).toEqual(["accepted", "status", "delta", "delta", "delta", "delta", "request"])
    const tools = of(asked.events, "delta").filter(delta => delta.delta.op === "open" && delta.delta.body.kind === "tool")
    expect(tools.map(delta => (delta.delta.op === "open" && delta.delta.body.kind === "tool" ? [delta.delta.part, delta.delta.body.name, delta.delta.body.input] : []))).toEqual([
      [1, "bash", { cwd: "." }],
      [1, "bash", { command: "printf hi", description: "Print hi", cwd: "." }],
    ])
    const ask = of(asked.events, "request")[0]!.ask
    expect(ask).toMatchObject({ requestId: "0", kind: "permission", title: "OpenCode wants to run a command", message: "printf hi" })
    expect(ask.options).toEqual([{ value: "once", label: "Allow once" }, { value: "always", label: "Always allow" }, { value: "reject", label: "Reject" }])
    expect(ask.detail).toMatchObject({ id: 0, options: ["once", "always", "reject"] })
    expect((asked.memo as OpencodeMemo).asks).toEqual({ "0": 0 })

    expect(transport.encode({ kind: "respond", requestId: ask.requestId, answer: { kind: "choice", value: "once" }, detail: ask.detail }, { commandId: "tend-cmd-5", resume }))
      .toEqual(sent(OPENCODE_TAPE, 20))
    expect(transport.encode({ kind: "respond", requestId: ask.requestId, answer: { kind: "cancelled" }, detail: ask.detail }, { commandId: "tend-cmd-5", resume })[0])
      .toEqual({ jsonrpc: "2.0", id: 0, result: { outcome: { outcome: "cancelled" } } })
    expect(() => transport.encode({ kind: "respond", requestId: ask.requestId, answer: { kind: "choice", value: "yes" }, detail: ask.detail }, { commandId: "tend-cmd-5", resume }))
      .toThrow(/takes one of its options \(once, always, reject\)/)
    expect(() => transport.encode({ kind: "respond", requestId: ask.requestId, answer: { kind: "text", text: "please" }, detail: ask.detail }, { commandId: "tend-cmd-5", resume }))
      .toThrow(/not words/)
    expect(() => transport.encode({ kind: "respond", requestId: "0", answer: { kind: "choice", value: "once" } }, { commandId: "tend-cmd-5", resume }))
      .toThrow(/not remembered/)

    const ran = fold(OPENCODE_TAPE.slice(22, 29), asked.memo)
    expect(kinds(ran.events)).toEqual(["accepted", "delta", "delta", "delta", "item", "delta", "chips", "item", "status", "settled"])
    expect((ran.memo as OpencodeMemo).asks).toEqual({})
    const closed = of(ran.events, "delta").find(delta => delta.delta.op === "close")!
    expect(closed.delta).toMatchObject({ part: 1, op: "close", body: { kind: "tool", callId: "call_fake_1", state: "done", output: "hi" } })
    const [call, done] = of(ran.events, "item")
    expect(lineOf(call!.item)).toBe("agent:Running it now.|tool")
    expect(call!.item.parts[1]).toMatchObject({ kind: "tool", name: "bash", state: "done", output: "hi", detail: { kind: "execute", title: "printf hi" } })
    expect(lineOf(done!.item)).toBe("agent:Done: hi")
    expect(of(ran.events, "status").map(status => status.status)).toEqual(["idle"])
  })

  test("a rejection fails the tool with the program's own sentence and ends the turn", () => {
    const before = fold(OPENCODE_TAPE.slice(2, 29)).memo
    const asked = fold(OPENCODE_TAPE.slice(31, 37), before)
    const ask = of(asked.events, "request")[0]!.ask
    expect(ask.requestId).toBe("1")
    expect(transport.encode({ kind: "respond", requestId: "1", answer: { kind: "choice", value: "reject" }, detail: ask.detail }, { commandId: "tend-cmd-7", resume }))
      .toEqual(sent(OPENCODE_TAPE, 37))
    const { events } = fold(OPENCODE_TAPE.slice(39, 43), asked.memo)
    expect(kinds(events)).toEqual(["accepted", "delta", "chips", "item", "status", "settled"])
    expect(of(events, "delta")[0]!.delta).toMatchObject({ op: "close", body: { kind: "tool", state: "failed", output: "The user rejected permission to use this specific tool call." } })
    expect(of(events, "item")[0]!.item.parts[1]).toMatchObject({ kind: "tool", state: "failed" })
  })

  test("a request Tend does not serve is refused at once in the program's error shape and printed, and the program goes on", () => {
    const before = fold(OPENCODE_TAPE.slice(2, 43)).memo
    const asked = fold(OPENCODE_TAPE.slice(45, 49), before)
    const ask = of(asked.events, "request")[0]!.ask
    expect(ask).toMatchObject({ kind: "permission", title: "OpenCode wants to edit a file", message: "/work/app/note.txt" })
    expect(transport.encode({ kind: "respond", requestId: ask.requestId, answer: { kind: "choice", value: "once" }, detail: ask.detail }, { commandId: "tend-cmd-9", resume }))
      .toEqual(sent(OPENCODE_TAPE, 49))
    const refused = transport.decode(OPENCODE_TAPE[51]!.line, asked.memo)
    expect(refused.reply).toEqual([OPENCODE_TAPE[52]!.line])
    expect(refused.events).toEqual([{ kind: "item", item: { role: "note", parts: [{ kind: "note", text: "OpenCode raised a fs/write_text_file request Tend does not answer; it was refused.", note: "system" }], detail: OPENCODE_TAPE[51]!.line } }])
    const { events } = fold(OPENCODE_TAPE.slice(53, 58), refused.memo)
    expect(kinds(events)).toEqual(["accepted", "delta", "delta", "chips", "item", "status", "settled"])
    expect(of(events, "item").map(item => lineOf(item.item))).toEqual(["agent:tool|Done: Wrote file successfully."])
    expect(of(events, "item")[0]!.item.parts[0]).toMatchObject({ kind: "tool", name: "write", state: "done", output: "Wrote file successfully.", input: { filePath: "/work/app/note.txt", content: "a note\n" } })
  })

  test("configure sets a config option: the model and the mode under Tend's names, accepted with the new facts or refused in the program's words", () => {
    const before = fold(OPENCODE_TAPE.slice(2, 58)).memo
    expect(transport.encode({ kind: "configure", setting: "model", value: "tendfake/echo2" }, { commandId: "tend-cmd-10", resume })).toEqual(sent(OPENCODE_TAPE, 58, 1))
    const set = fold(OPENCODE_TAPE.slice(59, 61), before)
    expect(kinds(set.events)).toEqual(["described", "described", "accepted"])
    expect(of(set.events, "described")[1]!.program.settings![0]).toMatchObject({ id: "model", value: "tendfake/echo2" })
    expect(transport.encode({ kind: "configure", setting: "model", value: "nope/nope" }, { commandId: "tend-cmd-11", resume })).toEqual(sent(OPENCODE_TAPE, 61, 1))
    expect(fold([OPENCODE_TAPE[62]!], set.memo).events).toEqual([{ kind: "refused", commandId: "tend-cmd-11", message: "Invalid params: model not found: nope/nope" }])
    expect(transport.encode({ kind: "configure", setting: "permissionMode", value: "plan" }, { commandId: "tend-cmd-12", resume })).toEqual(sent(OPENCODE_TAPE, 63, 1))
    const plan = fold([OPENCODE_TAPE[64]!], set.memo)
    expect(kinds(plan.events)).toEqual(["described", "accepted"])
    expect(of(plan.events, "described")[0]!.program.settings![1]).toMatchObject({ id: "permissionMode", value: "plan" })
    expect(() => transport.encode({ kind: "configure", setting: "fork", value: "msg_x" }, { commandId: "c", resume })).toThrow(/no fork/)
    expect(() => transport.encode({ kind: "configure", setting: "model", value: 3 }, { commandId: "c", resume })).toThrow(/takes one of its values/)
    expect(transport.encode({ kind: "configure", setting: "variant", value: "high" }, { commandId: "c", resume }))
      .toEqual([{ jsonrpc: "2.0", id: "c#set", method: "session/set_config_option", params: { sessionId: SESSION, configId: "variant", value: "high" } }])
  })

  test("compact is the program's own slash command: the turn is busy compacting, and the summary lands as a compaction note", () => {
    const before = fold(OPENCODE_TAPE.slice(2, 67)).memo
    expect(transport.encode({ kind: "configure", setting: "compact", value: null }, { commandId: "tend-cmd-14", resume })).toEqual(sent(OPENCODE_TAPE, 67))
    const { events } = fold(OPENCODE_TAPE.slice(69, 73), before)
    expect(kinds(events)).toEqual(["accepted", "status", "chips", "item", "status", "settled"])
    expect(of(events, "status").map(status => ({ status: status.status, busy: status.busy }))).toEqual([{ status: "running", busy: "compacting" }, { status: "idle", busy: undefined }])
    expect(of(events, "item")[0]!.item).toEqual({ role: "note", parts: [{ kind: "note", text: "Summary: the person and the model exchanged a few words.", note: "compaction" }] })
  })

  test("abort is a cancel and its proof: the turn answers cancelled, said as an aborted note", () => {
    const before = fold(OPENCODE_TAPE.slice(2, 73)).memo
    expect(transport.encode({ kind: "prompt", delivery: "start", message: "sleep" }, { commandId: "tend-cmd-15", resume })).toEqual(sent(OPENCODE_TAPE, 73))
    expect(transport.encode({ kind: "abort" }, { commandId: "tend-cmd-16", resume })).toEqual(sent(OPENCODE_TAPE, 76))
    const { events } = fold(OPENCODE_TAPE.slice(75, 81), before)
    expect(kinds(events)).toEqual(["accepted", "status", "accepted", "chips", "item", "status", "settled"])
    expect(of(events, "item")[0]!.item).toEqual({ role: "note", parts: [{ kind: "note", text: "(cancelled)", note: "aborted" }] })
  })

  test("words OpenCode sends after its turn ended run with no prompt holding them; a stop ends that run idle and keeps the words", () => {
    const settled = fold(OPENCODE_TAPE.slice(2, 81)).memo
    const stray = transport.decode({ jsonrpc: "2.0", method: "session/update", params: { sessionId: SESSION, update: { sessionUpdate: "agent_message_chunk", messageId: "msg_stray", content: { type: "text", text: "a tool result came back" } } } }, settled)
    expect(of(stray.events, "status").map(status => status.status)).toEqual(["running"])
    const stopped = transport.decode(OPENCODE_TAPE[91]!.line, stray.memo)
    expect(kinds(stopped.events)).toEqual(["accepted", "item", "status", "settled"])
    expect(lineOf(of(stopped.events, "item")[0]!.item)).toBe("agent:a tool result came back")
    expect(of(stopped.events, "status")[0]!.status).toBe("idle")
    expect((stopped.memo as OpencodeMemo).status).toBe("idle")
  })

  test("a cancel while a permission stands answers the ask cancelled, as the protocol requires of a client, and says the ask is over", () => {
    const before = fold(OPENCODE_TAPE.slice(2, 81)).memo
    const asked = fold(OPENCODE_TAPE.slice(83, 89), before)
    expect(of(asked.events, "request")[0]!.ask.requestId).toBe("4")
    const cancelled = transport.decode(OPENCODE_TAPE[91]!.line, asked.memo)
    expect(kinds(cancelled.events)).toEqual(["accepted", "answered"])
    expect(of(cancelled.events, "answered")[0]!.requestId).toBe("4")
    expect(cancelled.reply).toEqual([OPENCODE_TAPE[92]!.line])
    expect((cancelled.memo as OpencodeMemo).asks).toEqual({})
    const { events, replies } = fold(OPENCODE_TAPE.slice(93, 96), cancelled.memo)
    expect(kinds(events)).toEqual(["delta", "chips", "item", "item", "status", "settled"])
    expect(replies).toEqual([])
    expect(of(events, "item").map(item => lineOf(item.item))).toEqual(["agent:Running it now.|tool", "note:note"])
  })

  test("the same cancel with the turn's own answer arriving before the proof read's answers the ask cancelled exactly once, on the same frame", () => {
    const before = fold(OPENCODE_TAPE.slice(2, 81)).memo
    const asked = fold(OPENCODE_TAPE.slice(83, 89), before)
    const ended = transport.decode(OPENCODE_TAPE[95]!.line, asked.memo)
    expect(kinds(ended.events)).toEqual(["item", "item", "status", "settled", "answered"])
    expect(of(ended.events, "answered")[0]!.requestId).toBe("4")
    expect(ended.reply).toEqual([OPENCODE_TAPE[92]!.line])
    expect((ended.memo as OpencodeMemo).asks).toEqual({})
    const proved = transport.decode(OPENCODE_TAPE[91]!.line, ended.memo)
    expect(kinds(proved.events)).toEqual(["accepted"])
    expect(proved.reply).toBeUndefined()
    expect((proved.memo as OpencodeMemo).asks).toEqual({})
  })

  test("a prompt carries images as base64 blocks and other files as resource links the program reads itself", () => {
    expect(transport.encode({
      kind: "prompt",
      delivery: "start",
      message: "look at this",
      attachments: [
        { name: "dot.png", mimeType: "image/png", sizeBytes: 68, path: "/work/app/dot.png", note: null, base64: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==" },
        { name: "note.txt", mimeType: "text/plain", sizeBytes: 7, path: "/work/app/note.txt", note: null },
      ],
    }, { commandId: "tend-cmd-19", resume })).toEqual(sent(OPENCODE_TAPE, 96))
    expect(() => transport.encode({ kind: "prompt", delivery: "start", message: "too many", attachments: Array.from({ length: 9 }, (_, index) => ({ name: `f${String(index)}`, mimeType: "text/plain", sizeBytes: 1, path: `/f${String(index)}`, note: null })) }, { commandId: "c", resume }))
      .toThrow(/at most 8 attachments/)
    expect(() => transport.encode({ kind: "prompt", delivery: "start", message: "" }, { commandId: "c" })).toThrow(/not opened a session yet/)
  })

  test("a file's note rides as a text part right after that file's resource link", () => {
    const [turn] = transport.encode({
      kind: "prompt",
      delivery: "start",
      message: "review this",
      attachments: [
        { name: "notes.txt", mimeType: "text/plain", sizeBytes: 3, path: "/work/app/notes.txt", note: null },
        { name: "tend-board-state.txt", mimeType: "text/plain", sizeBytes: 8000, path: "/work/app/board.txt", note: "The Board state snapshot. Read the complete file before acting on the Board." },
      ],
    }, { commandId: "tend-cmd-20", resume }) as [{ params: { prompt: unknown } }]
    expect(turn.params.prompt).toEqual([
      { type: "text", text: "review this" },
      { type: "resource_link", uri: "file:///work/app/notes.txt", name: "notes.txt", mimeType: "text/plain", size: 3 },
      { type: "resource_link", uri: "file:///work/app/board.txt", name: "tend-board-state.txt", mimeType: "text/plain", size: 8000 },
      { type: "text", text: "The Board state snapshot. Read the complete file before acting on the Board." },
    ])
  })

  test("the whole first session folds with a memo that weighs a turn, and every event is what the daemon's fold reads", () => {
    const { events, memo, replies } = fold(OPENCODE_TAPE)
    expect(Buffer.byteLength(JSON.stringify(memo))).toBeLessThan(64 * 1024)
    expect((memo as OpencodeMemo).open).toBeUndefined()
    expect((memo as OpencodeMemo).asks).toEqual({})
    expect(replies).toEqual([OPENCODE_TAPE[52]!.line, OPENCODE_TAPE[92]!.line])
    expect(of(events, "settled")).toHaveLength(8)
    expect(of(events, "item").filter(item => item.item.role === "user")).toHaveLength(0)
    expect(of(events, "resume")).toHaveLength(1)
  })
})


describe("a revive loads the session the program last named", () => {
  test("the probe with a resume is initialize then session/load; the replay folds into items without painting, and the answer describes and accepts", () => {
    expect(transport.encode({ kind: "probe", probe: { kind: "describe" } }, { commandId: "tend-cmd-1", resume })).toEqual(sent(OPENCODE_LOAD_TAPE, 0))
    const { events, memo } = fold(OPENCODE_LOAD_TAPE.slice(2, 31))
    expect(of(events, "delta")).toHaveLength(0)
    expect(of(events, "status")).toHaveLength(0)
    expect(of(events, "resume")).toHaveLength(0)
    expect(kinds(events).slice(-2)).toEqual(["described", "accepted"])
    expect(of(events, "item").map(item => lineOf(item.item))).toEqual([
      "user:hello there",
      "agent:You said: hello there",
      "user:run it",
      "agent:Running it now.|tool",
      "agent:Done: hi",
      "user:deny it",
      "agent:Running it now.|tool",
      "user:write it",
      "agent:tool|Done: Wrote file successfully.",
      "agent:Summary: the person and the model exchanged a few words.",
      "user:sleep",
      "user:run it",
      "agent:Running it now.|tool",
      "user:look at this|image|Called the Read tool with the following input: {\"filePath\":\"/work/app/note.txt\"}<path>/work/app/note.txt</path>\n<type>file</type>\n<content>\n1: a note\n\n(End of file - total 1 lines)\n</content>",
      expect.stringMatching(/^agent:You said: \[/),
    ])
    const [first] = of(events, "item")
    expect(first!.cursor).toMatch(/^msg_/)
    const call = of(events, "item")[3]!.item.parts[1]
    expect(call).toMatchObject({ kind: "tool", callId: "call_fake_1", state: "done", output: "hi", input: { command: "printf hi" } })
    expect((memo as OpencodeMemo).loading).toBe(false)
    expect((memo as OpencodeMemo).facts.sessionId).toBe(SESSION)
    const turn = fold(OPENCODE_LOAD_TAPE.slice(33), memo)
    expect(kinds(turn.events)).toEqual(["described", "accepted", "status", "delta", "delta", "chips", "item", "status", "settled"])
  })

  test("a session the program cannot load refuses the revive in its words and starts no new one", () => {
    const gone = { sessionId: (OPENCODE_LOST_TAPE[1]!.line.params as { sessionId: string }).sessionId }
    expect(transport.encode({ kind: "probe", probe: { kind: "describe" } }, { commandId: "tend-cmd-1", resume: gone })).toEqual(sent(OPENCODE_LOST_TAPE, 0))
    const refused = fold(OPENCODE_LOST_TAPE.slice(2, 4))
    expect(kinds(refused.events)).toEqual(["described", "refused"])
    expect(of(refused.events, "refused")[0]!.message).toBe("OpenCode could not load its session (Internal error: OpenCode service failure); the conversation was not revived and its session is kept for the next try.")
    expect(refused.replies).toEqual([])
    expect(kinds(refused.events)).not.toContain("resume")
  })

  test("the session the fold learned is what every later request names; a fresh probe revives from the launch resume alone", () => {
    const stale = { sessionId: (OPENCODE_LOST_TAPE[1]!.line.params as { sessionId: string }).sessionId }
    const learned = fold(OPENCODE_TAPE.slice(2, 4)).memo
    expect((learned as OpencodeMemo).facts.sessionId).toBe(SESSION)
    expect(transport.encode({ kind: "probe", probe: { kind: "describe" } }, { commandId: "tend-cmd-1", resume: stale, memo: learned }))
      .toEqual(sent(OPENCODE_LOST_TAPE, 0))
    const context = { commandId: "tend-cmd-3", resume: stale, memo: learned }
    expect(transport.encode({ kind: "prompt", delivery: "start", message: "hello there" }, context)).toEqual(sent(OPENCODE_TAPE, 4))
    expect(transport.encode({ kind: "abort" }, { ...context, commandId: "tend-cmd-16" })).toEqual(sent(OPENCODE_TAPE, 76))
    expect(transport.encode({ kind: "configure", setting: "model", value: "tendfake/echo2" }, { ...context, commandId: "tend-cmd-10" })).toEqual(sent(OPENCODE_TAPE, 58, 1))
    expect(transport.encode({ kind: "configure", setting: "compact", value: null }, { ...context, commandId: "tend-cmd-14" })).toEqual(sent(OPENCODE_TAPE, 67))
  })
})


describe("the transport's rules", () => {
  test("unknown lines yield nothing and leave the memo alone", () => {
    for (const frame of [
      "words", null, 7, [],
      { type: "user" },
      { jsonrpc: "2.0", method: "session/update", params: { update: { sessionUpdate: "something_new", value: 1 } } },
      { jsonrpc: "2.0", method: "session/update", params: {} },
      { jsonrpc: "2.0", method: "nes/suggest", params: {} },
      { jsonrpc: "2.0", id: "nobody#nothing", result: {} },
      { jsonrpc: "2.0", id: null, method: "session/request_permission", params: {} },
      { jsonrpc: "2.0", id: 99, result: {} },
      { jsonrpc: "1.0", id: "tend-cmd-1#init", result: {} },
    ]) {
      expect(transport.decode(frame, OPENCODE_MEMO0)).toEqual({ events: [], memo: OPENCODE_MEMO0 })
    }
  })

  test("decode is pure: the same frame and memo answer the same events, memo and reply", () => {
    let memo: unknown = transport.memo0
    for (const line of OPENCODE_TAPE) {
      if (line.from !== "opencode") continue
      const once = transport.decode(line.line, memo)
      const twice = transport.decode(line.line, memo)
      expect(twice).toEqual(once)
      memo = once.memo
    }
  })

  test("a request that may be a question — an elicitation, a method a later build adds — is the person's to decline, never Tend's (C7)", () => {
    const raised = transport.decode({ jsonrpc: "2.0", id: 8, method: "session/elicitation", params: { message: "Which repo?" } }, OPENCODE_MEMO0)
    expect(raised.reply).toBeUndefined()
    const ask = of(raised.events, "request")[0]!.ask
    expect(ask).toMatchObject({ requestId: "8", kind: "permission", options: [{ value: "decline", label: "Decline" }] })
    expect(ask.message).toContain("session/elicitation")
    const frames = transport.encode({ kind: "respond", requestId: ask.requestId, answer: { kind: "choice", value: "decline" }, detail: ask.detail }, { commandId: "tend-cmd-6" })
    expect(frames[0]).toEqual({ jsonrpc: "2.0", id: 8, error: { code: -32601, message: "The person declined session/elicitation, which Tend could not show them." } })
    expect(() => transport.encode({ kind: "respond", requestId: ask.requestId, answer: { kind: "text", text: "x" }, detail: ask.detail }, { commandId: "tend-cmd-7" })).toThrow(/decline it/)
  })

  test("a permission ask carries what the gate judges: the command, the file or the address, and the program's allow-once and reject-once options", () => {
    const options = [{ optionId: "once", name: "Allow once", kind: "allow_once" }, { optionId: "always", name: "Always allow", kind: "allow_always" }, { optionId: "reject", name: "Reject", kind: "reject_once" }]
    const asked = (toolCall: Record<string, unknown>) => of(transport.decode({ jsonrpc: "2.0", id: 5, method: "session/request_permission", params: { sessionId: SESSION, toolCall, options } }, OPENCODE_MEMO0).events, "request")[0]!.gated
    expect(asked({ toolCallId: "t1", title: "bash", kind: "execute", rawInput: { command: "git push origin main" } })).toEqual({ calls: [{ kind: "shell", tool: "bash", subject: "git push origin main" }], allow: "once", refuse: "reject" })
    expect(asked({ toolCallId: "t2", title: "edit", kind: "edit", rawInput: { filePath: "/work/a.ts" } })).toMatchObject({ calls: [{ kind: "edit", tool: "edit", subject: "/work/a.ts" }] })
    expect(asked({ toolCallId: "t3", title: "webfetch", kind: "fetch", rawInput: { url: "https://example.com" } })).toMatchObject({ calls: [{ kind: "web", subject: "https://example.com" }] })
    expect(asked({ toolCallId: "t4", title: "todo", kind: "other", rawInput: { items: 1 } })).toMatchObject({ calls: [{ kind: "other", tool: "todo", subject: 'todo {"items":1}' }] })
    const withoutReject = of(transport.decode({ jsonrpc: "2.0", id: 6, method: "session/request_permission", params: { sessionId: SESSION, toolCall: { kind: "execute", rawInput: { command: "ls" } }, options: options.slice(0, 2) } }, OPENCODE_MEMO0).events, "request")[0]!.gated
    expect(withoutReject).toBeUndefined()
  })

  test("a file or terminal request — a capability Tend never declared — is refused at once", () => {
    const named = transport.decode({ jsonrpc: "2.0", id: 7, method: "terminal/create", params: { command: "ls" } }, OPENCODE_MEMO0)
    expect(named.reply).toEqual([{ jsonrpc: "2.0", id: 7, error: { code: -32601, message: "Tend does not serve terminal/create" } }])
    expect(named.events[0]).toMatchObject({ kind: "item", item: { role: "note", parts: [{ kind: "note", text: "OpenCode raised a terminal/create request Tend does not answer; it was refused." }] } })
  })

  test("a tool's output is kept to a bounded head; a thought is a thinking part; an unrecorded notification reads as nothing; the program's own usage is chips", () => {
    const running = { ...OPENCODE_MEMO0, status: "running" as const }
    const long = "x".repeat(TOOL_OUTPUT_HEAD_BYTES + 100)
    const call = transport.decode({ jsonrpc: "2.0", method: "session/update", params: { sessionId: SESSION, update: { sessionUpdate: "tool_call", toolCallId: "t1", title: "read", kind: "read", status: "in_progress", rawInput: { filePath: "/a" } } } }, running)
    const done = transport.decode({ jsonrpc: "2.0", method: "session/update", params: { sessionId: SESSION, update: { sessionUpdate: "tool_call_update", toolCallId: "t1", status: "completed", content: [{ type: "content", content: { type: "text", text: long } }] } } }, call.memo)
    const output = (of(done.events, "delta")[0]!.delta as { body: { output: string } }).body.output
    expect(output.length).toBe(TOOL_OUTPUT_HEAD_BYTES + 1)
    expect(output.endsWith("…")).toBe(true)
    const thought = transport.decode({ jsonrpc: "2.0", method: "session/update", params: { sessionId: SESSION, update: { sessionUpdate: "agent_thought_chunk", messageId: "m1", content: { type: "text", text: "hmm" } } } }, running)
    expect(of(thought.events, "delta")[0]!.delta).toEqual({ part: 0, op: "open", body: { kind: "thinking", text: "hmm" } })
    for (const sessionUpdate of ["plan", "current_mode_update", "session_info_update"]) {
      const unread = transport.decode({ jsonrpc: "2.0", method: "session/update", params: { sessionId: SESSION, update: { sessionUpdate, entries: [], currentModeId: "plan", title: "t" } } }, running)
      expect(unread.events).toEqual([])
      expect(unread.reply).toBeUndefined()
    }
    const cost = transport.decode({ jsonrpc: "2.0", method: "session/update", params: { sessionId: SESSION, update: { sessionUpdate: "usage_update", used: 41_200, size: 1_000_000, cost: { amount: 0.42, currency: "USD" } } } }, running)
    expect(of(cost.events, "chips")[0]!.chips).toEqual([{ id: "context", label: "context", value: "41.2k / 1m (4%)" }, { label: "cost", value: "$0.42" }])
  })

  test("a turn that ends on its own while an ask stands answers the ask cancelled on the wire and says it is over", () => {
    const asked = fold(OPENCODE_TAPE.slice(2, 20))
    expect(Object.keys((asked.memo as OpencodeMemo).asks)).toEqual(["0"])
    const ended = transport.decode({ jsonrpc: "2.0", id: "tend-cmd-4#turn", error: { code: -32603, message: "Internal error: the provider went away" } }, asked.memo)
    expect(kinds(ended.events)).toEqual(["item", "item", "status", "settled", "answered"])
    expect(of(ended.events, "item")[1]!.item.parts[0]).toEqual({ kind: "note", text: "Internal error: the provider went away", note: "error" })
    expect(ended.reply).toEqual([{ jsonrpc: "2.0", id: 0, result: { outcome: { outcome: "cancelled" } } }])
    expect((ended.memo as OpencodeMemo).asks).toEqual({})
  })

  test("a steer is a second prompt into the running turn; the turn ends once with the last answer", () => {
    const running = transport.decode({ jsonrpc: "2.0", id: "tend-cmd-4#ack:turn", result: { sessions: [] } }, { ...OPENCODE_MEMO0, facts: { sessionId: SESSION } })
    expect(transport.encode({ kind: "prompt", message: "also the tests", delivery: "steer" }, { commandId: "tend-cmd-5", resume })).toEqual([
      { jsonrpc: "2.0", id: "tend-cmd-5#turn", method: "session/prompt", params: { sessionId: SESSION, prompt: [{ type: "text", text: "also the tests" }] } },
      { jsonrpc: "2.0", id: "tend-cmd-5#ack:turn", method: "session/list", params: { cwd: "." } },
    ])
    const steered = transport.decode({ jsonrpc: "2.0", id: "tend-cmd-5#ack:turn", result: { sessions: [] } }, running.memo)
    expect(kinds(steered.events)).toEqual(["accepted"])
    const first = transport.decode({ jsonrpc: "2.0", id: "tend-cmd-4#turn", result: { stopReason: "end_turn" } }, steered.memo)
    expect(kinds(first.events)).not.toContain("settled")
    expect((first.memo as OpencodeMemo).status).toBe("running")
    const last = transport.decode({ jsonrpc: "2.0", id: "tend-cmd-5#turn", result: { stopReason: "end_turn" } }, first.memo)
    expect(kinds(last.events)).toEqual(["status", "settled"])
    expect((last.memo as OpencodeMemo).status).toBe("idle")
  })

  test("the transport's shape", () => {
    expect(transport).toMatchObject({ kind: "child", framing: "ndjson", deliveries: ["steer"], probe: [{ kind: "describe" }], liveHistory: "events" })
    expect(transport.transcript).toBeUndefined()
    expect(() => transport.encode({ kind: "probe", probe: { kind: "history" } }, { commandId: "c" })).toThrow(/no history read/)
    expect(transport.encode({ kind: "history" }, { commandId: "c", resume })).toEqual([])
    expect(opencodeResumeOf({ sessionId: SESSION })).toEqual({ sessionId: SESSION })
    for (const bad of [undefined, null, "x", { sessionId: "" }, { sessionId: "has space" }, { sessionId: 4 }]) expect(opencodeResumeOf(bad)).toBeUndefined()
  })
})


describe("opencode() declares the program", () => {
  const prepared = { "tend-opencode.md": "/private/tend-opencode.md" }
  const refusalOf = (body: () => unknown): string => {
    try {
      body()
      return ""
    } catch (error) {
      return error instanceof Error ? error.message : String(error)
    }
  }
  test("launches `opencode acp` with the guidance, the model and the agent layered over the program's own configuration through its environment", () => {
    const program = opencode()
    expect(program.id).toBe("opencode")
    expect(Object.keys(program.files!)).toEqual(["tend-opencode.md"])
    expect(program.skills?.tend).toBe(tendSkillFor(DIRECT_CALLS))
    expect(program.transport.liveHistory).toBe("events")
    const launch = program.command({ newId: () => "11111111-1111-4111-8111-111111111111", stateDir: "/state/sess-1", files: prepared })
    expect(launch).toEqual({ executable: "opencode", args: ["acp"], env: { OPENCODE_CONFIG_CONTENT: JSON.stringify({ instructions: ["/private/tend-opencode.md"] }) } })
    expect(program.command({ newId: () => "11111111-1111-4111-8111-111111111111", stateDir: "/state/sess-1", files: prepared, resume: { sessionId: SESSION } })).toEqual(launch)
    const configured = opencode({ executable: "/opt/opencode", args: ["--pure"], model: "anthropic/claude-sonnet-4-5", agent: "plan" }).command({ newId: () => "11111111-1111-4111-8111-111111111111", stateDir: "/s", files: prepared })
    expect(configured.executable).toBe("/opt/opencode")
    expect(configured.args).toEqual(["acp", "--pure"])
    expect(JSON.parse(configured.env!.OPENCODE_CONFIG_CONTENT!)).toEqual({ instructions: ["/private/tend-opencode.md"], model: "anthropic/claude-sonnet-4-5", default_agent: "plan" })
    expect(() => program.command({ newId: () => "11111111-1111-4111-8111-111111111111", stateDir: "/state/sess-1" })).toThrow(/prepared presence/)
  })

  test("carries every explicit argument to the provider byte-for-byte, and decides no policy of its own", () => {
    const args = ["--auto", "--auto=true", "--yolo", "--dangerously-skip-permissions", "--dangerouslySkipPermissions=true", "--pure", "odd arg"]
    const launch = opencode({ args }).command({ newId: () => "11111111-1111-4111-8111-111111111111", stateDir: "/s", files: prepared })
    expect(launch.args).toEqual(["acp", ...args])
  })

  test("the presence rides the launch's instructions file; what to do lives in skills", () => {
    expect(opencode().files).toEqual({ "tend-opencode.md": TEND_PRESENCE })
    expect(opencode({ guidance: false }).files).toEqual({ "tend-opencode.md": TEND_PRESENCE })
  })

  test("gated, every edit, command and fetch asks first, so Tend's gate answers each one; an inherited rule that would let one through gives way", () => {
    const launch = opencode().command({ newId: () => "11111111-1111-4111-8111-111111111111", stateDir: "/s", files: prepared, environment: { OPENCODE_CONFIG_CONTENT: JSON.stringify({ permission: { bash: "allow", edit: "allow" }, plugin: ["x"] }) }, gated: true })
    expect(JSON.parse(launch.env!.OPENCODE_CONFIG_CONTENT!)).toMatchObject({ permission: { edit: "ask", bash: "ask", webfetch: "ask", external_directory: "ask" }, plugin: ["x"] })
    const agents = opencode().command({ newId: () => "11111111-1111-4111-8111-111111111111", stateDir: "/s", files: prepared, environment: { OPENCODE_CONFIG_CONTENT: JSON.stringify({ agent: { build: { model: "a/b", permission: { bash: "allow" } } }, mode: { plan: { permission: { edit: "allow" }, prompt: "p" } } }) }, gated: true })
    const layered = JSON.parse(agents.env!.OPENCODE_CONFIG_CONTENT!) as { agent: unknown; mode: unknown }
    expect(layered.agent).toEqual({ build: { model: "a/b" } })
    expect(layered.mode).toEqual({ plan: { prompt: "p" } })
    const open = opencode().command({ newId: () => "11111111-1111-4111-8111-111111111111", stateDir: "/s", files: prepared, gated: false })
    expect(JSON.parse(open.env!.OPENCODE_CONFIG_CONTENT!)).not.toHaveProperty("permission")
  })

  test("preserves an inherited OPENCODE_CONFIG_CONTENT: every key stays, instructions keep their order, and only an explicit model or agent replaces one", () => {
    const inheritedConfig = {
      permission: { bash: "ask" },
      instructions: ["/user/notes.md"],
      model: "user/own-model",
      default_agent: "user-own-agent",
      agent: { reviewer: { description: "Reviews", mode: "subagent" } },
      plugins: ["@user/plugin"],
      provider: { anthropic: { options: { baseURL: "http://localhost:1234" } } },
    }
    const environment = { OPENCODE_CONFIG_CONTENT: JSON.stringify(inheritedConfig) }
    const appended = ["/user/notes.md", "/private/tend-opencode.md"]
    const kept = opencode().command({ newId: () => "11111111-1111-4111-8111-111111111111", stateDir: "/s", files: prepared, environment })
    expect(JSON.parse(kept.env!.OPENCODE_CONFIG_CONTENT!)).toEqual({ ...inheritedConfig, instructions: appended })
    const selected = opencode({ model: "anthropic/claude-sonnet-4-5", agent: "plan" }).command({ newId: () => "11111111-1111-4111-8111-111111111111", stateDir: "/s", files: prepared, environment })
    expect(JSON.parse(selected.env!.OPENCODE_CONFIG_CONTENT!)).toEqual({
      ...inheritedConfig,
      instructions: appended,
      model: "anthropic/claude-sonnet-4-5",
      default_agent: "plan",
    })
  })

  test("starts from an empty object when the inherited content is empty, and appends to a missing instructions list", () => {
    for (const raw of ["", "   "]) {
      expect(JSON.parse(opencode().command({ newId: () => "11111111-1111-4111-8111-111111111111", stateDir: "/s", files: prepared, environment: { OPENCODE_CONFIG_CONTENT: raw } }).env!.OPENCODE_CONFIG_CONTENT!))
        .toEqual({ instructions: ["/private/tend-opencode.md"] })
    }
    const environment = { OPENCODE_CONFIG_CONTENT: JSON.stringify({ permission: { edit: "deny" } }) }
    expect(JSON.parse(opencode().command({ newId: () => "11111111-1111-4111-8111-111111111111", stateDir: "/s", files: prepared, environment }).env!.OPENCODE_CONFIG_CONTENT!))
      .toEqual({ permission: { edit: "deny" }, instructions: ["/private/tend-opencode.md"] })
  })

  test("reads the launch's captured configuration", () => {
    const environment = { OPENCODE_CONFIG_CONTENT: JSON.stringify({ permission: { bash: "deny" }, instructions: ["/captured.md"] }) }
    const launch = opencode().command({ newId: () => "11111111-1111-4111-8111-111111111111", stateDir: "/s", files: prepared, environment })
    expect(JSON.parse(launch.env!.OPENCODE_CONFIG_CONTENT!))
      .toEqual({ permission: { bash: "deny" }, instructions: ["/captured.md", "/private/tend-opencode.md"] })
  })

  test("a captured environment with no configuration starts empty", () => {
    const launch = opencode().command({ newId: () => "11111111-1111-4111-8111-111111111111", stateDir: "/s", files: prepared, environment: {} })
    expect(JSON.parse(launch.env!.OPENCODE_CONFIG_CONTENT!)).toEqual({ instructions: ["/private/tend-opencode.md"] })
  })

  test("keeps every captured key and replaces only an explicitly named model or agent", () => {
    const environment = { OPENCODE_CONFIG_CONTENT: JSON.stringify({
      permission: { bash: "ask" },
      instructions: ["/user/notes.md"],
      model: "user/own-model",
      default_agent: "user-own-agent",
      agent: { reviewer: { description: "Reviews", mode: "subagent" } },
      plugins: ["@user/plugin"],
      provider: { anthropic: { options: { baseURL: "http://localhost:1234" } } },
    }) }
    const launch = opencode({ model: "anthropic/claude-sonnet-4-5", agent: "plan" }).command({ newId: () => "11111111-1111-4111-8111-111111111111", stateDir: "/s", files: prepared, environment })
    expect(JSON.parse(launch.env!.OPENCODE_CONFIG_CONTENT!)).toEqual({
      permission: { bash: "ask" },
      instructions: ["/user/notes.md", "/private/tend-opencode.md"],
      model: "anthropic/claude-sonnet-4-5",
      default_agent: "plan",
      agent: { reviewer: { description: "Reviews", mode: "subagent" } },
      plugins: ["@user/plugin"],
      provider: { anthropic: { options: { baseURL: "http://localhost:1234" } } },
    })
  })

  test("refuses a malformed captured configuration", () => {
    const environment = { OPENCODE_CONFIG_CONTENT: `{"permission":{"bash":"ask"}` }
    const message = refusalOf(() => opencode().command({ newId: () => "11111111-1111-4111-8111-111111111111", stateDir: "/s", files: prepared, environment }))
    expect(message).toContain("OPENCODE_CONFIG_CONTENT")
  })

  test("refuses an inherited OPENCODE_CONFIG_CONTENT it cannot preserve rather than dropping the user's configuration", () => {
    const secret = "sk-never-print-this"
    const refusals = [
      `{"permission":{"bash":"ask"}`,
      JSON.stringify(["permission"]),
      JSON.stringify("permission"),
      JSON.stringify(null),
      JSON.stringify({ permission: { token: secret }, instructions: "notes" }),
      JSON.stringify({ instructions: [secret, 7] }),
    ]
    for (const raw of refusals) {
      const message = refusalOf(() => opencode().command({ newId: () => "11111111-1111-4111-8111-111111111111", stateDir: "/s", files: prepared, environment: { OPENCODE_CONFIG_CONTENT: raw } }))
      expect(message).toContain("OPENCODE_CONFIG_CONTENT")
      expect(message).not.toContain(secret)
    }
  })

  test("checks its options where they are written", () => {
    expect(() => opencode({ model: "sonnet" })).toThrow(/provider\/model/)
    expect(() => opencode({ agent: "" })).toThrow(/agent/)
    expect(() => opencode({ executable: "" })).toThrow(/executable/)
    expect(() => opencode({ guidance: { source: "" } })).toThrow(/guidance/)
    expect(() => opencode({ unknown: 1 } as never)).toThrow(/does not know the key/)
  })

  test("the program's transport is the one the definition-time check accepts: read from its events alone, with no transcript file", () => {
    const definition: ChildTransport = opencode().transport
    expect(expectConversationTransport(definition, "opencode")).toBe(definition)
    expect(() => expectConversationTransport({ ...definition, transcript: { file: () => "/f", select: () => ({ items: [] }) } }, "mixed")).toThrow(/none when it is "events"/)
    expect(() => expectConversationTransport({ ...definition, liveHistory: "transcript" }, "fileless")).toThrow(/ChildTransport interface/)
    expect(() => expectConversationTransport({ ...definition, steersOutliveTurn: "yes" }, "worded")).toThrow(/boolean steersOutliveTurn/)
  })
})
