import { describe, expect, test } from "bun:test"

import { decodeWith } from "./decode"
import { transcriptRow, type TranscriptRow } from "./transcript"

const decoded = (row: unknown) => decodeWith(transcriptRow, row)

const tool = (outcome: unknown): unknown => ({ kind: "tool", tool: "command", input: { kind: "said", input: { command: "ls" } }, output: "a.ts", outcome, cut: { kind: "whole" } })

describe("a tool row", () => {
  test("keeps what it was asked and what it answered, and closes done, failed or blocked with why, or stopped, and no other way", () => {
    const outcomes = [{ kind: "done" }, { kind: "failed", why: "exit 1" }, { kind: "blocked", why: "the gate refused it" }, { kind: "stopped" }]
    expect(outcomes.map((outcome) => decoded(tool(outcome)).kind)).toEqual(["decoded", "decoded", "decoded", "decoded"])
    expect(decoded(tool({ kind: "crashed" })).kind).toBe("refused")
    expect(decoded(tool({ kind: "failed" })).kind).toBe("refused")
    expect(decoded(tool("done")).kind).toBe("refused")
  })

  test("says when its program never gave its arguments, and how much of it was left out when it was cut", () => {
    const unsaid: TranscriptRow = { kind: "tool", tool: "shelf.put", input: { kind: "unsaid" }, output: "", outcome: { kind: "stopped" }, cut: { kind: "cut", bytes: 9_000, lines: 120 } }
    expect(decoded(unsaid)).toEqual({ kind: "decoded", value: unsaid })
  })

  test("of the old shape, with a word for its outcome and nothing it was asked, is not read", () => {
    expect(decoded({ kind: "tool", tool: "command", outcome: "done" }).kind).toBe("refused")
  })
})

describe("an agent's and a thinking row", () => {
  test("an agent row says how its words ended: whole, stopped, or failed with why", () => {
    const ended = [{ kind: "whole" }, { kind: "stopped" }, { kind: "failed", why: "the connection dropped" }]
    expect(ended.map((how) => decoded({ kind: "agent", words: "Jam is", ended: how }).kind)).toEqual(["decoded", "decoded", "decoded"])
    expect(decoded({ kind: "agent", words: "Jam is" }).kind).toBe("refused")
  })

  test("a thinking row keeps its words and how much of them was left out", () => {
    const thinking: TranscriptRow = { kind: "thinking", words: "The shelf is full.", cut: { kind: "whole" } }
    expect(decoded(thinking)).toEqual({ kind: "decoded", value: thinking })
    expect(decoded({ kind: "thinking", words: "x", cut: { kind: "cut", bytes: 1 } }).kind).toBe("refused")
  })
})
