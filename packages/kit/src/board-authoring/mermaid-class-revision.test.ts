import { expect, test } from "bun:test"
import type { BoardReadBoard } from "../../../tend/src/handle"
import { applyBoardPatch } from "../../../../apps/daemon/src/sessions/session-boards"
import { lineHeadsOf } from "../../../boards/src/board-line-ends"
import { mermaidClass } from "./mermaid-class"
import { readClassDiagram } from "./mermaid-class-reader"
import { classSource, reviseClass } from "./mermaid-class-revision"

type FullBoard = Extract<BoardReadBoard, { shapes: unknown }>
const destination = { station: "design", board: "classes" } as const
const source = `classDiagram
  direction TB
  class Animal["Living thing"] {
    <<abstract>>
    +String name
    +move()$ void
  }
  class Duck~Bird~ {
    -List~int~ ids
    +quack()*
  }
  Animal "1" <|-- "*" Duck : includes
  Duck ..> Animal : uses`
const empty: FullBoard = { revision: 0, shapes: [] }
const insert = (text = source): FullBoard => {
  const plan = mermaidClass(text, { destination, board: empty, namespace: "zoo", origin: { x: 100, y: 200 } })
  return applyBoardPatch({ classes: empty }, "classes", plan.patch.ops, () => true, { artifacts: "agent" })!.classes!
}
const own = (board: FullBoard) => board.shapes.filter(shape => shape.id.startsWith("zoo:"))

test("native classes read back as canonical source that reparses to the same boxes, relation ends, dash and labels", () => {
  const board = insert()
  const read = classSource(board, "zoo")
  expect(read.source).toContain('class Animal["Living thing"]')
  expect(read.source).toContain("class Duck~Bird~")
  expect(read.source).toContain("+move()$ void")
  expect(read.source).toContain('Animal "1" <|-- "*" Duck : includes')
  expect(read.source).toContain("Duck ..> Animal : uses")
  expect(readClassDiagram(read.source).graphs[0]!.nodes.map(node => node.id)).toEqual(["Animal", "Duck"])
  const again = mermaidClass(read.source, { destination, board: empty, namespace: "zoo", origin: { x: 100, y: 200 } })
  const replayed = applyBoardPatch({ classes: empty }, "classes", again.patch.ops, () => true, { artifacts: "agent" })!.classes!
  expect(own(replayed)).toEqual(own(board))
  expect(reviseClass(read.source, { destination, board, namespace: "zoo" }).patch.ops).toEqual([])
})

test("each relation spelling, including two-way ends, reads back with its native end and stroke", () => {
  for (const spelling of ["<|--", "*--", "o--", "-->", "--", "..>", "..|>", "..", "<|--|>", "*--*", "<-->"]) {
    const board = insert(`classDiagram\n A ${spelling} B`)
    const read = classSource(board, "zoo")
    expect(read.source).toContain(`A ${spelling} B`)
    expect(reviseClass(read.source, { destination, board, namespace: "zoo" }).unchanged).toBe(true)
  }
})

test("all four directions survive cycles and disconnected classes in native IDs", () => {
  for (const direction of ["TB", "BT", "LR", "RL"] as const) {
    for (const body of ["A --> B\n B --> A", "class A\n class B\n class C"]) {
      const board = insert(`classDiagram\n direction ${direction}\n ${body}`)
      const read = classSource(board, "zoo")
      expect(read.source).toContain(`direction ${direction}`)
      const replay = mermaidClass(read.source, { destination, board: empty, namespace: "zoo", origin: { x: 100, y: 200 } })
      const replayed = applyBoardPatch({ classes: empty }, "classes", replay.patch.ops, () => true, { artifacts: "agent" })!.classes!
      expect(own(replayed)).toEqual(own(board))
      expect(reviseClass(read.source, { destination, board, namespace: "zoo" }).patch.ops).toEqual([])
    }
  }
})

test("a namespace with conflicting native direction IDs refuses, while a source direction change replaces its identities", () => {
  const board = insert("classDiagram\n direction BT\n A --> B")
  const mixed = applyBoardPatch({ classes: board }, "classes", [{
    op: "add", shape: { id: "zoo:0:class:RL:C", kind: "rect", x: 600, y: 0, w: 96, h: 44, text: "C" },
  }], () => true, { artifacts: "agent" })!.classes!
  expect(() => classSource(mixed, "zoo")).toThrow("disagrees")
  const plan = reviseClass("classDiagram\n direction RL\n A --> B", { destination, board, namespace: "zoo" })
  const changed = applyBoardPatch({ classes: board }, "classes", plan.patch.ops, () => true, { artifacts: "agent" })!.classes!
  expect(classSource(changed, "zoo").source).toContain("direction RL")
  expect(reviseClass(classSource(changed, "zoo").source, { destination, board: changed, namespace: "zoo" }).patch.ops).toEqual([])
})

