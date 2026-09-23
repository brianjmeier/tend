import { expect, test } from "bun:test"
import type { BoardOp, BoardReadBoard } from "../../../tend/src/handle"
import { BOARD_MAX_SHAPES, decodeBoardShape } from "../../../boards/src/board-geometry"
import { boardArrowRoute, boardDrawingBounds } from "../../../boards/src/board-fit"
import { boxTextLines, fitBoxToText } from "../../../boards/src/board-text"
import { applyBoardPatch } from "../../../../apps/daemon/src/sessions/session-boards"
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
  expect(shapes.find(shape => shape.id === "review1:0:node:B")?.kind).toBe("diamond")
  expect(shapes.filter(shape => shape.kind === "arrow").map(shape => [shape.from, shape.to, shape.text]))
    .toEqual([
      ["review1:0:node:A", "review1:0:node:B", undefined],
      ["review1:0:node:B", "review1:0:node:C", "yes"],
      ["review1:0:node:B", "review1:0:node:D", "no"],
      ["review1:0:node:D", "review1:0:node:A", undefined],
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
    "flowchart TD\nA[X] --> B[Y] --> C[Z]",
    "flowchart TD\nsubgraph S", "flowchart TD\nA[X] -.-> B[Y]", "flowchart TD\nA[X]\n%% comment",
  ]) expect(() => mermaidFlowchart(source, input)).toThrow()
  expect(() => mermaidFlowchart("flowchart TD\nA[<script>alert(1)</script>]", input))
    .toThrow('in "A[<script>alert(1)</script>]"')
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
  expect(edge).toMatchObject({ op: "add", shape: { kind: "arrow", from: "review1:0:node:A", to: "review1:0:node:A", text: "again", route: "hand" } })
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
    { op: "set", id: "review1:0:node:A", fields: { x: 40, text: "Changed independently" } },
    { op: "set", id: "review1:0:edge:1", fields: { text: "approved" } },
  ], () => false)!
  expect(changed.architecture!.revision).toBe(14)
  expect(changed.architecture!.shapes.find(shape => shape.id === "personal-note")).toEqual(input.board.shapes[0])
  expect(changed.architecture!.shapes.find(shape => shape.id === "review1:0:node:A"))
    .toMatchObject({ x: 40, text: "Changed independently" })
  expect(changed.architecture!.shapes.find(shape => shape.id === "review1:0:edge:1"))
    .toMatchObject({ from: "review1:0:node:B", to: "review1:0:node:C", text: "approved" })
  expect(inserted.architecture!.shapes.find(shape => shape.id === "review1:0:node:A"))
    .toMatchObject({ text: "Receive request" })
  expect(original.architecture.shapes).toHaveLength(1)
})

test("several diagrams in one source become separate blocks in one refusable patch", () => {
  const source = `flowchart TD
A[Plan] --> B[Build]
flowchart LR
A[Read] --> B[Write]
flowchart TD
A[Done]
`
  const plan = mermaidFlowchart(source, options())
  const boxes = plan.patch.ops.flatMap(op => op.op === "add" && op.shape.kind !== "arrow" && "w" in op.shape ? [op.shape] : [])
  /* The same node IDs in different diagrams are told apart by the diagram index. */
  expect(boxes.map(box => box.id)).toEqual([
    "review1:0:node:A", "review1:0:node:B",
    "review1:1:node:A", "review1:1:node:B",
    "review1:2:node:A",
  ])
  const block = (index: number) => boxes.filter(box => box.id.startsWith(`review1:${index}:`))
  const bottom = (index: number) => Math.max(...block(index).map(box => box.y + box.h))
  const right = (index: number) => Math.max(...block(index).map(box => box.x + box.w))
  /* A TD block is followed below it; an LR block is followed to its right. */
  expect(Math.min(...block(1).map(box => box.y))).toBe(bottom(0) + 120)
  expect(Math.min(...block(1).map(box => box.x))).toBe(100)
  expect(Math.min(...block(2).map(box => box.x))).toBe(right(1) + 120)
  /* No block overlaps another, and the extent covers them all. */
  for (const box of boxes) {
    for (const other of boxes) {
      if (box.id === other.id) continue
      expect(box.x + box.w <= other.x || other.x + other.w <= box.x ||
        box.y + box.h <= other.y || other.y + other.h <= box.y).toBe(true)
    }
  }
  expect(plan.extent.x).toBe(100)
  expect(plan.extent.y).toBe(200)
  expect(plan.extent.w).toBeGreaterThanOrEqual(right(2) - 100)
  expect(plan.extent.h).toBeGreaterThanOrEqual(bottom(1) - 200)
})

