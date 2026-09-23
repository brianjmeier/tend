import { expect, test } from "bun:test"
import type { BoardOp, BoardReadBoard } from "../../../tend/src/handle"
import { BOARD_MAX_SHAPES, decodeBoardShape } from "../../../boards/src/board-geometry"
import { boardArrowRoute, boardDrawingBounds } from "../../../boards/src/board-fit"
import { boxTextLines, fitBoxToText } from "../../../boards/src/board-text"
import { applyBoardPatch } from "../../../../apps/daemon/src/sessions/session-boards"
import { isVertical, mermaidFlowchart } from "./mermaid-flowchart"
import { readFlowchart } from "./mermaid-reader"
import { scoreDrawing } from "../../../boards/src/drawing-scorecard"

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
  for (const source of ["", "sequenceDiagram", "flowchart TD\nA[X]\nA[Y]", "flowchart TD\nsubgraph S",
    "flowchart TD\nA[X] --x B[Y]", "flowchart TD\nA[X] <--> B[Y]", "flowchart TD\nA>flag] --> B",
    "flowchart TD\nA[X] --- A", "flowchart TD\nA[X] B[Y]", "flowchart TD\nA[X", "flowchart TD\nA[a (b]",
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
  expect(() => mermaidFlowchart("flowchart TD\nA[Fine]\nflowchart TD\nA[X] --x B[Y]", input)).toThrow()
  expect(() => mermaidFlowchart("flowchart TD\nA[Fine]\nflowchart XY\nA[X]", input))
    .toThrow("flowchart TD, TB, BT, LR or RL")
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
    /* Half the tighter of the two gaps (56 between ranks, 48 in a rank). */
    expect(loop.shape.points![0]!.x).toBe(nodes[0]!.x + nodes[0]!.w + 24)
    expect(mermaidFlowchart(source, input)).toEqual(plan)
    expect(input.board.shapes).toEqual([obstacle])
  })
}

/* WB-07 and BD-25: the helpers measure with the boards package, not a
   private metric, and each box is its own label's size. The audit's fixture
   10 — one 40-character label — used to make every box 373 px wide. */
