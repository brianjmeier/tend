import { expect, test } from "bun:test"
import type { BoardReadBoard } from "../../../tend/src/handle"
import { applyBoardPatch } from "../../../../apps/daemon/src/sessions/session-boards"
import { mermaidEr, readEr } from "./mermaid-er"
import { erSource, reviseEr } from "./mermaid-er-revision"

const destination = { station: "design", board: "schema" } as const
const source = `erDiagram
  CUSTOMER ||--o{ ORDER : places
  CUSTOMER ||--|| CUSTOMER : refers
  CUSTOMER {
    string driversLicense PK "The license #"
  }
  ORDER {
    int orderNumber PK
  }`
type FullBoard = Extract<BoardReadBoard, { shapes: unknown }>

const inserted = (): FullBoard => {
  const empty: FullBoard = { revision: 0, shapes: [{ id: "note", kind: "text", x: -400, y: 0, text: "Keep this" }] }
  const plan = mermaidEr(source, { destination, board: empty, namespace: "schema", origin: { x: 100, y: 100 } })
  return applyBoardPatch({ schema: empty }, "schema", plan.patch.ops, () => false, { artifacts: "agent" })!.schema!
}

const edited = (): FullBoard => {
  const board = inserted()
  const loop = board.shapes.find(shape => shape.kind === "arrow")
  const relation = board.shapes.find(shape => shape.kind === "line")
  if (loop?.kind !== "arrow") throw new Error("expected self-loop")
  if (relation?.kind !== "line") throw new Error("expected relationship line")
  return applyBoardPatch({ schema: board }, "schema", [
    { op: "set", id: "schema:0:er:node:CUSTOMER", fields: { x: 650, y: 50, color: "green" } },
    { op: "link", id: "schema:0:er:node:CUSTOMER", session: "sess-1" },
    { op: "set", id: relation.id, fields: { color: "accent", toHead: "triangle" } },
    { op: "set", id: loop.id, fields: { points: [{ x: 760, y: 90 }, { x: 770, y: 20 }, { x: 700, y: 10 }] } },
  ], session => session === "sess-1", { artifacts: "agent" })!.schema!
}

const shapeOf = (board: FullBoard, id: string) => board.shapes.find(shape => shape.id === id)

test("native ER readback spells canonical source and reports hand facts beside it", () => {
  const board = edited()
  const read = erSource(board, "schema")
  expect(read.source.startsWith("erDiagram\n")).toBe(true)
  expect(read.source).toContain("CUSTOMER ||--o{ ORDER : places")
  expect(read.source).toContain("string driversLicense PK \"The license #\"")
  expect(readEr(read.source).graph.entities.map(entity => entity.id)).toEqual(["CUSTOMER", "ORDER"])
  expect(read.unsaid).toContain("CUSTOMER is green")
  expect(read.unsaid).toContain("CUSTOMER is linked to session sess-1")
  expect(read.unsaid).toContain("CUSTOMER to ORDER is accent")
  expect(read.unsaid).toContain("CUSTOMER to ORDER has ends none → triangle")
  expect(read.unsaid.some(note => note.includes("moved"))).toBe(true)
  expect(read.unsaid.some(note => note.includes("routed by hand"))).toBe(true)
})

test("untouched ER readback reparses to the same native shapes", () => {
  const board = inserted()
  const read = erSource(board, "schema")
  const replanned = mermaidEr(read.source, {
    destination, board: { revision: 0, shapes: [] }, namespace: "schema", origin: { x: 100, y: 100 },
  })
  const reparsed = replanned.patch.ops.flatMap(op => op.op === "add" ? [op.shape] : [])
  expect(reparsed).toEqual(board.shapes.filter(shape => shape.id.startsWith("schema:")))
})

test("disconnected ER entities read back with the axis that reproduces their layout", () => {
  for (const direction of ["TB", "LR"] as const) {
    const empty: FullBoard = { revision: 0, shapes: [] }
    const source = `erDiagram\n  direction ${direction}\n  A\n  B\n  C`
    const plan = mermaidEr(source, { destination, board: empty, namespace: "schema", origin: { x: 40, y: 80 } })
    const board = applyBoardPatch({ schema: empty }, "schema", plan.patch.ops, () => false, { artifacts: "agent" })!.schema!
    const read = erSource(board, "schema")
    const again = mermaidEr(read.source, { destination, board: empty, namespace: "schema", origin: { x: 40, y: 80 } })
    expect({ direction, source: read.source, shapes: again.patch.ops.flatMap(op => op.op === "add" ? [op.shape] : []) })
      .toEqual({ direction, source: expect.any(String), shapes: board.shapes })
    expect(reviseEr(read.source, { destination, board, namespace: "schema" }).patch.ops).toEqual([])
  }
})

