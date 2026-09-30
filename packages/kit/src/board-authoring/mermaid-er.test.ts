import { expect, test } from "bun:test"
import type { BoardReadBoard } from "../../../tend/src/handle"
import { BOARD_MAX_SHAPES, decodeBoardShape, type BoardShape } from "../../../boards/src/board-geometry"
import { boardArrowRoute, routeMidpoint } from "../../../boards/src/board-geometry"
import { boardArrowLabel } from "../../../boards/src/board-layout"
import { boxTextLines } from "../../../boards/src/board-text"
import { scoreDrawing } from "../../../boards/src/drawing-scorecard"
import { applyBoardPatch } from "../../../../apps/daemon/src/sessions/session-boards"
import { mermaidEr } from "./mermaid-er"
import docsExamples from "./fixtures/mermaid-er-12-examples.json"

const options = (board: BoardReadBoard = { revision: 7, shapes: [] }) => ({
  destination: { station: "design", board: "schema" }, board, namespace: "schema", origin: { x: 100, y: 200 },
})

const shapesOf = (source: string, input = options()) => mermaidEr(source, input).patch.ops.map(op => {
  if (op.op !== "add") throw new Error("ER conversion must add native shapes")
  return decodeBoardShape(op.shape, "ER result", detail => { throw new Error(detail) })
})

test("the documented ER examples become editable entities and bound solid or dashed relationships", () => {
  const source = `erDiagram
    CUSTOMER ||--o{ ORDER : places
    ORDER ||--|{ LINE-ITEM : contains
    CUSTOMER }|..|{ DELIVERY-ADDRESS : uses
    CUSTOMER {
      string driversLicense PK "The license #"
      string(99) firstName
      string? middleName
      string carRegistrationNumber PK, FK
    }
    a["Customer Account"] ||--o| CUSTOMER : owns
    direction LR`
  const shapes = shapesOf(source)
  const boxes = shapes.filter((shape): shape is Extract<BoardShape, { kind: "rect" | "ellipse" | "diamond" }> => shape.kind === "rect")
  const lines = shapes.filter(shape => shape.kind === "line")
  expect(boxes).toHaveLength(5)
  expect(lines).toHaveLength(4)
  expect(boxes.find(box => box.id.endsWith(":node:CUSTOMER"))).toMatchObject({
    text: "CUSTOMER\nstring driversLicense PK \"The license #\"\nstring(99) firstName\nstring? middleName\nstring carRegistrationNumber PK, FK",
  })
  expect(boxes.find(box => box.id.endsWith(":node:a"))).toMatchObject({ text: "Customer Account" })
  expect(lines.map(line => [line.from, line.to, line.text, line.dash])).toEqual([
    ["schema:0:er:node:CUSTOMER", "schema:0:er:node:ORDER", "1 places 0..*", undefined],
    ["schema:0:er:node:ORDER", "schema:0:er:node:LINE-ITEM", "1 contains 1..*", undefined],
    ["schema:0:er:node:CUSTOMER", "schema:0:er:node:DELIVERY-ADDRESS", "1..* uses 1..*", true],
    ["schema:0:er:node:a", "schema:0:er:node:CUSTOMER", "1 owns 0..1", undefined],
  ])
  expect(boxes.find(box => box.id.endsWith(":node:CUSTOMER"))!.w).toBeGreaterThan(96)
  const customer = boxes.find(box => box.id.endsWith(":node:CUSTOMER"))!
  expect(boxTextLines(customer)).toEqual(customer.text!.split("\n"))
  expect(boxes.every(box => box.x >= 100 && box.y >= 200)).toBe(true)
})

test("all 25 mermaid-example fences from the exact Mermaid 12.0.0 ER docs convert or refuse by construct", () => {
  // Extracted from the official mermaid@12.0.0 tag; the fixture records its
  // source SHA-256 and each fence's heading and line for a repeatable audit.
  expect(docsExamples.provenance).toContain("mermaid@12.0.0")
  expect(docsExamples.sha256).toBe("0be2f34ff578b2d86d0429ce288e8681ef46a27d645841a5162c78d501e5441b")
  const refusal = new Map<number, string>([
    [1, "front matter"], [4, "front matter"], [6, "Markdown"],
    [15, "subgraph"], [16, "subgraph"], [17, "subgraph"], [18, "subgraph"], [19, "subgraph"], [20, "subgraph"],
    [21, "styling"], [22, "styling"], [23, "styling"], [24, "styling"], [25, "front matter"],
  ])
  expect(docsExamples.examples).toHaveLength(25)
  for (const example of docsExamples.examples) {
    const reason = refusal.get(example.index)
    if (reason !== undefined) {
      expect(() => mermaidEr(example.source, options())).toThrow(reason)
      continue
    }
    const plan = mermaidEr(example.source, options())
    expect({ case: example.index, section: example.section, native: plan.patch.ops.every(op => op.op === "add" && op.shape.kind !== "mermaid") })
      .toEqual({ case: example.index, section: example.section, native: true })
    expect(plan.unsaid.every(note => note.startsWith("not drawn: the comment %%"))).toBe(true)
  }
})

