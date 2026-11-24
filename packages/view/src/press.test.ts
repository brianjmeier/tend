import { describe, expect, test } from "bun:test"

import { pressesOf, type InputField, type Json, type TendyId, type View } from "../../protocol/src/index"
import { openFieldsOf, piecesOf, sentOf, undrawnWords, type Piece, type PressShown } from "./press"

const merge = (input: Json, open: readonly string[]): PressShown => ({ at: 0, label: "Merge", glyph: null, tool: "pr.merge", input, runs: { line: "Runs pr.merge", whole: null }, open })

const TAKEN: readonly InputField[] = [
  { name: "pr", required: true, says: null, takes: { kind: "number" } },
  { name: "method", required: true, says: null, takes: { kind: "choice", of: ["squash", "rebase"] } },
  { name: "size", required: false, says: null, takes: { kind: "choice", of: [1, 2] } },
  { name: "note", required: false, says: null, takes: { kind: "text" } },
  { name: "draft", required: true, says: null, takes: { kind: "toggle" } },
  { name: "labels", required: false, says: null, takes: { kind: "json" } },
]

const open = ["method", "size", "note", "draft", "labels"]

const sent = (typed: Readonly<Record<string, string | boolean>>) => {
  const press = merge({ pr: 42 }, open)
  return sentOf(press, openFieldsOf(press, TAKEN), typed)
}

const STAMP = "2026-11-24T09:30:00.000Z"

const pressOf = (label: string): View => ({ kind: "press", label, tool: `t.${label}`, input: {}, open: [], glyph: null })

const shownAt = (at: number, label: string): PressShown => ({ at, label, glyph: null, tool: `t.${label}`, input: {}, runs: { line: `Runs t.${label}`, whole: null }, open: [] })

const placesIn = (pieces: readonly Piece[]): readonly (readonly [number, string])[] =>
  pieces.flatMap((piece): readonly (readonly [number, string])[] => {
    if (piece.kind === "press") return [[piece.press.at, piece.press.label]]
    if (piece.kind === "card") return placesIn(piece.pieces)
    if (piece.kind === "row" || piece.kind === "list") return piece.items.flatMap(placesIn)
    if (piece.kind === "grid") return [...piece.heads.flatMap((head) => head.presses), ...piece.lines.flatMap((line) => [...line.presses, ...(line.press === null ? [] : [line.press]), ...line.menu])].map((one) => [one.at, one.label] as const)
    return []
  })

