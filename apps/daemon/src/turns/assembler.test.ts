import { describe, expect, test } from "bun:test"

import type { FileEdit, Json } from "../../../../packages/protocol/src/index"
import { itemRef, type ItemOutcome, type ProgramEvent } from "../../../../packages/programs/src/index"
import { assembler, type Moved } from "./assembler"
import { KEPT_BYTES } from "./caps"

const callOf = (tool: string): string => (tool === "mcp__tend_00__shelf_put" ? "shelf.put" : tool)

const STILL = { monotonic: (): number => 0 }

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
  const made = assembler(callOf, STILL)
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
      { kind: "tool", tool: "shelf.put", called: { kind: "tend" }, input: UNSAID, output: "", outcome: { kind: "done" }, cut: WHOLE, edits: { files: [], cut: { kind: "whole" } } },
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
      { kind: "item-opened", item: itemRef("c"), what: { kind: "call", does: "shell", name: "Bash", gist: "ls" } },
      { kind: "tool-input", item: itemRef("c"), input: { command: "ls" } },
      { kind: "tool-output", item: itemRef("c"), output: { kind: "grew", text: "a\n" } },
      { kind: "tool-output", item: itemRef("c"), output: { kind: "grew", text: "b\n" } },
      { kind: "tool-output", item: itemRef("c"), output: { kind: "whole", text: "a\nb\nc\n" } },
      { kind: "item-closed", item: itemRef("c"), outcome: { kind: "done" } },
    ])
    expect(moved).toEqual([
      { kind: "opened", open: { kind: "tool", item: "c", tool: "Bash", called: { kind: "program", does: "shell", gist: "ls" }, input: UNSAID, output: "" } },
      { kind: "grew", item: "c", grown: { kind: "input", input: { command: "ls" } } },
      { kind: "grew", item: "c", grown: { kind: "output", text: "a\n" } },
      { kind: "grew", item: "c", grown: { kind: "output", text: "b\n" } },
      { kind: "grew", item: "c", grown: { kind: "replaced", text: "a\nb\nc\n" } },
      { kind: "row", item: "c", row: { kind: "tool", tool: "Bash", called: { kind: "program", does: "shell", gist: "ls" }, input: { kind: "said", input: { command: "ls" } }, output: "a\nb\nc\n", outcome: { kind: "done" }, cut: WHOLE, edits: { files: [], cut: { kind: "whole" } } }, wholes: [] },
    ])
  })

  test("a program's call keeps the name the program gave it, and a later word on what it runs changes the gist while it runs and on its row", () => {
    const { moved } = movedBy([
      { kind: "item-opened", item: itemRef("x"), what: { kind: "call", does: "shell", name: "bash", gist: "" } },
      { kind: "item-opened", item: itemRef("x"), what: { kind: "call", does: "shell", name: "printf hi", gist: "printf hi" } },
      { kind: "item-closed", item: itemRef("x"), outcome: { kind: "done" } },
    ])
    expect(moved).toEqual([
      { kind: "opened", open: { kind: "tool", item: "x", tool: "bash", called: { kind: "program", does: "shell", gist: "" }, input: UNSAID, output: "" } },
      { kind: "grew", item: "x", grown: { kind: "called", called: { kind: "program", does: "shell", gist: "printf hi" } } },
      { kind: "row", item: "x", row: { kind: "tool", tool: "bash", called: { kind: "program", does: "shell", gist: "printf hi" }, input: UNSAID, output: "", outcome: { kind: "done" }, cut: WHOLE, edits: { files: [], cut: { kind: "whole" } } }, wholes: [] },
    ])
  })

  test("a program's own question is a tool row named asked, with its questions as its input, while it runs and once it ends", () => {
    const questions = { questions: [{ question: "Go on?" }] }
    const { moved } = movedBy([
      { kind: "item-opened", item: itemRef("q"), what: { kind: "asked" } },
      { kind: "tool-input", item: itemRef("q"), input: questions },
      { kind: "item-closed", item: itemRef("q"), outcome: { kind: "done" } },
    ])
    expect([moved[0], moved.at(-1)]).toEqual([
      { kind: "opened", open: { kind: "tool", item: "q", tool: "asked", called: { kind: "asked" }, input: UNSAID, output: "" } },
      { kind: "row", item: "q", row: { kind: "tool", tool: "asked", called: { kind: "asked" }, input: { kind: "said", input: questions }, output: "", outcome: { kind: "done" }, cut: WHOLE, edits: { files: [], cut: { kind: "whole" } } }, wholes: [] },
    ])
  })

  test("a call that ran and failed says why, and one kept from running says why it was blocked", () => {
    const { rows } = rowsBy([
      { kind: "turn-started" },
      { kind: "item-opened", item: itemRef("item-1"), what: { kind: "call", does: "shell", name: "Bash", gist: "false" } },
      { kind: "item-closed", item: itemRef("item-1"), outcome: { kind: "failed", why: "Exit code 1" } },
      { kind: "item-opened", item: itemRef("item-2"), what: { kind: "call", does: "shell", name: "Bash", gist: "rm -r /" } },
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
    const made = assembler((tool) => tool, STILL)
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
      { kind: "tool", tool: "shelf_peek", called: { kind: "tend" }, input: UNSAID, output: "", outcome: { kind: "failed", why: "its program ended" }, cut: WHOLE, edits: { files: [], cut: { kind: "whole" } } },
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
      { kind: "tool", tool: "helper", called: { kind: "agent" }, input: UNSAID, output: "", outcome: { kind: "done" }, cut: WHOLE, edits: { files: [], cut: { kind: "whole" } } },
    ])
    expect([made.resting(), made.holding()]).toEqual([true, false])
  })

  test("words its program took as a new prompt, past its turn end, end the program's idleness before it says its turn began", () => {
    const { made } = rowsBy([{ kind: "turn-started" }, { kind: "item-opened", item: itemRef("item-1"), what: { kind: "agent", name: "helper" } }, { kind: "turn-ended" }])
    made.prompted()
    expect([made.resting(), made.holding(), made.programIdle()]).toEqual([false, true, false])
    made.read({ kind: "turn-started" })
    made.read({ kind: "turn-ended" })
    expect([made.resting(), made.holding(), made.programIdle()]).toEqual([false, true, true])
  })

  test("resting a stopped turn closes what is left stopped, in the order it opened, and nothing it closed comes back", () => {
    const { made } = rowsBy([
      { kind: "turn-started" },
      { kind: "item-opened", item: itemRef("item-1"), what: { kind: "call", does: "shell", name: "Bash", gist: "ls" } },
      { kind: "item-opened", item: itemRef("item-2"), what: { kind: "message" } },
      { kind: "text-delta", item: itemRef("item-2"), text: "half" },
    ])
    expect(made.rest({ kind: "stopped" })).toEqual([
      { kind: "row", item: "item-1", row: { kind: "tool", tool: "Bash", called: { kind: "program", does: "shell", gist: "ls" }, input: UNSAID, output: "", outcome: { kind: "stopped" }, cut: WHOLE, edits: { files: [], cut: { kind: "whole" } } }, wholes: [] },
      { kind: "row", item: "item-2", row: { kind: "agent", words: "half", ended: { kind: "stopped" } }, wholes: [] },
    ])
    expect(made.read({ kind: "item-closed", item: itemRef("item-2"), outcome: { kind: "done" } })).toEqual([])
  })

  test("resting a turn that ended with a call still open closes it blocked, since it never finished", () => {
    const { made } = rowsBy([{ kind: "item-opened", item: itemRef("c"), what: { kind: "call", does: "shell", name: "Bash", gist: "ls" } }])
    expect(rowsOf(made.rest({ kind: "whole" }))).toEqual([
      { kind: "tool", tool: "Bash", called: { kind: "program", does: "shell", gist: "ls" }, input: UNSAID, output: "", outcome: { kind: "blocked", why: "the turn ended before it finished" }, cut: WHOLE, edits: { files: [], cut: { kind: "whole" } } },
    ])
  })
})