test("documented cardinalities are reversible; arbitrary quoted cardinalities refuse before drawing", () => {
  for (const relation of [
    'Customer "1" --> "*" Ticket',
    'Student "1" --> "1..*" Course',
    'Galaxy --> "many" Star : Contains',
  ]) {
    const board = insert(`classDiagram\n ${relation}`)
    const read = classSource(board, "zoo")
    expect(read.source).toContain(relation)
    expect(reviseClass(read.source, { destination, board, namespace: "zoo" }).patch.ops).toEqual([])
  }
  expect(() => insert('classDiagram\n A "many cars" --> B : owns')).toThrow("cardinality")
  expect(() => insert('classDiagram\n A "arbitrary" --> B : owns')).toThrow("cardinality")
  expect(() => insert('classDiagram\n A --> B : many')).toThrow("ambiguous")
  expect(() => insert('classDiagram\n A --> "many" B')).toThrow("cardinality")
  expect(() => insert('classDiagram\n A --> B : 1 owns')).toThrow("ambiguous")
  const left = insert('classDiagram\n A "1" --> B : 1 owns')
  const leftRead = classSource(left, "zoo")
  expect(leftRead.source).toContain('A "1" --> B : 1 owns')
  expect(reviseClass(leftRead.source, { destination, board: left, namespace: "zoo" }).patch.ops).toEqual([])
})

test("member revision preserves hand geometry, colour, link and route, and lists them in unsaid", () => {
  const board = insert()
  const arrow = own(board).find(shape => shape.kind === "arrow" && shape.text === "uses")!
  const hand = applyBoardPatch({ classes: board }, "classes", [
    { op: "set", id: "zoo:0:class:TB:Animal", fields: { x: 500, y: 40, color: "green" } },
    { op: "link", id: "zoo:0:class:TB:Animal", session: "s-1" },
    { op: "set", id: arrow.id, fields: { color: "accent", points: [{ x: 500, y: 0 }, { x: 400, y: 0 }] } },
  ], session => session === "s-1", { artifacts: "agent" })!.classes!
  const read = classSource(hand, "zoo")
  expect(read.unsaid.join("\n")).toContain("Animal is green")
  expect(read.unsaid.join("\n")).toContain("Animal is linked")
  expect(read.unsaid.join("\n")).toContain("moved")
  expect(read.unsaid.join("\n")).toContain("routed by hand")
  const plan = reviseClass(read.source.replace("+String name", "+String fullName"), { destination, board: hand, namespace: "zoo" })
  expect(plan.summary.changed).toBe(1)
  const after = applyBoardPatch({ classes: hand }, "classes", plan.patch.ops, session => session === "s-1", { artifacts: "agent" })!.classes!
  expect(after.shapes.find(shape => shape.id === "zoo:0:class:TB:Animal")).toMatchObject({ x: 500, y: 40, color: "green", link: { session: "s-1" }, text: expect.stringContaining("+String fullName") })
  expect(after.shapes.find(shape => shape.id === arrow.id)).toEqual(hand.shapes.find(shape => shape.id === arrow.id))
})

test("relation relabel and dash change keep its bound id, colour and hand route", () => {
  const board = insert("classDiagram\n A --> B : owns")
  const edge = own(board).find(shape => shape.kind === "arrow")!
  const hand = applyBoardPatch({ classes: board }, "classes", [{ op: "set", id: edge.id, fields: { color: "amber", points: [{ x: 130, y: 100 }, { x: 240, y: 100 }] } }], () => true, { artifacts: "agent" })!.classes!
  const plan = reviseClass("classDiagram\n A ..> B : uses", { destination, board: hand, namespace: "zoo" })
  expect(plan.summary.changed).toBe(1)
  const after = applyBoardPatch({ classes: hand }, "classes", plan.patch.ops, () => true, { artifacts: "agent" })!.classes!
  expect(after.shapes.find(shape => shape.id === edge.id)).toMatchObject({ id: edge.id, color: "amber", dash: true, text: "uses", points: [{ x: 130, y: 100 }, { x: 240, y: 100 }] })
  const stroke = after.shapes.find(shape => shape.id === edge.id)!
  if (stroke.kind !== "arrow") throw new Error("expected arrow")
  expect(lineHeadsOf(stroke)).toEqual({ from: "none", to: "arrow" })
})

