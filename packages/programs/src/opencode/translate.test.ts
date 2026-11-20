import { describe, expect, test } from "bun:test"

import { itemRef, type ProgramEvent } from "../index"
import { TAPE } from "./fixtures"
import { DECLINED, following, translate } from "./translate"

const OPENED = "ses_11110000000000tendfixture1"

const update = (change: Record<string, unknown>): string => JSON.stringify({ jsonrpc: "2.0", method: "session/update", params: { sessionId: OPENED, update: change } })

const MESSAGE = itemRef("msg_0aacc952c001XDoO0QYo1LLV4h.message")
const BASH = itemRef("call_fake_1")
const WRITE = itemRef("call_fake_w")

describe("each line OpenCode writes, read alone", () => {
  test("the reply's words open their message, named by OpenCode's message, and grow by each chunk as it is written", () => {
    expect(translate(TAPE.said)).toEqual([{ kind: "item-opened", item: MESSAGE, what: { kind: "message" } }, { kind: "text-delta", item: MESSAGE, text: "You said: " }])
    expect(translate(TAPE.saidMore)).toEqual([{ kind: "item-opened", item: MESSAGE, what: { kind: "message" } }, { kind: "text-delta", item: MESSAGE, text: "hello there" }])
  })

  test("a thought is thinking under its own name beside the message's words, and a chunk with no words, or no text, says nothing more than that it opened (hand-written: the tape holds no thought)", () => {
    const thought = itemRef("m1.thinking")
    expect(translate(update({ sessionUpdate: "agent_thought_chunk", messageId: "m1", content: { type: "text", text: "hmm" } }))).toEqual([{ kind: "item-opened", item: thought, what: { kind: "thinking" } }, { kind: "text-delta", item: thought, text: "hmm" }])
    expect(translate(update({ sessionUpdate: "agent_thought_chunk", messageId: "m1", content: { type: "text", text: "" } }))).toEqual([{ kind: "item-opened", item: thought, what: { kind: "thinking" } }])
    expect(translate(update({ sessionUpdate: "agent_message_chunk", messageId: "m1", content: { type: "image", mimeType: "image/png", data: "AA==" } }))).toEqual([])
  })

  test("the person's own words, replayed or echoed, are Tend's to show, not the program's", () => {
    expect(translate(TAPE.replayed)).toEqual([])
  })

  test("a command opens under the tool's name, takes its line once OpenCode says it, gives its arguments and its output as it grows, and closes done with its output whole", () => {
    expect(translate(TAPE.bashOpened)).toEqual([{ kind: "item-opened", item: BASH, what: { kind: "command", line: "bash" } }, { kind: "tool-input", item: BASH, input: { cwd: "." } }])
    const input = { command: "printf hi", description: "Print hi", cwd: "." }
    expect(translate(TAPE.bashCommand)).toEqual([{ kind: "item-opened", item: BASH, what: { kind: "command", line: "printf hi" } }, { kind: "tool-input", item: BASH, input }])
    expect(translate(TAPE.bashGrew)).toEqual([
      { kind: "item-opened", item: BASH, what: { kind: "command", line: "printf hi" } },
      { kind: "tool-input", item: BASH, input },
      { kind: "tool-output", item: BASH, output: { kind: "whole", text: "hi" } },
    ])
    expect(translate(TAPE.bashDone)).toEqual([{ kind: "tool-output", item: BASH, output: { kind: "whole", text: "hi" } }, { kind: "item-closed", item: BASH, outcome: { kind: "done" } }])
  })

  test("a file write opens under its tool, its arguments come when OpenCode says them, and its output closes it done", () => {
    expect(translate(TAPE.writeOpened)).toEqual([{ kind: "item-opened", item: WRITE, what: { kind: "command", line: "write" } }])
    expect(translate(TAPE.writeInput)).toEqual([{ kind: "tool-input", item: WRITE, input: { filePath: "/work/app/note.txt", content: "a note\n" } }])
    expect(translate(TAPE.writeDone)).toEqual([{ kind: "tool-output", item: WRITE, output: { kind: "whole", text: "Wrote file successfully." } }, { kind: "item-closed", item: WRITE, outcome: { kind: "done" } }])
  })

  test("a tool OpenCode says failed closes failed in its words; one cut off by a cancel closes stopped", () => {
    const rejected = translate(TAPE.rejected)
    expect(rejected.at(-1)).toEqual({ kind: "item-closed", item: BASH, outcome: { kind: "failed", why: "The user rejected permission to use this specific tool call." } })
    expect(translate(TAPE.aborted).at(-1)).toEqual({ kind: "item-closed", item: BASH, outcome: { kind: "stopped" } })
  })

  test("a command that ran and exited non-zero closes failed though OpenCode says completed (hand-written from the tape's completed frame with another exit)", () => {
    const failing = update({ sessionUpdate: "tool_call_update", toolCallId: "call_2", status: "completed", title: "false", content: [{ type: "content", content: { type: "text", text: "" } }], rawOutput: { output: "", metadata: { output: "", exit: 1, truncated: false } } })
    expect(translate(failing).at(-1)).toEqual({ kind: "item-closed", item: itemRef("call_2"), outcome: { kind: "failed", why: "`false` exited 1" } })
  })

  test("one of Tend's own tools is that tool, named without its server; a tool with no id is nothing (hand-written: the tape calls no MCP tool)", () => {
    const shelf = update({ sessionUpdate: "tool_call", toolCallId: "call_3", title: "tend_0123456789abcdef_shelf_put", kind: "other", status: "pending", rawInput: {} })
    expect(translate(shelf)).toEqual([{ kind: "item-opened", item: itemRef("call_3"), what: { kind: "tool", tool: "shelf_put" } }])
    expect(translate(update({ sessionUpdate: "tool_call", title: "bash", kind: "execute" }))).toEqual([])
  })

  test("the turn's answer is its usage and its end; a refusal is the model refusing the content", () => {
    expect(translate(TAPE.answered)).toEqual([{ kind: "usage", inputTokens: 120, outputTokens: 12 }, { kind: "turn-ended" }])
    expect(translate(TAPE.cancelled)).toEqual([{ kind: "usage", inputTokens: 0, outputTokens: 0 }, { kind: "turn-ended" }])
    expect(translate(JSON.stringify({ jsonrpc: "2.0", id: 4, result: { stopReason: "refusal" } }))).toEqual([{ kind: "model-refused", refusal: { kind: "content-refused" } }, { kind: "turn-ended" }])
  })

  test("what the contract has no event for yet reads as nothing: the settings, the handshake's answers, an ask, a line that is not JSON", () => {
    for (const line of [TAPE.configured, TAPE.initialized, TAPE.opened, TAPE.bashAsked, TAPE.fileAsked, TAPE.lost, "not json", "[]"]) expect(translate(line)).toEqual([])
  })

  test("the commands OpenCode makes available are its list, each with its description (from opencode-transport.ts available_commands_update)", () => {
    expect(translate(TAPE.commands)).toEqual([
      {
        kind: "commands",
        commands: [
          { name: "customize-opencode", description: "Use ONLY when the user is editing or creating opencode's own configura", kind: "unsaid" },
          { name: "init", description: "guided AGENTS.md setup", kind: "unsaid" },
          { name: "review", description: "review changes [commit|branch|pr], defaults to uncommitted", kind: "unsaid" },
        ],
      },
    ])
    expect(translate(update({ sessionUpdate: "available_commands_update", availableCommands: [{ name: "" }, { description: "no name" }, { name: "plan" }] }))).toEqual([{ kind: "commands", commands: [{ name: "plan", description: null, kind: "unsaid" }] }])
  })

  test("is the same on a second read, after other lines", () => {
    const lines = Object.values(TAPE)
    const first = lines.map(translate)
    expect([...lines].reverse().map(translate).reverse()).toEqual(first)
  })
})

