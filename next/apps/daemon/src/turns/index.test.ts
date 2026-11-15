import { describe, expect, test } from "bun:test"

import { TendyId } from "../../../../packages/protocol/src/index"
import { itemRef, type ProgramEvent } from "../../../../packages/programs/src/index"
import { turns } from "./index"

const BUILDER = TendyId.spelled("t-builder")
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

const made = () => {
  let touches = 0
  const kept = turns((tool) => (tool === "mcp__tend_00__shelf_put" ? "shelf.put" : tool), () => {
    touches += 1
  })
  return { kept, touches: () => touches }
}

describe("turns", () => {
  test("a turn's events become the person's words, the tool rows and the agent's words, in the order they opened", () => {
    const { kept } = made()
    kept.said(BUILDER, "put jam on the shelf")
    const events: ProgramEvent[] = [{ kind: "turn-started" }, ...called("item-1", "mcp__tend_00__shelf_put"), ...said("item-2", "jam is on the shelf"), { kind: "turn-ended" }]
    events.forEach((event) => kept.heard(BUILDER, event))
    expect(kept.transcript(BUILDER)).toEqual([
      { kind: "person", words: "put jam on the shelf" },
      { kind: "tool", tool: "shelf.put", outcome: "done" },
      { kind: "agent", words: "jam is on the shelf" },
    ])
  })

  test("a turn-start that arrives while a turn runs is a steer's echo: the person's words stay once and one turn end rests it", () => {
    const { kept } = made()
    kept.said(BUILDER, "first")
    kept.heard(BUILDER, { kind: "turn-started" })
    kept.said(BUILDER, "and also this")
    kept.heard(BUILDER, { kind: "turn-started" })
    const working = kept.state(BUILDER)
    kept.heard(BUILDER, { kind: "turn-ended" })
    expect([working, kept.state(BUILDER)]).toEqual([{ kind: "working", verb: "working" }, { kind: "idle" }])
    expect(kept.transcript(BUILDER)).toEqual([
      { kind: "person", words: "first" },
      { kind: "person", words: "and also this" },
    ])
  })

  test("an item still open shows nothing, and a turn that rests with a tool still running shows it blocked", () => {
    const { kept } = made()
    kept.heard(BUILDER, { kind: "turn-started" })
    kept.heard(BUILDER, { kind: "item-opened", item: itemRef("item-1"), what: { kind: "tool", tool: "shelf_peek" } })
    const during = kept.transcript(BUILDER)
    kept.heard(BUILDER, { kind: "exited", code: 1 })
    expect([during, kept.transcript(BUILDER)]).toEqual([[], [{ kind: "tool", tool: "shelf_peek", outcome: "blocked" }]])
  })

  test("an item a program repeats or names after it closed changes nothing", () => {
    const { kept } = made()
    const events: ProgramEvent[] = [...said("item-1", "once"), ...said("item-1", "again"), { kind: "text-delta", item: itemRef("item-1"), text: "late" }]
    events.forEach((event) => kept.heard(BUILDER, event))
    expect([kept.transcript(BUILDER), kept.line(BUILDER)]).toEqual([[{ kind: "agent", words: "once" }], "once"])
  })

  test("every change is told, so the data stream can follow it", () => {
    const { kept, touches } = made()
    kept.said(BUILDER, "hello")
    kept.heard(BUILDER, { kind: "turn-started" })
    expect(touches()).toBe(2)
  })
})