test("every diagram is indexed, so a reused namespace collides at any diagram count", () => {
  const single = mermaidFlowchart("flowchart TD\nA[One] --> B[Two]", options())
  expect(single.patch.ops.flatMap(op => op.op === "add" ? [op.shape.id] : []))
    .toEqual(["review1:0:node:A", "review1:0:node:B", "review1:0:edge:0"])
  const pair = mermaidFlowchart("flowchart TD\nA[One] --> B[Two]\nflowchart TD\nA[One] --> B[Two]", options())
  expect(pair.patch.ops.flatMap(op => op.op === "add" ? [op.shape.id] : []))
    .toEqual([
      "review1:0:node:A", "review1:0:node:B", "review1:0:edge:0",
      "review1:1:node:A", "review1:1:node:B", "review1:1:edge:0",
    ])
  const drawn = pair.patch.ops.flatMap(op => op.op === "add" ? [op.shape] : [])
  expect(() => mermaidFlowchart("flowchart TD\nA[One] --> B[Two]", { ...options(), board: { revision: 13, shapes: drawn } }))
    .toThrow("collision")
})

test("a self-cycle's bends are inside the reported extent, above and right of its box", () => {
  const plan = mermaidFlowchart("flowchart TD\nA[Loop] --> A", options())
  const bends = plan.patch.ops.flatMap(op =>
    op.op === "add" && op.shape.kind === "arrow" ? op.shape.points ?? [] : [])
  expect(bends.length).toBeGreaterThan(1)
  for (const bend of bends) {
    expect(bend.x).toBeGreaterThanOrEqual(plan.extent.x)
    expect(bend.y).toBeGreaterThanOrEqual(plan.extent.y)
    expect(bend.x).toBeLessThanOrEqual(plan.extent.x + plan.extent.w)
    expect(bend.y).toBeLessThanOrEqual(plan.extent.y + plan.extent.h)
  }
  expect(Math.min(...bends.map(bend => bend.y))).toBeLessThan(200)
  expect(plan.extent.y).toBeLessThan(200)
})

test("the bounds are totals across the diagrams, and one bad diagram refuses them all", () => {
  const input = options()
  const before = structuredClone(input)
  const nodes = (count: number, from: number) =>
    `flowchart TD\n${Array.from({ length: count }, (_, n) => `N${from + n}[Node]`).join("\n")}`
  expect(() => mermaidFlowchart(`${nodes(41, 0)}\n${nodes(41, 41)}`, input)).toThrow("80")
  expect(() => mermaidFlowchart("flowchart TD\nA[Fine]\nflowchart TD\nA[X] --> B[Y] --> C[Z]", input)).toThrow()
  expect(() => mermaidFlowchart("flowchart TD\nA[Fine]\nflowchart TB\nA[X]", input))
    .toThrow("start with flowchart TD or flowchart LR")
  expect(() => mermaidFlowchart("A[X]\nflowchart TD\nA[X]", input)).toThrow("flowchart TD")
  expect(() => mermaidFlowchart("flowchart TD\nA[Fine]\nflowchart TD", input)).toThrow("labeled node")
  expect(input).toEqual(before)
})

for (const direction of ["TD", "LR"] as const) {
  test(`insertion avoids existing boxes and earlier blocks (${direction})`, () => {
    const obstacle: Shape = { id: "obstacle", kind: "rect", x: 100, y: 200, w: 400, h: 300 }
    const input = { ...options(), board: { revision: 1, shapes: [obstacle] } }
    const source = `flowchart ${direction}\nA[Start] --> A\nflowchart TD\nB[Next]`
    const plan = mermaidFlowchart(source, input)
    const nodes = plan.patch.ops.flatMap(op => op.op === "add" && "w" in op.shape ? [op.shape] : [])
    for (const [index, node] of nodes.entries()) {
      for (const other of [obstacle, ...nodes.slice(0, index)]) {
        expect(node.x + node.w <= other.x || other.x + other.w <= node.x ||
          node.y + node.h <= other.y || other.y + other.h <= node.y).toBe(true)
      }
    }
    const loop = plan.patch.ops.find(op => op.op === "add" && op.shape.kind === "arrow")
    if (loop?.op !== "add" || loop.shape.kind !== "arrow") throw new Error("expected loop")
    expect(loop.shape.points![0]!.x).toBe(nodes[0]!.x + nodes[0]!.w + 70)
    expect(mermaidFlowchart(source, input)).toEqual(plan)
    expect(input.board.shapes).toEqual([obstacle])
  })
}

