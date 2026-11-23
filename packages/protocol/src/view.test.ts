import { describe, expect, test } from "bun:test"

import { decodeView, pressesOf, unreadIn } from "./view"
import type { Json } from "./decode"
import type { TendyId } from "./ids"

describe("the catalogue a Tendy draws into a region", () => {
  test("A drawn face names only its Tendy, so it always shows the Tendy's live state; a face drawn with its own state, role slot or callsign is the \"can't show this\" box", () => {
    expect(decodeView({ kind: "face", tendy: "t-quiet-heron" })).toEqual({ kind: "face", tendy: "t-quiet-heron" as TendyId })
    const drawnWithMore: Json[] = [
      { kind: "face", tendy: "t-quiet-heron", state: { kind: "idle" } },
      { kind: "face", tendy: "t-quiet-heron", slot: 3 },
      { kind: "face", tendy: "t-quiet-heron", callsign: "quiet-heron" },
    ]
    drawnWithMore.forEach((entry) => expect(decodeView(entry)).toEqual({ kind: "unknown", value: entry }))
  })

  test("A prose entry carries markdown, never HTML; a prose drawn with its own html is the \"can't show this\" box", () => {
    expect(decodeView({ kind: "prose", markdown: "**2** of 6" })).toEqual({ kind: "prose", markdown: "**2** of 6" })
    const html = { kind: "prose", html: "<b>2</b> of 6" }
    expect(decodeView(html)).toEqual({ kind: "unknown", value: html })
    const both = { kind: "prose", markdown: "2", html: "<b>2</b>" }
    expect(decodeView(both)).toEqual({ kind: "unknown", value: both })
  })

  test("an entry this build does not know, or cannot read, decodes as unknown carrying what came, and an unknown entry sent on decodes as itself", () => {
    const entries: Json[] = [{ kind: "sparkline", points: [1, 2] }, { kind: "heading", text: "x" }, { items: [] }, "prose", null, 7]
    entries.forEach((entry) => {
      const decoded = decodeView(entry)
      expect(decoded).toEqual({ kind: "unknown", value: entry })
      expect(decodeView(JSON.parse(JSON.stringify(decoded)))).toEqual(decoded)
    })
  })

  test("a chip whose state is in the serde spelling is the \"can't show this\" box", () => {
    const old = { kind: "chip", state: { state: "idle" } }
    expect(decodeView(old)).toEqual({ kind: "unknown", value: old })
  })

  test("one bad draw inside a stack leaves the rest of the stack showing", () => {
    expect(decodeView({ kind: "stack", items: [{ kind: "prose", markdown: "ok" }, { kind: "face" }] })).toEqual({
      kind: "stack",
      items: [{ kind: "prose", markdown: "ok" }, { kind: "unknown", value: { kind: "face" } }],
    })
  })
})

describe("what a view holds that the board cannot read", () => {
  test("each entry that names no kind or lacks a field is named with what was written, nested in stacks and grids too, and a view read whole names none", () => {
    const drawn = decodeView({
      kind: "stack",
      items: [
        { kind: "prose", markdown: "fine" },
        { kind: "press", label: "Merge" },
        { kind: "grid", columns: [{ label: "a", beside: [{ kind: "carousel" }] }], rows: [{ header: "r", beside: [], cells: [{ kind: "heading", text: "no level" }], press: null, menu: [] }] },
      ],
    })
    expect([unreadIn(drawn), unreadIn(decodeView({ kind: "prose", markdown: "fine" }))]).toEqual([[{ kind: "press", label: "Merge" }, { kind: "carousel" }, { kind: "heading", text: "no level" }], []])
  })
})

describe("a press drawn in a view", () => {
  test("a press names the tool it calls, and one kept before, with the action id it was drawn with, reads that action as its tool", () => {
    const drawn = { kind: "press", label: "Approve", tool: "plan.approve", input: { plan: "p-1" }, glyph: null }
    expect(decodeView(drawn)).toEqual(drawn as never)
    expect(decodeView({ kind: "press", label: "Approve", action: "plan.approve", input: { plan: "p-1" }, glyph: null })).toEqual(drawn as never)
    const both = { kind: "press", label: "Approve", tool: "plan.approve", action: "plan.reject", input: null, glyph: null }
    expect(decodeView(both)).toEqual({ kind: "unknown", value: both })
  })

  test("the presses of a view are read in the order it is read, a row's cells before its own press and its menu", () => {
    const press = (label: string): Json => ({ kind: "press", label, tool: `t.${label}`, input: null, glyph: null })
    const row = (label: string): Json => ({ header: label, beside: [], cells: [press(`${label}-cell`)], press: { label: `${label}-row`, tool: "t.row", input: null, glyph: null }, menu: [{ label: `${label}-menu`, tool: "t.menu", input: null, glyph: null }] })
    const drawn = decodeView({ kind: "stack", items: [press("first"), { kind: "card", items: [press("inner")] }, { kind: "grid", columns: [{ label: "c", beside: [press("column")] }], rows: [row("a")] }, press("last")] })
    expect(pressesOf(drawn).map((one) => one.label)).toEqual(["first", "inner", "column", "a-cell", "a-row", "a-menu", "last"])
  })
})