test("all cardinality symbols and their word aliases spell the same label", () => {
  const symbols = shapesOf(`erDiagram
A |o--o| B : zero one
A ||--|| B : one
A }o--o{ B : zero many
A }|--|{ B : one many`).filter(shape => shape.kind === "line")
  expect(symbols.map(shape => shape.text)).toEqual([
    "0..1 zero one 0..1", "1 one 1", "0..* zero many 0..*", "1..* one many 1..*",
  ])
  const aliases = shapesOf(`erDiagram
A one or zero to zero or one B : optional
A only one to 1 B : exact
A zero or many optionally to many(0) B : sparse
A 1+ to one or more B : plural
A one or many to many(1) B : plural again
A 0+ to zero or more B : empty`).filter(shape => shape.kind === "line")
  expect(aliases.map(shape => [shape.text, shape.dash])).toEqual([
    ["0..1 optional 0..1", undefined], ["1 exact 1", undefined],
    ["0..* sparse 0..*", true], ["1..* plural 1..*", undefined],
    ["1..* plural again 1..*", undefined], ["0..* empty 0..*", undefined],
  ])
})

test("self and parallel relationships are distinct native objects with stable namespaced IDs", () => {
  const source = `erDiagram
A ||--|| A : refers
A ||--o{ B : first
A ||--o{ B : second`
  const first = mermaidEr(source, options())
  const second = mermaidEr(source, options())
  expect(first).toEqual(second)
  const shapes = shapesOf(source)
  const loop = shapes.find(shape => shape.kind === "arrow")
  expect(loop).toMatchObject({ from: "schema:0:er:node:A", to: "schema:0:er:node:A", fromHead: "none", toHead: "none", route: "hand" })
  if (loop?.kind !== "arrow") throw new Error("self loop must carry bends")
  expect(loop.points?.length).toBeGreaterThan(0)
  const parallel = shapes.filter(shape => shape.kind === "line")
  expect(parallel).toHaveLength(2)
  expect(new Set(parallel.map(shape => shape.id)).size).toBe(2)
  const renamed = shapesOf(source.replace("first", "renamed first"))
  expect(renamed.filter(shape => shape.kind === "line").map(shape => shape.id)).toEqual(parallel.map(shape => shape.id))
})

test("a native relationship follows an independently moved entity through the ordinary board patcher", () => {
  const plan = mermaidEr("erDiagram\nA ||--o{ B : owns", options())
  const inserted = applyBoardPatch({ schema: { revision: 7, shapes: [] } }, "schema", plan.patch.ops, () => false)!.schema!
  const line = inserted.shapes.find(shape => shape.kind === "line")
  if (line?.kind !== "line") throw new Error("expected bound native line")
  const before = boardArrowRoute(line, new Map(inserted.shapes.map(shape => [shape.id, shape])))!
  const moved = applyBoardPatch({ schema: inserted }, "schema", [
    { op: "set", id: "schema:0:er:node:B", fields: { x: 800 } },
  ], () => false)!.schema!
  const changed = moved.shapes.find(shape => shape.id === line.id)
  if (changed?.kind !== "line") throw new Error("relationship must remain a line")
  const after = boardArrowRoute(changed, new Map(moved.shapes.map(shape => [shape.id, shape])))!
  expect(changed).toMatchObject({ from: "schema:0:er:node:A", to: "schema:0:er:node:B", text: "1 owns 0..*" })
  expect(after).not.toEqual(before)
  expect(inserted.shapes.find(shape => shape.id === "schema:0:er:node:B")).not.toMatchObject({ x: 800 })
})

test("direction reverses ranks, disconnected entities remain editable, and comments are reported", () => {
  for (const [direction, axis, reverse] of [["TB", "y", false], ["BT", "y", true], ["LR", "x", false], ["RL", "x", true]] as const) {
    const source = `%% an agent note\nerDiagram\nA ||--|| B : relates\nC\ndirection ${direction}`
    const plan = mermaidEr(source, options())
    expect(plan.unsaid).toEqual(["not drawn: the comment %% an agent note"])
    const boxes = plan.patch.ops.flatMap(op => op.op === "add" && op.shape.kind === "rect" ? [op.shape] : [])
    const a = boxes.find(box => box.id.endsWith(":node:A"))!
    const b = boxes.find(box => box.id.endsWith(":node:B"))!
    expect(reverse ? a[axis] > b[axis] : a[axis] < b[axis]).toBe(true)
    expect(boxes.some(box => box.id.endsWith(":node:C"))).toBe(true)
  }
})