test("readback source is an empty patch; an attribute rename keeps position, colour, link and hand route", () => {
  const board = edited()
  const read = erSource(board, "schema")
  const same = reviseEr(read.source, { destination, board, namespace: "schema" })
  expect(same.patch.ops).toEqual([])
  expect(same.unchanged).toBe(true)
  const changed = reviseEr(read.source.replace("driversLicense", "licenseNumber"), { destination, board, namespace: "schema" })
  expect(changed.patch.ops.filter(op => op.op === "replace")).toHaveLength(1)
  const after = applyBoardPatch({ schema: board }, "schema", changed.patch.ops, () => false, { artifacts: "agent" })!.schema!
  expect(shapeOf(after, "schema:0:er:node:CUSTOMER")).toMatchObject({
    x: 650, y: 50, color: "green", link: { session: "sess-1" },
    text: "CUSTOMER\nstring licenseNumber PK \"The license #\"",
  })
  const beforeLoop = board.shapes.find(shape => shape.kind === "arrow")!
  expect(shapeOf(after, beforeLoop.id)).toEqual(beforeLoop)
  const beforeRelation = board.shapes.find(shape => shape.kind === "line")!
  expect(shapeOf(after, beforeRelation.id)).toEqual(beforeRelation)
  expect(shapeOf(board, "schema:0:er:node:CUSTOMER")).toMatchObject({ text: expect.stringContaining("driversLicense") })
})

test("new ER entities and relationships are additions, removed relationships leave ordinary shapes alone", () => {
  const board = inserted()
  const next = `${source}\n  ORDER ||--o{ ITEM : contains\n  ITEM`
  const plan = reviseEr(next, { destination, board, namespace: "schema" })
  expect(plan.summary.added).toBe(2)
  const grown = applyBoardPatch({ schema: board }, "schema", plan.patch.ops, () => false, { artifacts: "agent" })!.schema!
  expect(shapeOf(grown, "schema:0:er:node:ITEM")).toMatchObject({ kind: "rect", text: "ITEM" })
  expect(shapeOf(grown, "note")).toEqual(shapeOf(board, "note"))
  const shrunk = reviseEr(source, { destination, board: grown, namespace: "schema" })
  expect(shrunk.summary.removed).toBe(2)
  expect(shrunk.patch.ops.filter(op => op.op === "remove")).toEqual([
    { op: "remove", id: expect.stringContaining(":edge:") },
    { op: "remove", id: "schema:0:er:node:ITEM" },
  ])
  const restored = applyBoardPatch({ schema: grown }, "schema", shrunk.patch.ops, () => false, { artifacts: "agent" })!.schema!
  expect(restored.shapes).toEqual(board.shapes)
})

test("a relationship relabel keeps hand colour, ends and self-loop route under stable IDs", () => {
  const board = edited()
  const source = erSource(board, "schema").source
  const plan = reviseEr(source.replace("places", "orders").replace("refers", "links"), { destination, board, namespace: "schema" })
  expect(plan.summary.changed).toBe(2)
  const after = applyBoardPatch({ schema: board }, "schema", plan.patch.ops, () => false, { artifacts: "agent" })!.schema!
  const oldLine = board.shapes.find(shape => shape.kind === "line")!
  const oldLoop = board.shapes.find(shape => shape.kind === "arrow")!
  if (oldLoop.kind !== "arrow") throw new Error("expected loop")
  expect(shapeOf(after, oldLine.id)).toMatchObject({ id: oldLine.id, color: "accent", toHead: "triangle", text: "1 orders 0..*" })
  expect(shapeOf(after, oldLoop.id)).toMatchObject({ id: oldLoop.id, points: oldLoop.points, text: "1 links 1" })
})