describe("the pieces a drawn view is shown as", () => {
  test("keep the view's shape: a heading with its level, a card, row and list with their own pieces, a word with its tone, a note with who and when, prose as markdown, and a stack as the plain flow", () => {
    const drawn: View = {
      kind: "stack",
      items: [
        { kind: "heading", text: "Landing", level: 2 },
        { kind: "card", items: [{ kind: "prose", markdown: "It **ships**." }, { kind: "row", items: [{ kind: "chip", state: { kind: "idle" } }, { kind: "word", words: "late", tone: "amber" }, pressOf("Merge")] }] },
        { kind: "list", items: [{ kind: "note", by: "fern", at: STAMP, text: "seen" }, { kind: "stack", items: [{ kind: "progress", value: 2, max: 5 }, { kind: "timeLeft", startedAt: STAMP, ms: 60_000 }] }] },
        { kind: "opens", label: "Settings", subject: { kind: "settings" } },
      ],
    }
    expect(piecesOf(drawn)).toEqual([
      { kind: "heading", text: "Landing", level: 2 },
      { kind: "card", pieces: [{ kind: "prose", markdown: "It **ships**." }, { kind: "row", items: [[{ kind: "chip", state: { kind: "idle" } }], [{ kind: "word", words: "late", tone: "amber" }], [{ kind: "press", press: shownAt(0, "Merge") }]] }] },
      { kind: "list", items: [[{ kind: "note", by: "fern", at: STAMP, text: "seen" }], [{ kind: "progress", value: 2, max: 5 }, { kind: "timeLeft", startedAt: STAMP, ms: 60_000 }]] },
      { kind: "opens", label: "Settings", subject: { kind: "settings" } },
    ])
  })

  test("a kind the board does not draw inside a view is kept in its place as one it does not draw, in a grid's cell in words", () => {
    const face: View = { kind: "face", tendy: "t-fern" as TendyId }
    const grid: View = { kind: "grid", columns: [], rows: [{ header: "fern", beside: [], cells: [face], press: null, menu: [] }] }
    const pieces = piecesOf({ kind: "card", items: [face, grid] })
    expect(pieces[0]!.kind === "card" ? pieces[0]!.pieces.map((piece) => (piece.kind === "grid" ? piece.lines.map((line) => line.cells) : piece)) : pieces).toEqual([{ kind: "undrawn", undrawn: "face" }, [["This drawing holds a face, which the board does not draw."]]])
    expect([undrawnWords("unknown"), undrawnWords("ask")]).toEqual(["This drawing holds a view the board does not read.", "This drawing holds an ask, which the board does not draw."])
  })

  test("number a nested view's presses at the places the protocol reads them, however deep they sit", () => {
    const row = (name: string) => ({ header: name, beside: [pressOf(`${name}-beside`)], cells: [{ kind: "card", items: [pressOf(`${name}-cell`)] } as View], press: { label: `${name}-row`, tool: `t.${name}-row`, input: {}, open: [], glyph: null }, menu: [{ label: `${name}-menu`, tool: `t.${name}-menu`, input: {}, open: [], glyph: null }] })
    const drawn: View = {
      kind: "stack",
      items: [
        pressOf("first"),
        { kind: "card", items: [{ kind: "row", items: [pressOf("in-row"), { kind: "list", items: [pressOf("in-list"), { kind: "card", items: [pressOf("deepest")] }] }] }] },
        { kind: "grid", columns: [{ label: "c", beside: [{ kind: "row", items: [pressOf("column")] }] }], rows: [row("a"), row("b")] },
        { kind: "list", items: [{ kind: "stack", items: [pressOf("listed")] }] },
        pressOf("last"),
      ],
    }
    expect(placesIn(piecesOf(drawn))).toEqual(pressesOf(drawn).map((one, at) => [at, one.label] as const))
    expect(placesIn(piecesOf(drawn)).map(([, label]) => label)).toEqual(["first", "in-row", "in-list", "deepest", "column", "a-beside", "a-cell", "a-row", "a-menu", "b-beside", "b-cell", "b-row", "b-menu", "listed", "last"])
  })
})

describe("what a press sends", () => {
  test("a press with nothing left open sends the input drawn, whole", () => {
    const press = merge({ pr: 42 }, [])
    expect(sentOf(press, openFieldsOf(press, null), {})).toEqual({ kind: "ready", input: { pr: 42 } })
  })

  test("sends the fixed part as drawn with what is typed in the open fields, each read as its field takes it", () => {
    expect(sent({ method: "rebase", size: "2", note: "ship it", draft: true, labels: '["a"]' })).toEqual({ kind: "ready", input: { pr: 42, method: "rebase", size: 2, note: "ship it", draft: true, labels: ["a"] } })
  })

  test("leaves out an optional field left empty, and sends a toggle left alone as off", () => {
    expect(sent({ method: "squash" })).toEqual({ kind: "ready", input: { pr: 42, method: "squash", draft: false } })
  })

  test("says in words what is still missing or does not read, and sends nothing", () => {
    expect([sent({}), sent({ method: "merge" }), sent({ method: "squash", labels: "[a" })]).toEqual([
      { kind: "unready", words: "Pick one for method." },
      { kind: "unready", words: "Pick one for method." },
      { kind: "unready", words: "labels takes JSON, and what is typed in it is not JSON." },
    ])
  })

  test("a field the tool does not take, or a tool not loaded, is said in words and nothing is sent", () => {
    const ghost = merge({ pr: 42 }, ["colour"])
    expect([sentOf(ghost, openFieldsOf(ghost, TAKEN), {}), sentOf(ghost, openFieldsOf(ghost, null), {})]).toEqual([
      { kind: "unready", words: "pr.merge takes no field colour, so this press cannot be sent." },
      { kind: "unready", words: "No tool pr.merge is loaded where this board runs, so this press cannot be filled in." },
    ])
  })
})