test("each box is sized to its own label, at least 96×44, and the daemon's re-fit changes nothing", () => {
  const plan = mermaidFlowchart(`flowchart TD
  a[parse] --> b[rank]
  b --> c[supervisor swallows SIGTERM on reload]
  c --> d[done]`, { ...options(), board: { revision: 0, shapes: [] } })
  const boxes = plan.patch.ops.flatMap(op => op.op === "add" && (op.shape.kind === "rect" || op.shape.kind === "ellipse" || op.shape.kind === "diamond") ? [op.shape] : [])
  expect(boxes).toHaveLength(4)
  for (const box of boxes) expect(fitBoxToText(box)).toBe(box)
  /* Only the long label's box is wide: its one line, 37 characters of 7 px, and 8 px either side. */
  expect(boxes.map(box => `${box.text} ${box.w}×${box.h}`)).toEqual([
    "parse 96×44", "rank 96×44", `supervisor swallows SIGTERM on reload ${37 * 7 + 16}×44`, "done 96×44",
  ])
  expect(boxTextLines(boxes[2]!)).toEqual(["supervisor swallows SIGTERM on reload"])
  /* A label past the board's text wrap width wraps at it, and the box grows down to hold it. */
  const long = "a".repeat(10) + " b".repeat(40)
  const wrapped = mermaidFlowchart(`flowchart TD\nA[${long}]`, options()).patch.ops.flatMap(op => op.op === "add" && op.shape.kind === "rect" ? [op.shape] : [])[0]!
  expect(wrapped.w).toBe(320 + 16)
  expect(boxTextLines(wrapped).length).toBeGreaterThan(1)
  expect(fitBoxToText(wrapped)).toBe(wrapped)
  /* A decision's middle row is narrower than its box, so it gets the room. */
  const decision = mermaidFlowchart("flowchart TD\nQ{who handles it?}", options()).patch.ops.flatMap(op => op.op === "add" && op.shape.kind === "diamond" ? [op.shape] : [])[0]!
  expect(decision.w).toBe(Math.ceil(15 * 7 * 1.5) + 16)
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

test("a block moved past ink lands on whole units, not on the ink's half stroke", () => {
  const board = { revision: 1, shapes: [{ id: "ink", kind: "path", points: [{ x: 120, y: 210 }, { x: 200, y: 260 }] }] as Shape[] }
  for (const direction of ["TD", "LR"] as const) {
    const plan = mermaidFlowchart(`flowchart ${direction}\nA[One] --> B[Two]`, { ...options(), board })
    const boxes = plan.patch.ops.flatMap(op => op.op === "add" && "w" in op.shape ? [op.shape] : [])
    /* Past the ink (its far edge at 260.625 or 200.625) by the gap, rounded up. */
    expect(isVertical(direction) ? boxes[0]!.y : boxes[0]!.x).toBe(isVertical(direction) ? 331 : 271)
  }
})

/* ————— BD-30: the Mermaid agents actually write ————— */

/** The audit's 24 idioms (`agent-drawings/parse.ts`), each with what it
 *  draws: boxes as id:kind:label, edges as the source spells them. */
const IDIOMS: Record<string, { source: string; boxes: string[]; edges: string[]; unsaid?: RegExp }> = {
  "graph TD": { source: "graph TD\n A[a] --> B[b]", boxes: ["A:rect:a", "B:rect:b"], edges: ["A-->B"] },
  "flowchart TB": { source: "flowchart TB\n A[a] --> B[b]", boxes: ["A:rect:a", "B:rect:b"], edges: ["A-->B"] },
  "flowchart RL": { source: "flowchart RL\n A[a] --> B[b]", boxes: ["A:rect:a", "B:rect:b"], edges: ["A-->B"] },
  "chain": { source: "flowchart TD\n A[a] --> B[b] --> C[c]", boxes: ["A:rect:a", "B:rect:b", "C:rect:c"], edges: ["A-->B", "B-->C"] },
  "& fan": { source: "flowchart TD\n A[a] --> B[b] & C[c]", boxes: ["A:rect:a", "B:rect:b", "C:rect:c"], edges: ["A-->B", "A-->C"] },
  "-- text -->": { source: "flowchart TD\n A[a] -- yes --> B[b]", boxes: ["A:rect:a", "B:rect:b"], edges: ["A-->B|yes"] },
  "-.->": { source: "flowchart TD\n A[a] -.-> B[b]", boxes: ["A:rect:a", "B:rect:b"], edges: ["A-->B"], unsaid: /A --> B is dotted/ },
  "==>": { source: "flowchart TD\n A[a] ==> B[b]", boxes: ["A:rect:a", "B:rect:b"], edges: ["A-->B"], unsaid: /A --> B is thick/ },
  "circle": { source: "flowchart TD\n A((start)) --> B[b]", boxes: ["A:ellipse:start", "B:rect:b"], edges: ["A-->B"] },
  "stadium": { source: "flowchart TD\n A([start]) --> B[b]", boxes: ["A:ellipse:start", "B:rect:b"], edges: ["A-->B"] },
  "db": { source: "flowchart TD\n A[(store)] --> B[b]", boxes: ["A:rect:store", "B:rect:b"], edges: ["A-->B"] },
  "paren in label": { source: "flowchart TD\n A[run tests (fast)] --> B[b]", boxes: ["A:rect:run tests (fast)", "B:rect:b"], edges: ["A-->B"] },
  "quoted paren": { source: "flowchart TD\n A[\"run tests (fast)\"] --> B[b]", boxes: ["A:rect:run tests (fast)", "B:rect:b"], edges: ["A-->B"] },
  "comment": { source: "flowchart TD\n %% note\n A[a] --> B[b]", boxes: ["A:rect:a", "B:rect:b"], edges: ["A-->B"], unsaid: /%% note/ },
  "classDef": { source: "flowchart TD\n A[a] --> B[b]\n classDef x fill:#f00", boxes: ["A:rect:a", "B:rect:b"], edges: ["A-->B"], unsaid: /classDef x fill:#f00/ },
  "undeclared target": { source: "flowchart TD\n A[a] --> B", boxes: ["A:rect:a", "B:rect:B"], edges: ["A-->B"] },
  "id with dash": { source: "flowchart TD\n a-1[a] --> b[b]", boxes: ["a-1:rect:a", "b:rect:b"], edges: ["a-1-->b"] },
  "undirected ---": { source: "flowchart TD\n A[a] --- B[b]", boxes: ["A:rect:a", "B:rect:b"], edges: ["A---B"] },
  "colon label": { source: "flowchart TD\n A[a: b] --> B[c]", boxes: ["A:rect:a: b", "B:rect:c"], edges: ["A-->B"] },
  "question": { source: "flowchart TD\n A{is it ok?} --> B[b]", boxes: ["A:diamond:is it ok?", "B:rect:b"], edges: ["A-->B"] },
  "code label": { source: "flowchart TD\n A[board.patch] --> B[`route`]", boxes: ["A:rect:board.patch", "B:rect:`route`"], edges: ["A-->B"] },
  "slash": { source: "flowchart TD\n A[src/board-route.ts] --> B[b]", boxes: ["A:rect:src/board-route.ts", "B:rect:b"], edges: ["A-->B"] },
  "long id": { source: "flowchart TD\n aVeryLongNodeIdentifierThatIsLong[a] --> B[b]", boxes: ["aVeryLongNodeIdentifierThatIsLong:rect:a", "B:rect:b"], edges: ["aVeryLongNodeIdentifierThatIsLong-->B"] },
}

const drawnAs = (plan: ReturnType<typeof mermaidFlowchart>) => {
  const shapes = plan.patch.ops.flatMap(op => op.op === "add" ? [op.shape] : [])
  const local = (id: unknown) => String(id).split(":node:")[1]
  return {
    boxes: shapes.flatMap(shape => shape.kind === "rect" || shape.kind === "ellipse" || shape.kind === "diamond"
      ? [`${local(shape.id)}:${shape.kind}:${shape.text}`] : []),
    edges: shapes.flatMap(shape => shape.kind === "arrow" || shape.kind === "line"
      ? [`${local(shape.from)}${shape.kind === "line" ? "---" : "-->"}${local(shape.to)}${shape.text === undefined ? "" : `|${shape.text}`}`] : []),
  }
}

test("the audit's idioms all draw, subgraph aside, each as the Mermaid means it", () => {
  for (const [name, idiom] of Object.entries(IDIOMS)) {
    const plan = mermaidFlowchart(idiom.source, { ...options(), namespace: "x" })
    expect({ name, ...drawnAs(plan) }).toEqual({ name, boxes: idiom.boxes, edges: idiom.edges })
    if (idiom.unsaid !== undefined) expect({ name, unsaid: plan.unsaid.join("\n") }).toEqual({ name, unsaid: expect.stringMatching(idiom.unsaid) })
  }
  /* The one the audit listed that still refuses, with a reason. */
  expect(() => mermaidFlowchart("flowchart TD\n subgraph X\n A[a]\n end\n A --> B[b]", options())).toThrow("subgraph")
  expect(Object.keys(IDIOMS)).toHaveLength(23)
})

test("RL and BT run their ranks the other way, and TB is TD", () => {
  const at = (direction: string) => {
    const plan = mermaidFlowchart(`flowchart ${direction}\n A[a] --> B[b] --> C[c]`, options())
    const box = (id: string) => plan.patch.ops.flatMap(op => op.op === "add" && op.shape.id === `review1:0:node:${id}` && "x" in op.shape ? [op.shape] : [])[0]!
    return { a: box("A"), c: box("C") }
  }
  expect(at("RL").c.x).toBeLessThan(at("RL").a.x)
  expect(at("RL").c.y).toBe(at("RL").a.y)
  expect(at("BT").c.y).toBeLessThan(at("BT").a.y)
  expect(at("LR").c.x).toBeGreaterThan(at("LR").a.x)
  expect(at("TB")).toEqual(at("TD"))
  /* The extent starts at the origin whichever way the ranks run. */
  expect(mermaidFlowchart("flowchart BT\n A[a] --> B[b]", options()).extent).toMatchObject({ x: 100, y: 200 })
})

test("chains, & groups and link text combine as Mermaid combines them", () => {
  const plan = mermaidFlowchart(`flowchart LR
  A[a] & B[b] -->|both| C[c] -. maybe .-> D([d]) --- E
  C == go ==> F{f}`, options())
  expect(drawnAs(plan)).toEqual({
    boxes: ["A:rect:a", "B:rect:b", "C:rect:c", "D:ellipse:d", "E:rect:E", "F:diamond:f"],
    edges: ["A-->C|both", "B-->C|both", "C-->D|maybe", "D---E", "C-->F|go"],
  })
  expect(plan.unsaid).toEqual([
    "not drawn: C --> D is dotted; it is drawn as a plain arrow",
    "not drawn: C --> F is thick; it is drawn as a plain arrow",
  ])
})

test("a bare-ID node keeps its place in the source, as Mermaid ranks it", () => {
  const at = (source: string) => Object.fromEntries(mermaidFlowchart(source, options()).patch.ops
    .flatMap(op => op.op === "add" && op.shape.kind === "rect" ? [[op.shape.text, op.shape.x]] : []))
  const bare = at(`flowchart TD\n A[a] --> B & C[c]`)
  const declared = at(`flowchart TD\n A[a] --> B[B] & C[c]`)
  expect(bare).toEqual(declared)
  expect(bare.B!).toBeLessThan(bare.c!)
})

test("quoted link text may hold a link, and a node named like a styling keyword is still a node", () => {
  expect(drawnAs(mermaidFlowchart(`flowchart TD\n A -- "a --> b" --> C`, options())))
    .toEqual({ boxes: ["A:rect:A", "C:rect:C"], edges: ["A-->C|a --> b"] })
  for (const spacing of [" ", "  ", "\t"]) {
    expect(drawnAs(mermaidFlowchart(`flowchart TD\n class${spacing}--> B`, options())))
      .toEqual({ boxes: ["class:rect:class", "B:rect:B"], edges: ["class-->B"] })
  }
})

test("quoted labels hold any character; styling, click and comment lines are read past and listed", () => {
  const plan = mermaidFlowchart(`%%{init: {"theme": "dark"}}%%
graph LR;
  A["a [b] {c} | d; (e"] -->|"x | y"| B:::hot
  style A fill:#f9f
  click A "https://example.com"
  linkStyle 0 stroke:red
  class B hot`, options())
  expect(drawnAs(plan)).toEqual({ boxes: ["A:rect:a [b] {c} | d; (e", "B:rect:B"], edges: ["A-->B|x | y"] })
  expect(plan.unsaid).toEqual([
    'not drawn: the comment %%{init: {"theme": "dark"}}%%',
    "not drawn: the class hot on B",
    "not drawn: style A fill:#f9f",
    'not drawn: click A "https://example.com"',
    "not drawn: linkStyle 0 stroke:red",
    "not drawn: class B hot",
  ])
})

test("a refusal names the construct it refused and the spelling that is accepted", () => {
  const refusal = (source: string) => {
    try { mermaidFlowchart(source, options()); return "accepted" } catch (error) { return (error as Error).message }
  }
  expect(refusal("flowchart XY\n A[a]")).toBe('Flowchart: unknown direction "XY" in "flowchart XY"; write flowchart TD, TB, BT, LR or RL (graph works too).')
  expect(refusal("flowchart TD\n A[a] --x B[b]")).toBe('Flowchart: the link "--x" in "A[a] --x B[b]" is not drawn; write A --> B for an arrow or A --- B for a line.')
  expect(refusal("flowchart TD\n A[a] B[b]")).toBe('Flowchart: expected a link after A in "A[a] B[b]", found "B[b]"; write A --> B, A --- B, or A -->|text| B.')
  expect(refusal("flowchart TD\n A[a {b}] --> B")).toBe('Flowchart: the label in "A[a {b}] --> B" holds "{"; put it in quotes: A["label"].')
  expect(refusal("flowchart TD\n A>flag] --> B")).toBe('Flowchart: the node shape in "A>flag] --> B" is not drawn; write A[box], A(round), A([stadium]), A((circle)), A[(cylinder)], A{decision} or A{{hexagon}}.')
  expect(refusal("sequenceDiagram\n A->>B: hi")).toBe('Flowchart: only flowcharts are drawn, and "sequenceDiagram" does not start one; start with flowchart TD or flowchart LR.')
})

test("node IDs run to 64 characters with hyphens; the shape ID they make must still fit the board", () => {
  const long = `a-${"b".repeat(62)}`
  expect(readFlowchart(`flowchart TD\n ${long}[x] --> step-2`).graphs[0]!.nodes.map(node => node.id)).toEqual([long, "step-2"])
  expect(() => readFlowchart(`flowchart TD\n ${long}b[x]`)).toThrow("runs past 64 characters")
  expect(() => mermaidFlowchart(`flowchart TD\n ${long}[x]`, { ...options(), namespace: "n" }))
    .toThrow(`the shape ID n:0:node:${long} runs past 64 characters; use a shorter namespace or node ID.`)
  const forty = `step-${"c".repeat(35)}`
  expect(drawnAs(mermaidFlowchart(`flowchart TD\n ${forty}[x]`, { ...options(), namespace: "n" })).boxes).toEqual([`${forty}:rect:x`])
})

/* ————— BD-24: every source starts on the first rank ————— */

type Placed = { id: string; x: number; y: number; w: number; h: number; text?: string }
const boxesOf = (source: string): Map<string, Placed> => new Map(mermaidFlowchart(source, { ...options(), namespace: "f" }).patch.ops
  .flatMap(op => op.op === "add" && "w" in op.shape && op.shape.kind !== "file" ? [[String(op.shape.id).split(":node:")[1]!, op.shape as Placed]] : []))
/** Each box's rank, read off the drawing: its place among the distinct rows (TD) or columns (LR). */
const drawnRanks = (source: string, axis: "y" | "x" = "y"): Record<string, number> => {
  const boxes = boxesOf(source)
  const centre = (box: Placed) => axis === "y" ? box.y + box.h / 2 : box.x + box.w / 2
  /* A rank's boxes are centred on one line, to the pixel. */
  const centres = [...boxes.values()].map(centre).sort((a, b) => a - b)
  const rows = centres.filter((at, index) => index === 0 || at - centres[index - 1]! > 1)
  return Object.fromEntries([...boxes].map(([id, box]) => [id, rows.filter(row => row <= centre(box) + 1).length - 1]))
}

const SIGTERM = `flowchart TD
  tests[tests: restarts] --> why{who handles it?}
  logs[logs: stays up] --> why
  why -->|because| sup[supervisor swallows it]
  sup --> fix[trap in the unit]
  fix --> ok(restarts)`

test("the SIGTERM example puts both claims on rank 0 and the question on rank 1", () => {
  expect(drawnRanks(SIGTERM)).toEqual({ tests: 0, why: 1, logs: 0, sup: 2, fix: 3, ok: 4 })
  /* Across, the same: an LR drawing reads left to right from both claims. */
  expect(drawnRanks(SIGTERM.replace("TD", "LR"), "x")).toEqual({ tests: 0, why: 1, logs: 0, sup: 2, fix: 3, ok: 4 })
})

test("a join sits below all of its parents (fixture 09, and a join a shortcut reaches early)", () => {
  const fanout = boxesOf(`flowchart TD
  plan[plan the release] --> a[update docs]
  plan --> b[bump versions]
  plan --> c[run the suite]
  plan --> d[build the app]
  plan --> e[write notes]
  a --> ship(ship)
  b --> ship
  c --> ship
  d --> ship
  e --> ship`)
  const ship = fanout.get("ship")!
  for (const parent of ["a", "b", "c", "d", "e"]) expect({ parent, above: fanout.get(parent)!.y + fanout.get(parent)!.h < ship.y }).toEqual({ parent, above: true })
  /* A breadth-first rank put "done" beside "review", one step from the start. */
  const shortcut = boxesOf("flowchart TD\n start[start] --> review[review] --> merge[merge] --> done[done]\n start --> done")
  expect(shortcut.get("done")!.y).toBeGreaterThan(shortcut.get("merge")!.y + shortcut.get("merge")!.h)
})

test("the decision loop (fixture 03) and a self-loop still lay out", () => {
  expect(drawnRanks(diagram)).toEqual({ A: 0, B: 1, C: 2, D: 2 })
  const loop = mermaidFlowchart("flowchart TD\n A[Loop] --> A\n A --> B[Next]", options())
  const arrows = loop.patch.ops.flatMap(op => op.op === "add" && op.shape.kind === "arrow" ? [op.shape] : [])
  expect(arrows.map(arrow => [arrow.route, arrow.points?.length ?? 0])).toEqual([["hand", 3], ["auto", 0]])
  expect(drawnRanks("flowchart TD\n A[Loop] --> A\n A --> B[Next]")).toEqual({ A: 0, B: 1 })
})

test("a disconnected component is laid out as its own block beside the first", () => {
  const boxes = boxesOf("flowchart TD\n a[a] --> b[b]\n x[x] --> y[y]\n a --> c[c]")
  const first = ["a", "b", "c"].map(id => boxes.get(id)!)
  const second = ["x", "y"].map(id => boxes.get(id)!)
  /* The second block starts right of everything in the first, on rank 0. */
  expect(Math.min(...second.map(box => box.x))).toBeGreaterThan(Math.max(...first.map(box => box.x + box.w)))
  expect(boxes.get("x")!.y).toBe(boxes.get("a")!.y)
})

/* ————— BD-26: parents centred over their children, crossings reduced ————— */

/** A source drawn on an empty board by the daemon's own patch law, then scored. */
const drawnAndScored = (source: string) => {
  const plan = mermaidFlowchart(source, { ...options(), board: { revision: 0, shapes: [] } })
  const board = applyBoardPatch(undefined, "b", plan.patch.ops, () => true, { create: true })!.b!
  return scoreDrawing(board)
}

const ARCHITECTURE_TD = `flowchart TD
  ui[desktop app] --> daemon[tend daemon]
  phone[iPad Safari] --> daemon
  daemon --> reg[registry]
  daemon --> ctx[context code]
  daemon --> boards[session boards]
  ctx --> zellij[zellij sessions]
  ctx --> gh[GitHub]
  boards --> store[state document]
  reg --> store
  zellij --> agents[agent programs]
  agents --> daemon
  gh --> ctx`

const FANOUT_JOIN = `flowchart TD
  plan[plan the release] --> a[update docs]
  plan --> b[bump versions]
  plan --> c[run the suite]
  plan --> d[build the app]
  plan --> e[write notes]
  a --> ship(ship)
  b --> ship
  c --> ship
  d --> ship
  e --> ship`

test("fixture 05 draws no crossing", () => {
  /* BD-26 asks for at most 1. That bound cannot tell the layout from the
     router: the base's grid placer with this branch's crossing cost (80)
     already draws 1, and this layout with the base's cost (40) draws 3,
     sending "agent programs" → "tend daemon" through the middle. Both
     together draw 0, so 0 is what this layout's share is held to. */
  expect(drawnAndScored(ARCHITECTURE_TD).crossings).toBe(0)
})

test("fixture 09's root sits centred over its fan, and the join centred under it", () => {
  const boxes = boxesOf(FANOUT_JOIN)
  const fan = ["a", "b", "c", "d", "e"].map(id => boxes.get(id)!)
  const span = (Math.min(...fan.map(box => box.x)) + Math.max(...fan.map(box => box.x + box.w))) / 2
  const centre = (box: Placed) => box.x + box.w / 2
  expect(Math.abs(centre(boxes.get("plan")!) - span)).toBeLessThanOrEqual(1)
  expect(Math.abs(centre(boxes.get("ship")!) - span)).toBeLessThanOrEqual(1)
  /* The fan is one row, left to right in source order. */
  expect(fan.map(box => box.text)).toEqual([...fan].sort((p, q) => p.x - q.x).map(box => box.text))
})

const WORKER_LIFECYCLE = `flowchart TD
  spawn(spawn worker) --> brief[write brief]
  brief --> clone[clone workspace]
  clone --> run[run agent]
  run --> ask{needs input?}
  ask -->|yes| wait[wait for Brian]
  wait --> run
  ask -->|no| test[run tests]
  test --> green{green?}
  green -->|no| run
  green -->|yes| pr[open PR]
  pr --> review[critic review]
  review --> ok{approved?}
  ok -->|no| run
  ok -->|yes| land[land PR]
  land --> retire[retire worker]
  retire --> done(done)`

test("a parent with one child sits on its axis, though a loop back passes beside them (fixtures 05 and 13)", () => {
  /* Loops back to "run agent" and "tend daemon" pass the ranks between as
     dummies aiming where the spine does; the spine still runs straight. */
  const offAxis = (source: string, pairs: [string, string][]) => {
    const boxes = boxesOf(source)
    const centre = (id: string) => boxes.get(id)!.x + boxes.get(id)!.w / 2
    return pairs.map(([parent, child]) => ({ parent, child, dx: centre(child) - centre(parent) }))
  }
  const lifecycle: [string, string][] = [["spawn", "brief"], ["brief", "clone"], ["clone", "run"], ["test", "green"],
    ["pr", "review"], ["review", "ok"], ["land", "retire"], ["retire", "done"]]
  /* To the pixel: a box's odd width leaves its centre on a half. */
  const onAxis = (rows: { parent: string; child: string; dx: number }[]) => rows.map(row => ({ ...row, dx: Math.abs(row.dx) <= 0.5 ? 0 : row.dx }))
  expect(onAxis(offAxis(WORKER_LIFECYCLE, lifecycle))).toEqual(lifecycle.map(([parent, child]) => ({ parent, child, dx: 0 })))
  expect(onAxis(offAxis(ARCHITECTURE_TD, [["zellij", "agents"]]))).toEqual([{ parent: "zellij", child: "agents", dx: 0 }])
})

test("no edge is routed through a box (fixture 05, and an edge that skips ranks)", () => {
  /* A guard, not the dummy slots' proof: the router steers round boxes on
     its own, so this held before the layered layout too. What the slots
     change is order and room; "a long edge is ordered like any other"
     (layered-layout.test.ts) fails without them. */
  const score = drawnAndScored("flowchart TD\n start[start] --> review[review] --> merge[merge] --> done[done]\n start --> done\n review --> side[side]")
  expect(score.through).toBe(0)
  expect(drawnAndScored(ARCHITECTURE_TD).through).toBe(0)
})

test("laying out the same source twice gives identical shapes", () => {
  for (const source of [ARCHITECTURE_TD, FANOUT_JOIN, SIGTERM, diagram]) {
    expect(mermaidFlowchart(source, options())).toEqual(mermaidFlowchart(source, options()))
  }
})