describe("a file edit's diff on its tool row", () => {
  const ITEM = itemRef("edit-1")
  const edited = (edits: readonly FileEdit[], outcome: ItemOutcome, input: Json): ProgramEvent[] => [
    { kind: "item-opened", item: ITEM, what: { kind: "call", does: "edit", name: "Edit", gist: "src/a.ts" } },
    { kind: "tool-input", item: ITEM, input },
    { kind: "tool-edits", item: ITEM, edits },
    { kind: "tool-output", item: ITEM, output: { kind: "whole", text: "Edited" } },
    { kind: "item-closed", item: ITEM, outcome },
  ]
  const toolRow = (events: readonly ProgramEvent[]) => {
    const { moved } = movedBy(events)
    const step = moved.find((one) => one.kind === "row")
    if (step === undefined || step.kind !== "row" || step.row.kind !== "tool") throw new Error("no tool row")
    return { row: step.row, wholes: step.wholes }
  }
  const DIFF: FileEdit = { kind: "numbered", path: "/work/a.ts", diff: "@@ -1,1 +1,1 @@\n-a\n+b" }

  test("a call that ended done carries its edits, the last the program gave", () => {
    const events = edited([{ kind: "unnumbered", path: "/work/a.ts", diff: "-a\n+b" }], { kind: "done" }, { path: "/work/a.ts" })
    const { row } = toolRow([...events.slice(0, 3), { kind: "tool-edits", item: ITEM, edits: [DIFF] }, ...events.slice(3)])
    expect(row.edits).toEqual({ files: [DIFF], cut: { kind: "whole" } })
  })

  test("a call that failed, was blocked or stopped carries none, and nor does one the turn ended before it finished", () => {
    for (const outcome of [{ kind: "failed", why: "no match" }, { kind: "blocked", why: "the gate" }, { kind: "stopped" }] as const) {
      expect(toolRow(edited([DIFF], outcome, null)).row.edits).toEqual({ files: [], cut: { kind: "whole" } })
    }
    const made = assembler(callOf, STILL)
    edited([DIFF], { kind: "done" }, null).slice(0, 3).forEach((event) => made.read(event))
    const rested = made.rest({ kind: "whole" }).flatMap((step) => (step.kind === "row" && step.row.kind === "tool" ? [step.row.edits] : []))
    expect(rested).toEqual([{ files: [], cut: { kind: "whole" } }])
  })

  test("a long edit is carried whole where the trimmed input would have cut it", () => {
    const long = "x".repeat(2_000)
    const { row } = toolRow(edited([{ kind: "unnumbered", path: "/work/a.ts", diff: `-${long}\n+${long}y` }], { kind: "done" }, { path: "/work/a.ts", oldText: long, newText: `${long}y` }))
    expect(row.input.kind === "said" && JSON.stringify(row.input.input).includes(long)).toBe(false)
    expect(row.edits.files[0]?.diff).toBe(`-${long}\n+${long}y`)
  })

  test("edits past the row's bound are cut to a head of whole lines, and the whole of them is kept to read", () => {
    const lines = Array.from({ length: 400 }, (_, at) => `+line ${at} ${"z".repeat(30)}`).join("\n")
    const files: readonly FileEdit[] = [{ kind: "numbered", path: "/work/a.ts", diff: `@@ -0,0 +1,400 @@\n${lines}` }, { kind: "numbered", path: "/work/b.ts", diff: "+b" }]
    const { row, wholes } = toolRow(edited(files, { kind: "done" }, null))
    expect(row.edits.cut.kind).toBe("cut")
    expect(new TextEncoder().encode(row.edits.files.map((file) => file.diff).join("\n")).length).toBeLessThanOrEqual(KEPT_BYTES)
    expect(row.edits.files.map((file) => file.path)).toEqual(["/work/a.ts"])
    expect(files[0]!.diff.startsWith(row.edits.files[0]!.diff)).toBe(true)
    expect(JSON.parse(wholes.find((one) => one.part === "edits")!.text)).toEqual(files)
  })
})