describe("the lines followed in the order a Running hears them", () => {
  const heard = (lines: readonly string[]): readonly ProgramEvent[] => {
    const follow = following()
    follow.turnStarted()
    return lines.flatMap((line) => follow.heard(line))
  }

  test("words are spoken whole when the next item begins, as the old transport closed a message at the next one", () => {
    const thought = update({ sessionUpdate: "agent_thought_chunk", messageId: "msg_0aacc952c001XDoO0QYo1LLV4h", content: { type: "text", text: "hmm" } })
    const events = heard([thought, TAPE.said, TAPE.saidMore, TAPE.bashOpened])
    expect(events.filter((event) => event.kind === "item-closed" || event.kind === "item-opened")).toEqual([
      { kind: "item-opened", item: itemRef("msg_0aacc952c001XDoO0QYo1LLV4h.thinking"), what: { kind: "thinking" } },
      { kind: "item-closed", item: itemRef("msg_0aacc952c001XDoO0QYo1LLV4h.thinking"), outcome: { kind: "done" } },
      { kind: "item-opened", item: MESSAGE, what: { kind: "message" } },
      { kind: "item-opened", item: MESSAGE, what: { kind: "message" } },
      { kind: "item-closed", item: MESSAGE, outcome: { kind: "done" } },
      { kind: "item-opened", item: BASH, what: { kind: "command", line: "bash" } },
    ])
  })

  test("the turn's answer closes the words left open, done, before the turn ends; a tool it left open is the daemon's to end", () => {
    const events = heard([TAPE.bashOpened, TAPE.said, TAPE.answered])
    expect(events.slice(-3)).toEqual([{ kind: "item-closed", item: MESSAGE, outcome: { kind: "done" } }, { kind: "usage", inputTokens: 120, outputTokens: 12 }, { kind: "turn-ended" }])
    expect(events.filter((event) => event.kind === "item-closed")).toEqual([{ kind: "item-closed", item: MESSAGE, outcome: { kind: "done" } }])
  })

  test("a cancelled turn closes all it left open as stopped", () => {
    const events = heard([TAPE.bashOpened, TAPE.said, TAPE.cancelled])
    expect(events.filter((event) => event.kind === "item-closed")).toEqual([
      { kind: "item-closed", item: BASH, outcome: { kind: "stopped" } },
      { kind: "item-closed", item: MESSAGE, outcome: { kind: "stopped" } },
    ])
  })

  test("a tool whose ask Tend declined closes blocked, not failed", () => {
    const follow = following()
    follow.turnStarted()
    follow.declined("call_fake_1")
    expect(follow.heard(TAPE.rejected).at(-1)).toEqual({ kind: "item-closed", item: BASH, outcome: { kind: "blocked", why: DECLINED } })
  })

  test("words OpenCode does not name are named by their turn, so the next turn's open again", () => {
    const follow = following()
    const unnamed = update({ sessionUpdate: "agent_message_chunk", content: { type: "text", text: "hi" } })
    follow.turnStarted()
    const first = follow.heard(unnamed)
    follow.heard(TAPE.answered)
    follow.turnStarted()
    const second = follow.heard(unnamed)
    expect([first[0], second[0]]).toEqual([
      { kind: "item-opened", item: itemRef("turn-1.message"), what: { kind: "message" } },
      { kind: "item-opened", item: itemRef("turn-2.message"), what: { kind: "message" } },
    ])
  })

  test("a turn OpenCode answers with an error closes what was open and says why in a failed message", () => {
    const follow = following()
    follow.turnStarted()
    follow.heard(TAPE.said)
    const failed = itemRef("turn-1.failed")
    expect(follow.failedTurn("Internal error: the provider went away")).toEqual([
      { kind: "item-closed", item: MESSAGE, outcome: { kind: "done" } },
      { kind: "item-opened", item: failed, what: { kind: "message" } },
      { kind: "text-delta", item: failed, text: "Internal error: the provider went away" },
      { kind: "item-closed", item: failed, outcome: { kind: "failed", why: "Internal error: the provider went away" } },
      { kind: "turn-ended" },
    ])
  })
})