test("changing identification to optional keeps a styled relationship and reads back as dashed", () => {
  const board = edited()
  const next = erSource(board, "schema").source.replace("CUSTOMER ||--o{ ORDER", "CUSTOMER ||..o{ ORDER")
  const plan = reviseEr(next, { destination, board, namespace: "schema" })
  const after = applyBoardPatch({ schema: board }, "schema", plan.patch.ops, () => false, { artifacts: "agent" })!.schema!
  const before = board.shapes.find(shape => shape.kind === "line")!
  expect(shapeOf(after, before.id)).toMatchObject({ id: before.id, color: "accent", toHead: "triangle", dash: true })
  expect(erSource(after, "schema").source).toContain("CUSTOMER ||..o{ ORDER")
})

test("the ER lens refuses edits it cannot spell, naming the shape and board.patch", () => {
  const board = inserted()
  const malformed = applyBoardPatch({ schema: board }, "schema", [
    { op: "set", id: "schema:0:er:node:CUSTOMER", fields: { text: "CUSTOMER\nnot an attribute" } },
  ], () => false, { artifacts: "agent" })!.schema!
  expect(() => erSource(malformed, "schema")).toThrow("schema:0:er:node:CUSTOMER")
  expect(() => erSource(malformed, "schema")).toThrow("board.patch")
  const rewired = applyBoardPatch({ schema: board }, "schema", [
    { op: "add", shape: { id: "foreign", kind: "rect", x: 900, y: 0, w: 100, h: 50, text: "Outside" } },
    { op: "set", id: board.shapes.find(shape => shape.kind === "line")!.id, fields: { to: "foreign" } },
  ], () => false, { artifacts: "agent" })!.schema!
  const line = board.shapes.find(shape => shape.kind === "line")!
  expect(() => erSource(rewired, "schema")).toThrow(line.id)
  expect(() => reviseEr(source, { destination, board: rewired, namespace: "schema" })).toThrow("board.patch")
})

test("a hand-deleted first parallel relationship reads back without renumbering the survivor", () => {
  const pair = `erDiagram\nA ||--o{ B : first\nA ||--o{ B : second`
  const empty: FullBoard = { revision: 0, shapes: [] }
  const plan = mermaidEr(pair, { destination, board: empty, namespace: "schema", origin: { x: 0, y: 0 } })
  const board = applyBoardPatch({ schema: empty }, "schema", plan.patch.ops, () => false, { artifacts: "agent" })!.schema!
  const lines = board.shapes.filter(shape => shape.kind === "line")
  const withOne = applyBoardPatch({ schema: board }, "schema", [{ op: "remove", id: lines[0]!.id }], () => false, { artifacts: "agent" })!.schema!
  const read = erSource(withOne, "schema")
  expect(read.source).toContain("A ||--o{ B : second")
  expect(reviseEr(read.source, { destination, board: withOne, namespace: "schema" }).patch.ops).toEqual([])
})

test("reordering two relationships on one pair changes their source order and replaces their identities", () => {
  const first = "erDiagram\nA ||--|| B : first\nA ||--|| B : second"
  const swapped = "erDiagram\nA ||--|| B : second\nA ||--|| B : first"
  const empty: FullBoard = { revision: 0, shapes: [] }
  const inserted = mermaidEr(first, { destination, board: empty, namespace: "schema", origin: { x: 0, y: 0 } })
  const board = applyBoardPatch({ schema: empty }, "schema", inserted.patch.ops, () => false, { artifacts: "agent" })!.schema!
  const plan = reviseEr(swapped, { destination, board, namespace: "schema" })
  expect(plan.unchanged).toBe(false)
  expect(plan.summary).toMatchObject({ removed: 1, added: 1 })
  expect(plan.patch.ops.map(op => op.op)).toEqual(["remove", "add"])
  const after = applyBoardPatch({ schema: board }, "schema", plan.patch.ops, () => false, { artifacts: "agent" })!.schema!
  expect(erSource(after, "schema").source).toContain("A ||--|| B : second\n  A ||--|| B : first")
  const second = board.shapes.find(shape => shape.kind === "line" && shape.text === "1 second 1")!
  const firstAt = board.shapes.findIndex(shape => shape.kind === "line")
  const handReordered = applyBoardPatch({ schema: board }, "schema", [
    { op: "remove", id: second.id }, { op: "add", shape: second, at: firstAt },
  ], () => false, { artifacts: "agent" })!.schema!
  const fromHand = erSource(handReordered, "schema").source
  expect(fromHand).toContain("A ||--|| B : second\n  A ||--|| B : first")
  expect(reviseEr(fromHand, { destination, board: handReordered, namespace: "schema" }).patch.ops).toEqual([])
  const reorderedAndRenamed = reviseEr("erDiagram\nA ||--|| B : second\nA ||--|| B : third", { destination, board, namespace: "schema" })
  const afterRename = applyBoardPatch({ schema: board }, "schema", reorderedAndRenamed.patch.ops, () => false, { artifacts: "agent" })!.schema!
  expect(erSource(afterRename, "schema").source).toContain("A ||--|| B : second\n  A ||--|| B : third")
})