describe("a program that calls tools", () => {
  test("opens running with no calls, grows the calls it makes counted under Tend's names, and its row keeps them with the time it took", () => {
    let now = 1_000
    const made = assembler(callOf, { monotonic: () => now })
    const item = itemRef("cm")
    const read = (events: readonly ProgramEvent[]) => events.flatMap((event) => made.read(event))
    const opened = read([
      { kind: "item-opened", item, what: { kind: "call", does: "codemode", name: "mcp__codemode__run", gist: "" } },
      { kind: "inner-calls", item, calls: ["mcp__tend_00__shelf_put"] },
      { kind: "inner-calls", item, calls: ["mcp__tend_00__shelf_put", "Read", "mcp__tend_00__shelf_put"] },
    ])
    now = 2_240
    const closed = read([{ kind: "tool-output", item, output: { kind: "whole", text: "put" } }, { kind: "item-closed", item, outcome: { kind: "done" } }])
    expect(opened).toEqual([
      { kind: "opened", open: { kind: "tool", item: "cm", tool: "mcp__codemode__run", called: { kind: "code", calls: [], took: { kind: "running" } }, input: UNSAID, output: "" } },
      { kind: "grew", item: "cm", grown: { kind: "called", called: { kind: "code", calls: [{ tool: "shelf.put", times: 1 }], took: { kind: "running" } } } },
      { kind: "grew", item: "cm", grown: { kind: "called", called: { kind: "code", calls: [{ tool: "shelf.put", times: 2 }, { tool: "Read", times: 1 }], took: { kind: "running" } } } },
    ])
    expect(rowsOf(closed).map((row) => (row.kind === "tool" ? row.called : null))).toEqual([{ kind: "code", calls: [{ tool: "shelf.put", times: 2 }, { tool: "Read", times: 1 }], took: { kind: "took", ms: 1240 } }])
  })

  test("another call ignores calls said to be inside it", () => {
    const { rows } = rowsBy([
      { kind: "item-opened", item: itemRef("b"), what: { kind: "call", does: "shell", name: "Bash", gist: "ls" } },
      { kind: "inner-calls", item: itemRef("b"), calls: ["Read"] },
      { kind: "item-closed", item: itemRef("b"), outcome: { kind: "done" } },
    ])
    expect(rows.map((row) => (row.kind === "tool" ? row.called : null))).toEqual([{ kind: "program", does: "shell", gist: "ls" }])
  })
})