test("a five-entity ER fixture keeps six native relationships out of other boxes", () => {
  const source = `erDiagram
    direction TB
    CUSTOMER ||--o{ ORDER : places
    ORDER ||--|{ ITEM : contains
    CUSTOMER ||--o{ ADDRESS : lives at
    ITEM }o..|| PRODUCT : references
    ADDRESS ||--o{ PRODUCT : ships
    CUSTOMER ||--|| CUSTOMER : refers
    CUSTOMER {
      string key PK
      string ref PK
    }
    ORDER {
      string salesAccountIdentifier PK
    }
    ADDRESS {
      string zip PK
      string lat PK
      string lon PK
    }
    PRODUCT {
      string productCatalogueNumber PK
      string productInventoryNumber PK
    }`
  const plan = mermaidEr(source, options({ revision: 0, shapes: [] }))
  const stored = applyBoardPatch({ schema: { revision: 0, shapes: [] } }, "schema", plan.patch.ops, () => false)!.schema!
  const score = scoreDrawing(stored)
  expect([score.nodes, score.edges, score.through]).toEqual([5, 6, 0])
  const byId = new Map(stored.shapes.map(shape => [shape.id, shape]))
  for (const line of stored.shapes) {
    if (line.kind !== "line" && line.kind !== "arrow") continue
    const route = boardArrowRoute(line, byId)!
    const label = boardArrowLabel(line, routeMidpoint(route), stored.shapes)
    const inside = (x: number, y: number) => Math.abs(x - label.x) < label.width / 2 + 1 && Math.abs(y - label.y) < label.height / 2 + 1
    const crossesLabel = route.slice(1).some((to, index) => {
      const from = route[index]!, steps = Math.max(1, Math.ceil(Math.hypot(to.x - from.x, to.y - from.y) / 2))
      return Array.from({ length: steps + 1 }, (_, step) => step / steps)
        .some(t => inside(from.x + (to.x - from.x) * t, from.y + (to.y - from.y) * t))
    })
    expect({ id: line.id, crossesLabel }).toEqual({ id: line.id, crossesLabel: false })
  }
  expect([score.strays, score.labelOverlaps, score.crossings]).toEqual([0, 0, 0])
})

test("unsupported or malformed ER source refuses in whole, with no opaque fallback", () => {
  const input = options()
  const before = structuredClone(input)
  for (const [source, reason] of [
    ["erDiagram\nA ||--o{ B : valid\nsubgraph S", "subgraph"],
    ["erDiagram\nA ||--o{ B : valid\nclassDef danger fill:#f00", "styling"],
    ["erDiagram\nA ||--o{ B : valid\naccTitle: unsupported", "configuration"],
    ["erDiagram\nA ||--o{ B : valid\n%%{init: {}}%%", "init configuration"],
    ["erDiagram\nA ||--o{ B : valid\nA {\nstring id\n", "attribute block"],
    ["erDiagram\nA ||--o{ B : valid\nA weird--o{ C : bad", "cardinality"],
    ["---\ntitle: X\n---\nerDiagram\nA", "front matter"],
    ["erDiagram\nA[**Markdown**]", "Markdown"],
    ["erDiagram\nA[\"Customer _Account_\"] ||--|| B : serves", "Markdown"],
    ["erDiagram\nA\nmindmap", "mindmap"],
    ["erDiagram\nA\ndirection XY", "direction"],
  ]) expect(() => mermaidEr(source, input)).toThrow(reason)
  expect(input).toEqual(before)
})

test("plain ER IDs with underscores are names, not Markdown emphasis", () => {
  const shapes = shapesOf("erDiagram\nLINE_ITEM_CODE ||--|| ORDER : belongs")
  expect(shapes.flatMap(shape => shape.kind === "rect" ? [shape.text] : [])).toEqual(["LINE_ITEM_CODE", "ORDER"])
  expect(shapesOf('erDiagram\n"mindmap"').flatMap(shape => shape.kind === "rect" ? [shape.text] : [])).toEqual(["mindmap"])
})

test("destination, ID, shape and operation budgets refuse before returning a patch", () => {
  const source = "erDiagram\nA ||--o{ B : has"
  const first = mermaidEr(source, options())
  const occupied = first.patch.ops.flatMap(op => op.op === "add" ? [op.shape] : [])
  expect(() => mermaidEr(source, options({ revision: 8, shapes: occupied }))).toThrow("ER diagram: shape ID collision")
  expect(() => mermaidEr(source, options({ revision: 8, unchanged: true }))).toThrow("full board")
  expect(() => mermaidEr(source, { ...options(), origin: { x: Infinity, y: 0 } })).toThrow("finite")
  const full = Array.from({ length: BOARD_MAX_SHAPES - 2 }, (_, n) => ({ id: `other${n}`, kind: "text" as const, x: n, y: -100, text: "x" }))
  expect(() => mermaidEr(source, options({ revision: 8, shapes: full }))).toThrow(`${BOARD_MAX_SHAPES} shapes`)
  expect(() => mermaidEr(`erDiagram\n${Array.from({ length: 81 }, (_, n) => `ENTITY_${n}`).join("\n")}`, options())).toThrow("80 entities")
  expect(() => mermaidEr(`erDiagram\nA\n${Array.from({ length: 200 }, () => "A ||--|| A : repeats").join("\n")}`, options()))
    .toThrow("200 native operations")
  expect(() => mermaidEr(`erDiagram\n${"A".repeat(50)}`, options())).toThrow("shape ID")
  expect(() => mermaidEr(`erDiagram\nA\n${" ".repeat(32_768)}`, options())).toThrow("source exceeds")
})
