import { expect, test } from "bun:test"
import type { BoardOp, BoardReadBoard } from "tend"
import { decodeBoardShape } from "../../packages/boards/src/board-geometry"
import { applyBoardPatch } from "../../apps/daemon/src/sessions/session-boards"
import { mermaidFlowchart } from "./mermaid-flowchart"

type Shape = Extract<BoardOp, { op: "add" }>["shape"]
const existing = (): BoardReadBoard => ({ revision: 12, shapes: [
  { id: "personal-note", kind: "text", x: -500, y: 20, text: "Do not replace" },
] })
const options = () => ({
  destination: { context: "design", board: "architecture" }, board: existing(),
  namespace: "review1", origin: { x: 100, y: 200 },
})
const diagram = `flowchart TD
  A[Receive request] --> B{Valid?}
  B -->|yes| C[Publish]
  B -->|no| D[Revise]
  D --> A
`

test("converts labeled branches and a cycle to editable native nodes and bound arrows", () => {
  const input = options()
  const before = structuredClone(input)
  const plan = mermaidFlowchart(diagram, input)
  expect(plan.basedOnRevision).toBe(12)
  expect(plan.patch.context).toBe("design")
  expect(plan.patch.board).toBe("architecture")
  expect(plan.patch.ops).toHaveLength(8)
  const shapes = plan.patch.ops.map(op => {
    expect(op.op).toBe("add")
    if (op.op !== "add") throw new Error("only additions allowed")
    return decodeBoardShape(op.shape, "result", detail => { throw new Error(detail) })
  })
  expect(shapes.filter(shape => shape.kind !== "arrow").map(shape => "text" in shape && shape.text))
    .toEqual(["Receive request", "Valid?", "Publish", "Revise"])
  expect(shapes.find(shape => shape.id === "review1:node:B")?.kind).toBe("diamond")
  expect(shapes.filter(shape => shape.kind === "arrow").map(shape => [shape.from, shape.to, shape.text]))
    .toEqual([
      ["review1:node:A", "review1:node:B", undefined],
      ["review1:node:B", "review1:node:C", "yes"],
      ["review1:node:B", "review1:node:D", "no"],
      ["review1:node:D", "review1:node:A", undefined],
    ])
  // Every result is plain native geometry: a later edit is independent of the source.
  const edited: Shape[] = structuredClone(shapes)
  const first = edited[0]!
  if (first.kind !== "rect") throw new Error("expected rectangle")
  first.x += 40
  first.text = "Edited on board"
  expect(decodeBoardShape(first, "edited", detail => { throw new Error(detail) })).toEqual(first)
  expect(shapes[0]).not.toEqual(first)
  expect(input).toEqual(before)
  expect(mermaidFlowchart(diagram, input)).toEqual(plan)
})

test("lays out siblings without overlap and preserves disconnected nodes and cycles", () => {
  const { patch } = mermaidFlowchart('flowchart LR\nA[Start] --> B[One]\nA --> C[Two]\nB --> A\nZ[Separate]', options())
  const nodes = patch.ops.flatMap(op => op.op === "add" && op.shape.kind !== "arrow" ? [op.shape] : [])
  for (const node of nodes) {
    if (!("w" in node)) throw new Error("expected box")
    for (const other of nodes) {
      if (node.id === other.id || !("w" in other)) continue
      expect(node.x + node.w <= other.x || other.x + other.w <= node.x ||
        node.y + node.h <= other.y || other.y + other.h <= node.y).toBe(true)
    }
  }
  expect(nodes).toHaveLength(4)
})

test("refuses unsupported or incomplete diagrams without altering the destination", () => {
  const input = options()
  const before = structuredClone(input)
  for (const source of ["", "sequenceDiagram", "flowchart TD\nA --> B", "flowchart TD\nA[X]\nA[Y]",
    "flowchart TD\nA[X]\nclick A callback", "flowchart TD\nA[X]\nstyle A fill:red",
    "flowchart TD\nA[<script>alert(1)</script>]", "flowchart TD\nA[X] --> B[Y] --> C[Z]",
    "flowchart TD\nsubgraph S", "flowchart TD\nA[X] -.-> B[Y]", "flowchart TD\nA[X]\n%% comment",
  ]) expect(() => mermaidFlowchart(source, input)).toThrow()
  expect(input).toEqual(before)
})

