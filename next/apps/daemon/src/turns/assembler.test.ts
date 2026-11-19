import { describe, expect, test } from "bun:test"

import { itemRef, type ProgramEvent } from "../../../../packages/programs/src/index"
import { assembler, type Moved } from "./assembler"
import { KEPT_BYTES } from "./caps"

const callOf = (tool: string): string => (tool === "mcp__tend_00__shelf_put" ? "shelf.put" : tool)

const said = (item: string, text: string): ProgramEvent[] => [
  { kind: "item-opened", item: itemRef(item), what: { kind: "message" } },
  { kind: "text-delta", item: itemRef(item), text: text.slice(0, 3) },
  { kind: "text-delta", item: itemRef(item), text: text.slice(3) },
  { kind: "item-closed", item: itemRef(item), outcome: { kind: "done" } },
]

const called = (item: string, tool: string): ProgramEvent[] => [
  { kind: "item-opened", item: itemRef(item), what: { kind: "tool", tool } },
  { kind: "item-closed", item: itemRef(item), outcome: { kind: "done" } },
]

const movedBy = (events: readonly ProgramEvent[]) => {
  const made = assembler(callOf)
  return { made, moved: events.flatMap((event) => made.read(event)) }
}

const rowsOf = (moved: readonly Moved[]) => moved.flatMap((step) => (step.kind === "row" ? [step.row] : []))

const rowsBy = (events: readonly ProgramEvent[]) => {
  const { made, moved } = movedBy(events)
  return { made, rows: rowsOf(moved) }
}

const UNSAID = { kind: "unsaid" } as const
const WHOLE = { kind: "whole" } as const