test("deleting and restoring the first parallel relationship preserves the second's hand identity", () => {
  const both = "erDiagram\nA ||--|| B : first\nA ||--|| B : second"
  const onlySecond = "erDiagram\nA ||--|| B : second"
  const empty: FullBoard = { revision: 0, shapes: [] }
  const inserted = mermaidEr(both, { destination, board: empty, namespace: "schema", origin: { x: 0, y: 0 } })
  const board = applyBoardPatch({ schema: empty }, "schema", inserted.patch.ops, () => false, { artifacts: "agent" })!.schema!
  const second = board.shapes.find(shape => shape.kind === "line" && shape.text === "1 second 1")!
  if (second.kind !== "line") throw new Error("expected the second relationship line")
  const coloured = applyBoardPatch({ schema: board }, "schema", [{ op: "set", id: second.id, fields: { color: "green" } }], () => false, { artifacts: "agent" })!.schema!
  const removed = reviseEr(onlySecond, { destination, board: coloured, namespace: "schema" })
  const afterRemoval = applyBoardPatch({ schema: coloured }, "schema", removed.patch.ops, () => false, { artifacts: "agent" })!.schema!
  expect(afterRemoval.shapes.filter(shape => shape.kind === "line")).toEqual([{ ...second, color: "green" }])
  expect(erSource(afterRemoval, "schema").source).toContain("A ||--|| B : second")

  const handRemoved = applyBoardPatch({ schema: coloured }, "schema", [{ op: "remove", id: board.shapes.find(shape => shape.kind === "line" && shape.text === "1 first 1")!.id }], () => false, { artifacts: "agent" })!.schema!
  const restored = reviseEr(both, { destination, board: handRemoved, namespace: "schema" })
  const afterRestore = applyBoardPatch({ schema: handRemoved }, "schema", restored.patch.ops, () => false, { artifacts: "agent" })!.schema!
  expect(afterRestore.shapes.find(shape => shape.id === second.id)).toEqual({ ...second, color: "green" })
  expect(erSource(afterRestore, "schema").source).toContain("A ||--|| B : first\n  A ||--|| B : second")
})

test("quoted Unicode entity names and display aliases survive native readback", () => {
  const text = `erDiagram\n"Driver 司机" ||--|| a["Customer Account"] : serves`
  const empty: FullBoard = { revision: 0, shapes: [] }
  const plan = mermaidEr(text, { destination, board: empty, namespace: "schema", origin: { x: 0, y: 0 } })
  const board = applyBoardPatch({ schema: empty }, "schema", plan.patch.ops, () => false, { artifacts: "agent" })!.schema!
  const read = erSource(board, "schema")
  expect(read.source).toContain('"Driver 司机" ||--|| a : serves')
  expect(read.source).toContain('a["Customer Account"]')
  expect(reviseEr(read.source, { destination, board, namespace: "schema" }).patch.ops).toEqual([])
})

test("a non-identifying native line reads back with the two dots", () => {
  const text = `erDiagram\nA }o..o{ B : is`
  const empty: FullBoard = { revision: 0, shapes: [] }
  const plan = mermaidEr(text, { destination, board: empty, namespace: "schema", origin: { x: 0, y: 0 } })
  const board = applyBoardPatch({ schema: empty }, "schema", plan.patch.ops, () => false, { artifacts: "agent" })!.schema!
  const read = erSource(board, "schema")
  expect(read.source).toContain("A }o..o{ B : is")
  expect(reviseEr(read.source, { destination, board, namespace: "schema" }).patch.ops).toEqual([])
})