describe("OpenCode's facts under the box", () => {
  test("the recorded usage is the context used against its size; a cost of nothing says no cost", () => {
    expect(translate(TAPE.usage)).toEqual([{ kind: "facts", facts: [{ id: "context", label: "context", value: "120 / 128k (0%)" }] }])
  })

  test("a cost above nothing follows the context in its currency, dollars by sign; a size of nothing has no share; a usage without its size says nothing", () => {
    const used = (fields: object) => translate(update({ sessionUpdate: "usage_update", ...fields }))
    expect(used({ used: 41_200, size: 1_000_000, cost: { amount: 0.42, currency: "USD" } })).toEqual([{ kind: "facts", facts: [{ id: "context", label: "context", value: "41.2k / 1m (4%)" }, { id: "cost", label: "cost", value: "$0.42" }] }])
    expect(used({ used: 41_200, size: 1_000_000, cost: { amount: 12.6 } })).toEqual([{ kind: "facts", facts: [{ id: "context", label: "context", value: "41.2k / 1m (4%)" }, { id: "cost", label: "cost", value: "$13" }] }])
    expect(used({ used: 41_200, size: 1_000_000, cost: { amount: 1.5, currency: "EUR" } })).toEqual([{ kind: "facts", facts: [{ id: "context", label: "context", value: "41.2k / 1m (4%)" }, { id: "cost", label: "cost", value: "EUR 1.50" }] }])
    expect(used({ used: 120, size: 0 })).toEqual([{ kind: "facts", facts: [{ id: "context", label: "context", value: "120 / 0" }] }])
    expect(used({ used: 120 })).toEqual([])
  })
})