test("refuses ID collisions, partial board reads and oversized diagrams before returning a patch", () => {
  const input = options()
  const first = mermaidFlowchart(diagram, input)
  const shapes = first.patch.ops.flatMap(op => op.op === "add" ? [op.shape] : [])
  expect(() => mermaidFlowchart(diagram, { ...input, board: { revision: 13, shapes } })).toThrow("collision")
  expect(() => mermaidFlowchart(diagram, { ...input, board: { revision: 12, unchanged: true } })).toThrow("full board")
  expect(() => mermaidFlowchart(diagram, { ...input, origin: { x: Infinity, y: 0 } })).toThrow()
  expect(() => mermaidFlowchart(diagram, { ...input, namespace: "" })).toThrow()
  expect(() => mermaidFlowchart(`flowchart TD\n${Array.from({ length: 81 }, (_, n) => `N${n}[Node]`).join("\n")}`, input)).toThrow("80")
})

test("keeps a self-cycle visible and accepts plain quoted labels and ellipse nodes", () => {
  const plan = mermaidFlowchart('flowchart TD; A("Retry later") -->|again| A', options())
  const [node, edge] = plan.patch.ops
  expect(node).toMatchObject({ op: "add", shape: { kind: "ellipse", text: "Retry later" } })
  expect(edge).toMatchObject({ op: "add", shape: { kind: "arrow", from: "review1:node:A", to: "review1:node:A", text: "again", route: "hand" } })
  if (edge?.op !== "add" || edge.shape.kind !== "arrow") throw new Error("expected arrow")
  expect(edge.shape.points?.length).toBeGreaterThan(1)
})

test("refuses overlapping duplicate edges and preserves existing content on a normal insertion", () => {
  const input = options()
  expect(() => mermaidFlowchart('flowchart TD\nA[X] --> B[Y]\nA -->|again| B', input)).toThrow("duplicate")
  const plan = mermaidFlowchart('flowchart TD\nA[X]', input)
  if (!("shapes" in input.board)) throw new Error("expected full board")
  const inserted = [...input.board.shapes, ...plan.patch.ops.flatMap(op => op.op === "add" ? [op.shape] : [])]
  expect(inserted[0]).toEqual({ id: "personal-note", kind: "text", x: -500, y: 20, text: "Do not replace" })
  expect(inserted).toHaveLength(2)
})

test("the existing pure board patcher inserts and independently edits the converted drawing", () => {
  const input = options()
  if (!("shapes" in input.board)) throw new Error("expected full board")
  const plan = mermaidFlowchart(diagram, input)
  const original = { architecture: input.board }
  const inserted = applyBoardPatch(original, "architecture", plan.patch.ops, () => false)!
  const changed = applyBoardPatch(inserted, "architecture", [
    { op: "set", id: "review1:node:A", fields: { x: 40, text: "Changed independently" } },
    { op: "set", id: "review1:edge:1", fields: { text: "approved" } },
  ], () => false)!
  expect(changed.architecture!.revision).toBe(14)
  expect(changed.architecture!.shapes.find(shape => shape.id === "personal-note")).toEqual(input.board.shapes[0])
  expect(changed.architecture!.shapes.find(shape => shape.id === "review1:node:A"))
    .toMatchObject({ x: 40, text: "Changed independently" })
  expect(changed.architecture!.shapes.find(shape => shape.id === "review1:edge:1"))
    .toMatchObject({ from: "review1:node:B", to: "review1:node:C", text: "approved" })
  expect(inserted.architecture!.shapes.find(shape => shape.id === "review1:node:A"))
    .toMatchObject({ text: "Receive request" })
  expect(original.architecture.shapes).toHaveLength(1)
})