describe("the assembler", () => {
  test("a turn's events become one done tool row and the agent's words once, each as its item closes", () => {
    const { rows, made } = rowsBy([{ kind: "turn-started" }, ...called("item-1", "mcp__tend_00__shelf_put"), ...said("item-2", "jam is on the shelf"), { kind: "turn-ended" }])
    expect(rows).toEqual([
      { kind: "tool", tool: "shelf.put", input: UNSAID, output: "", outcome: { kind: "done" }, cut: WHOLE },
      { kind: "agent", words: "jam is on the shelf", ended: WHOLE },
    ])
    expect(made.resting()).toBe(true)
  })

  test("a reply's words and thinking grow while open, then close into their rows", () => {
    const { moved } = movedBy([
      { kind: "item-opened", item: itemRef("t"), what: { kind: "thinking" } },
      { kind: "text-delta", item: itemRef("t"), text: "Reading " },
      { kind: "text-delta", item: itemRef("t"), text: "the ask" },
      { kind: "item-closed", item: itemRef("t"), outcome: { kind: "done" } },
      ...said("m", "jam is on the shelf"),
    ])
    expect(moved).toEqual([
      { kind: "opened", open: { kind: "thinking", item: "t", words: "" } },
      { kind: "grew", item: "t", grown: { kind: "words", text: "Reading " } },
      { kind: "grew", item: "t", grown: { kind: "words", text: "the ask" } },
      { kind: "row", item: "t", row: { kind: "thinking", words: "Reading the ask", cut: WHOLE }, wholes: [] },
      { kind: "opened", open: { kind: "message", item: "m", words: "" } },
      { kind: "grew", item: "m", grown: { kind: "words", text: "jam" } },
      { kind: "grew", item: "m", grown: { kind: "words", text: " is on the shelf" } },
      { kind: "row", item: "m", row: { kind: "agent", words: "jam is on the shelf", ended: WHOLE }, wholes: [] },
    ])
  })

  test("a running command shows its arguments and its output so far, and its row keeps both", () => {
    const { moved } = movedBy([
      { kind: "item-opened", item: itemRef("c"), what: { kind: "command", line: "ls" } },
      { kind: "tool-input", item: itemRef("c"), input: { command: "ls" } },
      { kind: "tool-output", item: itemRef("c"), output: { kind: "grew", text: "a\n" } },
      { kind: "tool-output", item: itemRef("c"), output: { kind: "grew", text: "b\n" } },
      { kind: "tool-output", item: itemRef("c"), output: { kind: "whole", text: "a\nb\nc\n" } },
      { kind: "item-closed", item: itemRef("c"), outcome: { kind: "done" } },
    ])
    expect(moved).toEqual([
      { kind: "opened", open: { kind: "tool", item: "c", tool: "command", input: UNSAID, output: "" } },
      { kind: "grew", item: "c", grown: { kind: "input", input: { command: "ls" } } },
      { kind: "grew", item: "c", grown: { kind: "output", text: "a\n" } },
      { kind: "grew", item: "c", grown: { kind: "output", text: "b\n" } },
      { kind: "grew", item: "c", grown: { kind: "replaced", text: "a\nb\nc\n" } },
      { kind: "row", item: "c", row: { kind: "tool", tool: "command", input: { kind: "said", input: { command: "ls" } }, output: "a\nb\nc\n", outcome: { kind: "done" }, cut: WHOLE }, wholes: [] },
    ])
  })

  test("a call that ran and failed says why, and one kept from running says why it was blocked", () => {
    const { rows } = rowsBy([
      { kind: "turn-started" },
      { kind: "item-opened", item: itemRef("item-1"), what: { kind: "command", line: "false" } },
      { kind: "item-closed", item: itemRef("item-1"), outcome: { kind: "failed", why: "Exit code 1" } },
      { kind: "item-opened", item: itemRef("item-2"), what: { kind: "command", line: "rm -r /" } },
      { kind: "item-closed", item: itemRef("item-2"), outcome: { kind: "blocked", why: "the gate refused it" } },
    ])
    expect(rows.map((row) => (row.kind === "tool" ? row.outcome : null))).toEqual([
      { kind: "failed", why: "Exit code 1" },
      { kind: "blocked", why: "the gate refused it" },
    ])
  })

  test("a tool's long output and long thinking are kept capped, and say how much was left out", () => {
    const long = "o\n".repeat(KEPT_BYTES)
    const { rows } = rowsBy([
      { kind: "item-opened", item: itemRef("c"), what: { kind: "tool", tool: "read" } },
      { kind: "tool-input", item: itemRef("c"), input: { path: "x".repeat(600) } },
      { kind: "tool-output", item: itemRef("c"), output: { kind: "whole", text: long } },
      { kind: "item-closed", item: itemRef("c"), outcome: { kind: "done" } },
      { kind: "item-opened", item: itemRef("t"), what: { kind: "thinking" } },
      { kind: "text-delta", item: itemRef("t"), text: long },
      { kind: "item-closed", item: itemRef("t"), outcome: { kind: "done" } },
    ])
    const [tool, thinking] = rows
    expect(tool?.kind === "tool" ? [tool.input, tool.output.length, tool.cut.kind] : null).toEqual([{ kind: "said", input: { path: `${"x".repeat(512)}…` } }, 4095, "cut"])
    expect(thinking?.kind === "thinking" ? thinking.cut : null).toEqual({ kind: "cut", bytes: long.length - 4095, lines: KEPT_BYTES + 1 - 2048, rest: { kind: "kept", bytes: long.length } })
  })

  test("the whole of a cut output and of cut thinking travels with its row, and a row kept whole carries nothing beside it", () => {
    const long = "o\n".repeat(KEPT_BYTES)
    const made = assembler((tool) => tool)
    const moved = [
      { kind: "item-opened", item: itemRef("c"), what: { kind: "tool", tool: "read" } },
      { kind: "tool-output", item: itemRef("c"), output: { kind: "whole", text: long } },
      { kind: "item-closed", item: itemRef("c"), outcome: { kind: "done" } },
      { kind: "item-opened", item: itemRef("t"), what: { kind: "thinking" } },
      { kind: "text-delta", item: itemRef("t"), text: long },
      { kind: "item-closed", item: itemRef("t"), outcome: { kind: "done" } },
      { kind: "item-opened", item: itemRef("s"), what: { kind: "thinking" } },
      { kind: "text-delta", item: itemRef("s"), text: "short" },
      { kind: "item-closed", item: itemRef("s"), outcome: { kind: "done" } },
    ] as const
    const wholes = moved.flatMap((event) => made.read(event)).flatMap((step) => (step.kind === "row" ? [step.wholes] : []))
    expect(wholes).toEqual([[{ part: "output", text: long }], [{ part: "words", text: long }], []])
  })

  test("the agent's own words are kept whole however long", () => {
    const long = "w".repeat(KEPT_BYTES * 2)
    expect(rowsBy(said("m", long)).rows).toEqual([{ kind: "agent", words: long, ended: WHOLE }])
  })

  test("a reply a program stopped or failed says how it ended", () => {
    const { rows } = rowsBy([
      { kind: "item-opened", item: itemRef("a"), what: { kind: "message" } },
      { kind: "text-delta", item: itemRef("a"), text: "half" },
      { kind: "item-closed", item: itemRef("a"), outcome: { kind: "stopped" } },
      { kind: "item-opened", item: itemRef("b"), what: { kind: "message" } },
      { kind: "item-closed", item: itemRef("b"), outcome: { kind: "failed", why: "overloaded" } },
    ])
    expect(rows).toEqual([
      { kind: "agent", words: "half", ended: { kind: "stopped" } },
      { kind: "agent", words: "", ended: { kind: "failed", why: "overloaded" } },
    ])
  })

  test("an item still open shows no row, and an exit closes it failed because its program ended", () => {
    const { made, rows } = rowsBy([{ kind: "turn-started" }, { kind: "item-opened", item: itemRef("item-1"), what: { kind: "tool", tool: "shelf_peek" } }])
    expect(rows).toEqual([])
    expect(rowsOf(made.read({ kind: "exited", code: 1 }))).toEqual([
      { kind: "tool", tool: "shelf_peek", input: UNSAID, output: "", outcome: { kind: "failed", why: "its program ended" }, cut: WHOLE },
    ])
    expect(made.resting()).toBe(true)
  })

  test("an item a program repeats or names after it closed changes nothing", () => {
    const { moved } = movedBy([...said("item-1", "once"), ...said("item-1", "again"), { kind: "text-delta", item: itemRef("item-1"), text: "late" }])
    expect(rowsOf(moved)).toEqual([{ kind: "agent", words: "once", ended: WHOLE }])
    expect(moved.filter((step) => step.kind === "opened")).toHaveLength(1)
  })

  test("a background agent keeps the turn open past the program's turn end, until it reports", () => {
    const { made } = rowsBy([{ kind: "turn-started" }, { kind: "item-opened", item: itemRef("item-1"), what: { kind: "agent", name: "helper" } }, { kind: "turn-ended" }])
    expect([made.resting(), made.holding(), made.programIdle()]).toEqual([false, true, true])
    expect(rowsOf(made.read({ kind: "item-closed", item: itemRef("item-1"), outcome: { kind: "done" } }))).toEqual([
      { kind: "tool", tool: "helper", input: UNSAID, output: "", outcome: { kind: "done" }, cut: WHOLE },
    ])
    expect([made.resting(), made.holding()]).toEqual([true, false])
  })

  test("resting a stopped turn closes what is left stopped, in the order it opened, and nothing it closed comes back", () => {
    const { made } = rowsBy([
      { kind: "turn-started" },
      { kind: "item-opened", item: itemRef("item-1"), what: { kind: "command", line: "ls" } },
      { kind: "item-opened", item: itemRef("item-2"), what: { kind: "message" } },
      { kind: "text-delta", item: itemRef("item-2"), text: "half" },
    ])
    expect(made.rest({ kind: "stopped" })).toEqual([
      { kind: "row", item: "item-1", row: { kind: "tool", tool: "command", input: UNSAID, output: "", outcome: { kind: "stopped" }, cut: WHOLE }, wholes: [] },
      { kind: "row", item: "item-2", row: { kind: "agent", words: "half", ended: { kind: "stopped" } }, wholes: [] },
    ])
    expect(made.read({ kind: "item-closed", item: itemRef("item-2"), outcome: { kind: "done" } })).toEqual([])
  })

  test("resting a turn that ended with a call still open closes it blocked, since it never finished", () => {
    const { made } = rowsBy([{ kind: "item-opened", item: itemRef("c"), what: { kind: "command", line: "ls" } }])
    expect(rowsOf(made.rest({ kind: "whole" }))).toEqual([
      { kind: "tool", tool: "command", input: UNSAID, output: "", outcome: { kind: "blocked", why: "the turn ended before it finished" }, cut: WHOLE },
    ])
  })
})