/* WB-07: the helpers measure with the boards package, not a private metric.
   The audit's fixture 10 — one 40-character label — used to make every box
   373 px wide (9 px a character); the board's own fit wraps it instead. */
test("boxes are sized by the board's own text fit: a long label wraps in its box, and the daemon's re-fit changes nothing", () => {
  const plan = mermaidFlowchart(`flowchart TD
  a[parse] --> b[rank]
  b --> c[supervisor swallows SIGTERM on reload]
  c --> d[done]`, { ...options(), board: { revision: 0, shapes: [] } })
  const boxes = plan.patch.ops.flatMap(op => op.op === "add" && (op.shape.kind === "rect" || op.shape.kind === "ellipse" || op.shape.kind === "diamond") ? [op.shape] : [])
  expect(boxes).toHaveLength(4)
  for (const box of boxes) expect(fitBoxToText(box)).toBe(box)
  expect(new Set(boxes.map(box => `${box.w}×${box.h}`))).toEqual(new Set(["160×90"]))
  const long = boxes.find(box => box.text === "supervisor swallows SIGTERM on reload")!
  expect(boxTextLines(long)).toEqual(["supervisor swallows ", "SIGTERM on reload"])
  /* A word longer than the box widens every box of the diagram just enough. */
  const wide = mermaidFlowchart("flowchart TD\nA[antidisestablishmentarianism] --> B[b]", options())
  const widths = wide.patch.ops.flatMap(op => op.op === "add" && op.shape.kind === "rect" ? [op.shape.w] : [])
  expect(widths).toEqual([28 * 7 + 16, 28 * 7 + 16])
})

test("the shape limit is the board's own", () => {
  const full = Array.from({ length: BOARD_MAX_SHAPES - 2 }, (_, index): Shape => ({ id: `t${index}`, kind: "text", x: index, y: -900, text: "." }))
  const input = { ...options(), board: { revision: 3, shapes: full } }
  expect(mermaidFlowchart("flowchart TD\nA[One] --> A", input).patch.ops).toHaveLength(2)
  expect(() => mermaidFlowchart("flowchart TD\nA[One] --> B[Two]", input))
    .toThrow(`destination would exceed ${BOARD_MAX_SHAPES} shapes`)
})

/* BD-31: every shape on the board takes space, not boxes alone. */
test("an insertion at an occupied origin clears notes, file cards, ink and arrows, not boxes alone", () => {
  const obstacles: Shape[] = [
    { id: "note", kind: "text", x: 100, y: 230, text: "a note the user wrote here" },
    { id: "card", kind: "file", x: 100, y: 300, w: 260, h: 64, source: { machine: "m", root: "r", path: "src/a.ts" } },
    { id: "ink", kind: "path", points: [{ x: 120, y: 420 }, { x: 180, y: 460 }, { x: 240, y: 410 }] },
    { id: "left", kind: "rect", x: -300, y: 520, w: 100, h: 60 },
    { id: "right", kind: "rect", x: 700, y: 520, w: 100, h: 60 },
    { id: "wire", kind: "arrow", from: "left", to: "right" },
  ]
  const board = { revision: 1, shapes: obstacles }
  for (const direction of ["TD", "LR"] as const) {
    const plan = mermaidFlowchart(`flowchart ${direction}\nA[One] --> B[Two]`, { ...options(), board })
    const boxes = plan.patch.ops.flatMap(op => op.op === "add" && "w" in op.shape ? [op.shape] : [])
    const byId = new Map(obstacles.map(shape => [shape.id, shape]))
    const wire = boardArrowRoute(obstacles[5] as Extract<Shape, { kind: "arrow" }>, byId)!
    for (const box of boxes) {
      for (const shape of obstacles.slice(0, 5)) {
        const other = boardDrawingBounds([shape])!
        expect({ box: box.id, shape: shape.id, overlaps: box.x < other.x + other.w && other.x < box.x + box.w && box.y < other.y + other.h && other.y < box.y + box.h })
          .toEqual({ box: box.id, shape: shape.id, overlaps: false })
      }
      /* The arrow runs along y = 550 from x = -200 to 700. */
      expect({ box: box.id, onWire: box.y < wire[0]!.y && wire[0]!.y < box.y + box.h && box.x < 700 && -200 < box.x + box.w })
        .toEqual({ box: box.id, onWire: false })
    }
    expect(mermaidFlowchart(`flowchart ${direction}\nA[One] --> B[Two]`, { ...options(), board })).toEqual(plan)
  }
})
