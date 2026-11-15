import { describe, expect, test } from "bun:test"

import { itemRef, type ProgramEvent } from "../../../../packages/programs/src/index"
import { assembler } from "./assembler"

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

const rowsOf = (events: readonly ProgramEvent[]) => {
  const made = assembler(callOf)
  return { made, rows: events.flatMap((event) => made.read(event)) }
}

describe("the assembler", () => {
  test("a turn's events become one done tool row and the agent's words once, each as its item closes", () => {
    const { rows, made } = rowsOf([{ kind: "turn-started" }, ...called("item-1", "mcp__tend_00__shelf_put"), ...said("item-2", "jam is on the shelf"), { kind: "turn-ended" }])
    expect(rows).toEqual([
      { kind: "tool", tool: "shelf.put", outcome: "done" },
      { kind: "agent", words: "jam is on the shelf" },
    ])
    expect(made.resting()).toBe(true)
  })

  test("a call that ran and failed shows failed, and one kept from running shows blocked", () => {
    const { rows } = rowsOf([
      { kind: "turn-started" },
      { kind: "item-opened", item: itemRef("item-1"), what: { kind: "command", line: "false" } },
      { kind: "item-closed", item: itemRef("item-1"), outcome: { kind: "failed", why: "Exit code 1" } },
      { kind: "item-opened", item: itemRef("item-2"), what: { kind: "command", line: "rm -r /" } },
      { kind: "item-closed", item: itemRef("item-2"), outcome: { kind: "blocked", why: "the gate refused it" } },
    ])
    expect(rows).toEqual([
      { kind: "tool", tool: "command", outcome: "failed" },
      { kind: "tool", tool: "command", outcome: "blocked" },
    ])
  })

  test("an item still open shows nothing, and an exit closes it blocked", () => {
    const { made, rows } = rowsOf([{ kind: "turn-started" }, { kind: "item-opened", item: itemRef("item-1"), what: { kind: "tool", tool: "shelf_peek" } }])
    expect(rows).toEqual([])
    expect(made.read({ kind: "exited", code: 1 })).toEqual([{ kind: "tool", tool: "shelf_peek", outcome: "blocked" }])
    expect(made.resting()).toBe(true)
  })

  test("an item a program repeats or names after it closed changes nothing", () => {
    const { rows } = rowsOf([...said("item-1", "once"), ...said("item-1", "again"), { kind: "text-delta", item: itemRef("item-1"), text: "late" }])
    expect(rows).toEqual([{ kind: "agent", words: "once" }])
  })

  test("a background agent keeps the turn open past the program's turn end, until it reports", () => {
    const { made } = rowsOf([{ kind: "turn-started" }, { kind: "item-opened", item: itemRef("item-1"), what: { kind: "agent", name: "helper" } }, { kind: "turn-ended" }])
    expect([made.resting(), made.holding(), made.programIdle()]).toEqual([false, true, true])
    expect(made.read({ kind: "item-closed", item: itemRef("item-1"), outcome: { kind: "done" } })).toEqual([{ kind: "tool", tool: "helper", outcome: "done" }])
    expect([made.resting(), made.holding()]).toEqual([true, false])
  })

  test("resting closes what is left in the order it opened, and nothing it closed comes back", () => {
    const { made } = rowsOf([
      { kind: "turn-started" },
      { kind: "item-opened", item: itemRef("item-1"), what: { kind: "command", line: "ls" } },
      { kind: "item-opened", item: itemRef("item-2"), what: { kind: "message" } },
      { kind: "text-delta", item: itemRef("item-2"), text: "half" },
    ])
    expect(made.rest()).toEqual([
      { kind: "tool", tool: "command", outcome: "blocked" },
      { kind: "agent", words: "half" },
    ])
    expect(made.read({ kind: "item-closed", item: itemRef("item-2"), outcome: { kind: "done" } })).toEqual([])
  })
})