test("an unspellable box member or a relation rewired to a foreign shape refuses and names its shape", () => {
  const board = insert()
  const malformed = applyBoardPatch({ classes: board }, "classes", [{ op: "set", id: "zoo:0:class:TB:Animal", fields: { text: "Animal\nnot a valid member line here" } }], () => true, { artifacts: "agent" })!.classes!
  expect(() => classSource(malformed, "zoo")).toThrow("zoo:0:class:TB:Animal")
  expect(() => classSource(malformed, "zoo")).toThrow("board.patch")
  const edge = own(board).find(shape => shape.kind === "arrow")!
  const rewired = applyBoardPatch({ classes: board }, "classes", [
    { op: "add", shape: { id: "foreign", kind: "rect", x: 900, y: 0, w: 100, h: 50, text: "Outside" } },
    { op: "set", id: edge.id, fields: { to: "foreign" } },
  ], () => true, { artifacts: "agent" })!.classes!
  expect(() => classSource(rewired, "zoo")).toThrow(edge.id)
  expect(() => reviseClass(source, { destination, board: rewired, namespace: "zoo" })).toThrow("board.patch")
})

test("new and removed classes and bound relations patch only their own shapes", () => {
  const board = insert("classDiagram\n A --> B")
  const expanded = reviseClass("classDiagram\n A --> B\n B --> C", { destination, board, namespace: "zoo" })
  expect(expanded.summary.added).toBe(2)
  const after = applyBoardPatch({ classes: board }, "classes", expanded.patch.ops, () => true, { artifacts: "agent" })!.classes!
  expect(after.shapes.some(shape => shape.id === "zoo:0:class:TB:C")).toBe(true)
  const shrunk = reviseClass("classDiagram\n A --> B", { destination, board: after, namespace: "zoo" })
  expect(shrunk.patch.ops.filter(op => op.op === "remove").map(op => op.op === "remove" ? op.id : "")).toEqual([expect.stringContaining(":relation:"), "zoo:0:class:TB:C"])
})

test("parallel relation identity follows the ordered pair and surviving occurrence", () => {
  const both = "classDiagram\n A --> B : first\n A --> B : second"
  const board = insert(both)
  const second = own(board).find(shape => shape.kind === "arrow" && shape.text === "second")!
  const coloured = applyBoardPatch({ classes: board }, "classes", [{ op: "set", id: second.id, fields: { color: "green" } }], () => true, { artifacts: "agent" })!.classes!
  const removed = reviseClass("classDiagram\n A --> B : second", { destination, board: coloured, namespace: "zoo" })
  const after = applyBoardPatch({ classes: coloured }, "classes", removed.patch.ops, () => true, { artifacts: "agent" })!.classes!
  expect(after.shapes.find(shape => shape.id === second.id)).toMatchObject({ color: "green", text: "second" })
  const read = classSource(after, "zoo")
  expect(read.source).toContain("A --> B : second")
  expect(reviseClass(read.source, { destination, board: after, namespace: "zoo" }).patch.ops).toEqual([])

  const restored = reviseClass(both, { destination, board: after, namespace: "zoo" })
  const withBoth = applyBoardPatch({ classes: after }, "classes", restored.patch.ops, () => true, { artifacts: "agent" })!.classes!
  expect(withBoth.shapes.find(shape => shape.id === second.id)).toMatchObject({ color: "green", text: "second" })
  expect(classSource(withBoth, "zoo").source).toContain("A --> B : first\n  A --> B : second")
  expect(reviseClass(classSource(withBoth, "zoo").source, { destination, board: withBoth, namespace: "zoo" }).patch.ops).toEqual([])

  const reordered = reviseClass("classDiagram\n A --> B : second\n A --> B : first", { destination, board, namespace: "zoo" })
  expect(reordered.summary).toMatchObject({ removed: 1, added: 1 })
  const swapped = applyBoardPatch({ classes: board }, "classes", reordered.patch.ops, () => true, { artifacts: "agent" })!.classes!
  expect(classSource(swapped, "zoo").source).toContain("A --> B : second\n  A --> B : first")
})
