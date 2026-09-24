import { expect, test } from "bun:test"
import type { BoardReadBoard } from "../../../tend/src/handle"
import { applyBoardPatch } from "../../../../apps/daemon/src/sessions/session-boards"
import { boardDrawingBounds } from "../../../boards/src/board-fit"
import { flowchartSource, reviseFlowchart } from "./flowchart-revision"
import { mermaidFlowchart } from "./mermaid-flowchart"

const destination = { context: "ctx", board: "design" } as const
const source = `flowchart TD
  A[Receive request] --> B{Valid?}
  B -->|yes| C[Publish]
  B -->|no| D[Revise]
  D --> A`

type FullBoard = Extract<BoardReadBoard, { shapes: unknown }>
const shapeById = (board: FullBoard, id: string) => board.shapes.find(shape => shape.id === id)

/** A drawing inserted the ordinary way, then edited by hand the way a person
 *  does: a node dragged, coloured, and an arrow bent. */
const drawn = (): FullBoard => {
  const empty: FullBoard = { revision: 0, shapes: [{ id: "note", kind: "text", x: -300, y: 0, text: "Keep" }] }
  const plan = mermaidFlowchart(source, { destination, board: empty, namespace: "flow", origin: { x: 100, y: 100 } })
  const inserted = applyBoardPatch({ design: empty }, "design", plan.patch.ops, () => false)!
  const edited = applyBoardPatch(inserted, "design", [
    { op: "set", id: "flow:0:node:C", fields: { x: 900, y: 40, color: "green" } },
    { op: "set", id: "flow:0:edge:3", fields: { points: [{ x: 50, y: 300 }] } },
  ], () => false)!
  return edited.design!
}

const revise = (board: FullBoard, next: string) => {
  const plan = reviseFlowchart(next, { destination, board, namespace: "flow" })
  const after = applyBoardPatch({ design: board }, "design", plan.patch.ops, () => false)!.design!
  return { plan, after }
}

test("the drawing reads back as source, nodes before edges, with what the source cannot say beside it", () => {
  const read = flowchartSource(drawn(), "flow")
  expect(read.source).toBe(`flowchart TD
  A[Receive request]
  B{Valid?}
  C[Publish]
  D[Revise]
  A --> B
  B -->|yes| C
  B -->|no| D
  D --> A`)
  expect(read.unsaid).toEqual(["C is green", "D --> A is routed by hand"])
})

test("source that says the same thing is an empty patch", () => {
  const board = drawn()
  const { plan } = revise(board, flowchartSource(board, "flow").source)
  expect(plan.patch.ops).toEqual([])
  expect(plan.summary).toEqual({ added: 0, removed: 0, changed: 0, kept: 8 })
  expect(plan.basedOnRevision).toBe(board.revision)
})

test("what stays keeps its hand edits; what changes is replaced in place; what is new lands beside what stays", () => {
  const board = drawn()
  const next = `flowchart TD
  A[Receive request] --> B{Valid?}
  B -->|yes| C[Ship it]
  B -->|no| D[Revise]
  D -->|again| A
  C --> E(Done)`
  const { plan, after } = revise(board, next)
  expect(plan.summary).toEqual({ added: 2, removed: 0, changed: 2, kept: 6 })
  /* The dragged, coloured node keeps its place and colour under its new label. */
  expect(shapeById(after, "flow:0:node:C")).toMatchObject({ x: 900, y: 40, color: "green", text: "Ship it" })
  /* The bent arrow keeps its bend under its new label. */
  expect(shapeById(after, "flow:0:edge:3")).toMatchObject({ route: "hand", points: [{ x: 50, y: 300 }], text: "again" })
  /* The new node is an ellipse placed by the layout, shifted to where the drawing is. */
  const added = shapeById(after, "flow:0:node:E")
  expect(added).toMatchObject({ kind: "ellipse", text: "Done" })
  expect(shapeById(after, "flow:0:edge:4")).toMatchObject({ from: "flow:0:node:C", to: "flow:0:node:E", route: "auto" })
  /* Nothing outside the namespace moved. */
  expect(shapeById(after, "note")).toEqual(shapeById(board, "note"))
  expect(shapeById(after, "flow:0:node:A")).toEqual(shapeById(board, "flow:0:node:A"))
})

test("a new node lands where the layout puts it relative to the nodes that stayed, not at the origin", () => {
  const board = drawn()
  const { after } = revise(board, `${source}\n  D --> F[Escalate]`)
  const revise_ = shapeById(board, "flow:0:node:D")!
  const added = shapeById(after, "flow:0:node:F")!
  if (!("y" in revise_) || !("y" in added)) throw new Error("expected boxes")
  expect(added.y).toBeGreaterThan(revise_.y)
  expect(added.x).toBeGreaterThanOrEqual(100)
})

test("what the source drops is removed, arrows before nodes, and the removal is counted", () => {
  const board = drawn()
  const { plan, after } = revise(board, "flowchart TD\n  A[Receive request] --> B{Valid?}")
  expect(plan.patch.ops.map(op => op.op)).toEqual(["remove", "remove", "remove", "remove", "remove"])
  expect(plan.patch.ops.slice(0, 3).map(op => "id" in op && op.id)).toEqual(["flow:0:edge:1", "flow:0:edge:2", "flow:0:edge:3"])
  expect(plan.summary).toEqual({ added: 0, removed: 5, changed: 0, kept: 3 })
  expect(shapeById(after, "flow:0:node:C")).toBeUndefined()
  expect(shapeById(after, "flow:0:node:A")).toEqual(shapeById(board, "flow:0:node:A"))
})

test("a diagram the source gains lands below everything drawn, and one it loses is removed whole", () => {
  const board = drawn()
  const grown = revise(board, `${source}\nflowchart LR\n  X[Read] --> Y[Write]`)
  expect(grown.plan.summary.added).toBe(3)
  const x = shapeById(grown.after, "flow:1:node:X")
  if (x === undefined || !("y" in x)) throw new Error("expected box")
  const lowest = Math.max(...board.shapes.flatMap(shape => "h" in shape ? [shape.y + shape.h] : []))
  const leftmost = Math.min(...board.shapes.flatMap(shape => shape.id.startsWith("flow:0:node:") && "x" in shape ? [shape.x] : []))
  expect(x.y).toBe(lowest + 120)
  expect(x.x).toBe(leftmost)
  const read = flowchartSource(grown.after, "flow")
  expect(read.source).toContain("flowchart LR\n  X[Read]\n  Y[Write]\n  X --> Y")
  const shrunk = revise(grown.after, source)
  expect(shrunk.plan.summary.removed).toBe(3)
  expect(shapeById(shrunk.after, "flow:1:node:X")).toBeUndefined()
})

test("a self-cycle added later bends around the node where it actually is", () => {
  const board = drawn()
  const { after } = revise(board, `${source}\n  C --> C`)
  const loop = shapeById(after, "flow:0:edge:4")
  expect(loop).toMatchObject({ route: "hand", from: "flow:0:node:C", to: "flow:0:node:C" })
  if (loop?.kind !== "arrow") throw new Error("expected arrow")
  expect(Math.min(...loop.points!.map(point => point.x))).toBeGreaterThan(900)
})

test("direction is read from the drawing, so a diagram dragged sideways reads back as LR", () => {
  const board = drawn()
  const sideways = applyBoardPatch({ design: board }, "design", [
    { op: "set", id: "flow:0:node:A", fields: { x: 0, y: 0 } },
    { op: "set", id: "flow:0:node:B", fields: { x: 400, y: 0 } },
    { op: "set", id: "flow:0:node:C", fields: { x: 800, y: 0 } },
    { op: "set", id: "flow:0:node:D", fields: { x: 800, y: 200 } },
  ], () => false)!.design!
  expect(flowchartSource(sideways, "flow").source.startsWith("flowchart LR")).toBe(true)
})

test("the lens refuses to guess: labels it cannot spell, shapes it did not draw, and an empty namespace", () => {
  const board = drawn()
  const renamed = applyBoardPatch({ design: board }, "design", [
    { op: "set", id: "flow:0:node:A", fields: { text: 'Receive "request"' } },
  ], () => false)!.design!
  expect(() => flowchartSource(renamed, "flow")).toThrow("flow:0:node:A cannot be written in Mermaid; change it with board.patch")
  const intruded = applyBoardPatch({ design: board }, "design", [
    { op: "add", shape: { id: "flow:0:node:Z", kind: "text", x: 0, y: 0, text: "hand note" } },
  ], () => false)!.design!
  expect(() => flowchartSource(intruded, "flow")).toThrow("flow:0:node:Z is not a flowchart shape")
  expect(() => reviseFlowchart(source, { destination, board: intruded, namespace: "flow" })).toThrow("not a flowchart shape")
  const stranger = applyBoardPatch({ design: board }, "design", [
    { op: "add", shape: { id: "flow:0:edge:9", kind: "arrow", from: "note", to: "flow:0:node:A" } },
  ], () => false)!.design!
  expect(() => flowchartSource(stranger, "flow")).toThrow("does not join two nodes of its diagram")
  expect(() => flowchartSource(board, "other")).toThrow("nothing is drawn under other")
  expect(() => reviseFlowchart("flowchart TD\n  subgraph S\n  A[X]\n  end", { destination, board, namespace: "flow" })).toThrow("subgraph")
})

test("new nodes avoid hand-moved survivors, other diagrams and foreign boxes without moving them", () => {
  const board = drawn()
  const next = `${source}\n C --> E[Done]\n E --> F[Finish]\nflowchart TD\n X[Stay]`
  // Where E and F land on a clear board; put a surviving node, a foreign box and another diagram there.
  const clear = revise(board, next).after
  const landing = (id: string) => { const box = shapeById(clear, id); if (box === undefined || !("w" in box)) throw new Error("expected box"); return box }
  const e = landing("flow:0:node:E"), f = landing("flow:0:node:F")
  const occupied = applyBoardPatch({ design: board }, "design", [
    { op: "set", id: "flow:0:node:C", fields: { x: e.x, y: e.y } },
    { op: "add", shape: { id: "foreign", kind: "rect", x: f.x, y: f.y, w: 300, h: 90 } },
    { op: "add", shape: { id: "flow:1:node:X", kind: "rect", text: "Stay", x: f.x, y: f.y + 160, w: 300, h: 90 } },
  ], () => false)!.design!
  const { plan, after } = revise(occupied, next)
  const added = after.shapes.filter(shape => shape.id.endsWith(":E") || shape.id.endsWith(":F"))
  for (const node of added) {
    if (!("w" in node)) throw new Error("expected box")
    for (const other of after.shapes) {
      if (node.id === other.id || !("w" in other)) continue
      expect(node.x + node.w <= other.x || other.x + other.w <= node.x ||
        node.y + node.h <= other.y || other.y + other.h <= node.y).toBe(true)
    }
  }
  /* Every box stays where it was; an auto arrow may be re-routed round the new ones, by the daemon. */
  for (const shape of occupied.shapes) {
    const now = shapeById(after, shape.id)
    if (shape.kind === "arrow" && shape.route === "auto") expect({ ...now, points: undefined }).toEqual({ ...shape, points: undefined })
    else expect(now).toEqual(shape)
  }
  expect(reviseFlowchart(next, { destination, board: occupied, namespace: "flow" })).toEqual(plan)
})

test("a replacement node can reuse the space of a removed node", () => {
  const board = drawn()
  const { after } = revise(board, "flowchart TD\nZ[Replacement]")
  /* The top-left of what was drawn: the leftmost node and the dragged C's top. */
  const left = Math.min(...board.shapes.flatMap(shape => shape.id.startsWith("flow:0:node:") && "x" in shape ? [shape.x] : []))
  expect(shapeById(after, "flow:0:node:Z")).toMatchObject({ x: left, y: 40 })
})

/** Three blocks, so a diagram can be removed from the middle by hand and the
 *  drawing keeps a gap the source has no block for. */
const sparseBoard = (): FullBoard =>
  revise(drawn(), `${source}\nflowchart TD\n  X[Read] --> Y[Write]\nflowchart LR\n  P[Ping] --> Q[Pong]`).after

const withoutDiagrams = (board: FullBoard, indices: number[]): FullBoard => {
  const doomed = board.shapes.filter(shape => indices.some(index => shape.id.startsWith(`flow:${index}:`)))
  const removals = [
    ...doomed.filter(shape => shape.kind === "arrow"),
    ...doomed.filter(shape => shape.kind !== "arrow"),
  ].map(shape => ({ op: "remove" as const, id: shape.id }))
  return applyBoardPatch({ design: board }, "design", removals, () => false)!.design!
}

test("a drawing holding only a later diagram is unchanged by a source that leaves the same gap", () => {
  const board = withoutDiagrams(sparseBoard(), [0, 2])
  const read = flowchartSource(board, "flow")
  expect(read.source).toBe("flowchart TD\n  X[Read]\n  Y[Write]\n  X --> Y")
  const plan = reviseFlowchart(read.source, { destination, board, namespace: "flow" })
  expect(plan.patch.ops).toEqual([])
  expect(plan.summary).toEqual({ added: 0, removed: 0, changed: 0, kept: 3 })
})

test("a sparse drawing pairs source blocks with sorted indices; relabel, append and removal keep identities", () => {
  const board = withoutDiagrams(sparseBoard(), [1])
  const read = flowchartSource(board, "flow")
  expect(read.source.startsWith("flowchart TD\n  A[Receive request]")).toBe(true)
  expect(read.source).toContain("flowchart LR\n  P[Ping]\n  Q[Pong]\n  P --> Q")
  const same = reviseFlowchart(read.source, { destination, board, namespace: "flow" })
  expect(same.patch.ops).toEqual([])
  expect(same.summary).toEqual({ added: 0, removed: 0, changed: 0, kept: 11 })
  /* The relabel lands on the later block's original index, not its source position. */
  const relabelled = revise(board, read.source.replace("P[Ping]", "P[Pinged]"))
  expect(relabelled.plan.patch.ops).toEqual([
    { op: "replace", shape: expect.objectContaining({ id: "flow:2:node:P", text: "Pinged" }) },
  ])
  const ping = shapeById(board, "flow:2:node:P")!
  if (!("x" in ping)) throw new Error("expected box")
  expect(shapeById(relabelled.after, "flow:2:node:P")).toMatchObject({ x: ping.x, y: ping.y, text: "Pinged" })
  /* A block the source gains takes an index strictly above the largest drawn. */
  const appended = revise(board, `${read.source}\nflowchart TD\n  Z[Finally]`)
  expect(shapeById(appended.after, "flow:3:node:Z")).toMatchObject({ text: "Finally" })
  /* A trailing block the source drops removes its original index and leaves the rest fixed. */
  const firstBlock = read.source.slice(0, read.source.indexOf("\n\n"))
  const trimmed = revise(board, firstBlock)
  expect(trimmed.plan.summary.removed).toBe(3)
  expect(shapeById(trimmed.after, "flow:2:node:P")).toBeUndefined()
  for (const shape of board.shapes.filter(candidate => candidate.id.startsWith("flow:0:"))) {
    expect(shapeById(trimmed.after, shape.id)).toEqual(shape)
  }
})

const inserted = (next: string): FullBoard => {
  const empty: FullBoard = { revision: 0, shapes: [] }
  const plan = mermaidFlowchart(next, { destination, board: empty, namespace: "flow", origin: { x: 100, y: 100 } })
  return applyBoardPatch({ design: empty }, "design", plan.patch.ops, () => false)!.design!
}

/** A chain of 80 nodes and 79 edges; renaming every node ID rebuilds the whole drawing. */
const chainSource = (ids: (index: number) => string): string => {
  const lines = ["flowchart TD"]
  for (let index = 0; index < 80; index += 1) lines.push(`  ${ids(index)}[Node ${index}]`)
  for (let index = 0; index < 79; index += 1) lines.push(`  ${ids(index)} --> ${ids(index + 1)}`)
  return lines.join("\n")
}

/** 80 nodes and 120 edges — the source bounds — so a full relabel is exactly 200 replacements. */
const wideSource = (word: string, edgeLabel: (edge: number) => string | null): string => {
  const lines = ["flowchart TD"]
  for (let index = 0; index < 80; index += 1) lines.push(`  N${index}[${word} ${index}]`)
  let edge = 0
  const arrow = (from: string, to: string) => {
    const text = edgeLabel(edge)
    lines.push(`  ${from} -->${text === null ? "" : `|${text}|`} ${to}`)
    edge += 1
  }
  for (let index = 0; index < 79; index += 1) arrow(`N${index}`, `N${index + 1}`)
  for (let index = 2; index <= 42; index += 1) arrow("N0", `N${index}`)
  return lines.join("\n")
}

test("a structural revision past the atomic 200-operation budget refuses before returning a patch", () => {
  const board = inserted(chainSource(index => `A${index}`))
  expect(() => reviseFlowchart(chainSource(index => `B${index}`), { destination, board, namespace: "flow" }))
    .toThrow("318 operations exceed the 200-operation revision budget; make a smaller structural revision")
})

test("a revision of exactly the 200-operation budget is accepted and applied", () => {
  const board = inserted(wideSource("Base", () => null))
  const { plan, after } = revise(board, wideSource("Next", edge => `e${edge}`))
  expect(plan.patch.ops).toHaveLength(200)
  expect(plan.patch.ops.every(op => op.op === "replace")).toBe(true)
  expect(plan.summary).toEqual({ added: 0, removed: 0, changed: 200, kept: 0 })
  expect(shapeById(after, "flow:0:node:N79")).toMatchObject({ text: "Next 79" })
  expect(shapeById(after, "flow:0:edge:119")).toMatchObject({ text: "e119", route: "auto" })
})

test("a new node clears foreign notes and ink as it clears foreign boxes (BD-31)", () => {
  const board = drawn()
  // E would normally land at (100, 580); a note and a stroke sit there.
  const marked = applyBoardPatch({ design: board }, "design", [
    { op: "add", shape: { id: "memo", kind: "text", x: 110, y: 600, text: "call the vendor first" } },
    { op: "add", shape: { id: "ink", kind: "path", points: [{ x: 150, y: 640 }, { x: 200, y: 700 }, { x: 240, y: 650 }] } },
  ], () => false)!.design!
  const { after } = revise(marked, `${source}\n C --> E[Done]`)
  const added = shapeById(after, "flow:0:node:E")
  if (added === undefined || !("w" in added)) throw new Error("expected box")
  for (const id of ["memo", "ink"]) {
    const other = boardDrawingBounds([shapeById(after, id)!])!
    expect({ id, overlaps: added.x < other.x + other.w && other.x < added.x + added.w && added.y < other.y + other.h && other.y < added.y + added.h })
      .toEqual({ id, overlaps: false })
  }
})

/* BD-30: every spelling the reader newly accepts reads back as canonical
   source, and that source draws the same shapes again. */
const SPELLINGS: Record<string, string> = {
  "graph TD": "graph TD\n A[a] --> B[b]",
  "flowchart TB": "flowchart TB\n A[a] --> B[b]",
  "flowchart RL": "flowchart RL\n A[a] --> B[b] --> C[c]",
  "flowchart BT": "flowchart BT\n A[a] --> B[b] --> C[c]",
  "chain": "flowchart TD\n A[a] --> B[b] --> C[c]",
  "& fan": "flowchart TD\n A[a] --> B[b] & C[c]",
  "-- text -->": "flowchart TD\n A[a] -- yes --> B[b]",
  "-.->": "flowchart TD\n A[a] -.-> B[b]",
  "==>": "flowchart TD\n A[a] ==> B[b]",
  "---": "flowchart LR\n A[a] --- B[b]\n B ---|joins| C[c]",
  "((circle))": "flowchart TD\n A((start)) --> B[b]",
  "([stadium])": "flowchart TD\n A([start]) --> B[b]",
  "[(cylinder)]": "flowchart TD\n A[(store)] --> B[b]",
  "paren in label": "flowchart TD\n A[run tests (fast)] --> B{ok (really)?}",
  "quoted label": "flowchart TD\n A[\"a [b] | c; d\"] -->|\"x | y\"| B[b]",
  "quoted label with a leading slash": "flowchart TD\n A[\"/api/login\"] --> B",
  "comment and classDef": "flowchart TD\n %% note\n A[a] --> B[b]\n classDef x fill:#f00",
  "bare-id target": "flowchart TD\n A[a] --> B",
  "id with dash": "flowchart TD\n step-1[a] --> step-2[b]",
  "long id": "flowchart TD\n aVeryLongNodeIdentifierThatIsLong[a] --> B[b]",
}

test("a drawing from each new spelling reads back as canonical source that draws the same shapes again", () => {
  for (const [name, spelling] of Object.entries(SPELLINGS)) {
    const board = inserted(spelling)
    const read = flowchartSource(board, "flow")
    /* Canonical: one header with a direction, then nodes, then edges, each link --> or ---. */
    expect({ name, header: read.source.split("\n")[0] }).toEqual({ name, header: expect.stringMatching(/^flowchart (TD|LR|RL|BT)$/) })
    for (const line of read.source.split("\n").slice(1)) expect({ name, line }).toEqual({ name, line: expect.stringMatching(/^  \S+(\[.*\]|\(.*\)|\{.*\}| (-->|---)(\|.*\|)? \S+)$/) })
    expect({ name, shapes: inserted(read.source).shapes }).toEqual({ name, shapes: board.shapes })
    /* And revising with the original spelling is no change at all. */
    expect({ name, ops: reviseFlowchart(spelling, { destination, board, namespace: "flow" }).patch.ops }).toEqual({ name, ops: [] })
  }
})

test("a line and an arrow between the same nodes are different edges, and revision turns one into the other", () => {
  const board = inserted("flowchart LR\n A[a] --- B[b]")
  expect(board.shapes.find(shape => shape.id === "flow:0:edge:0")).toMatchObject({ kind: "line", from: "flow:0:node:A", to: "flow:0:node:B" })
  const { plan, after } = revise(board, "flowchart LR\n A[a] --> B[b]")
  expect(plan.summary).toEqual({ added: 1, removed: 1, changed: 0, kept: 2 })
  expect(after.shapes.filter(shape => shape.kind === "arrow" || shape.kind === "line").map(shape => shape.kind)).toEqual(["arrow"])
})

test("a revision lists what its source said that the drawing does not show", () => {
  const board = inserted("flowchart TD\n A[a] --> B[b]")
  const plan = reviseFlowchart("flowchart TD\n %% keep\n A[a] -.-> B[b]", { destination, board, namespace: "flow" })
  expect(plan.patch.ops).toEqual([])
  expect(plan.unsaid).toEqual(["not drawn: the comment %% keep", "not drawn: A --> B is dotted; it is drawn as a plain arrow"])
})

/* BD-58: a head or a dash set by hand on a flowchart arrow has no flowchart
   spelling. The read-back lists it beside the source, and a revision keeps
   it on the arrow, whether the arrow stays or takes a new label. */
test("a head or dash set by hand on a flowchart arrow is unsaid and survives a revision", () => {
  const board = drawn()
  const dressed: FullBoard = {
    ...board,
    shapes: board.shapes.map((shape) =>
      shape.id === "flow:0:edge:1" ? { ...shape, toHead: "triangle" as const, dash: true as const }
      : shape.id === "flow:0:edge:2" ? { ...shape, fromHead: "filled-diamond" as const }
      : shape,
    ),
  }
  const read = flowchartSource(dressed, "flow")
  expect(read.source).toBe(flowchartSource(board, "flow").source)
  expect(read.unsaid).toEqual(["C is green", "B --> C has ends none → triangle", "B --> C is dashed", "B --> D has ends filled-diamond → arrow", "D --> A is routed by hand"])
  /* The same source: nothing to do, the ends untouched. */
  expect(revise(dressed, read.source).plan.patch.ops).toEqual([])
  /* A new label on the dressed arrow: replaced in place, its ends riding along. */
  const { after } = revise(dressed, read.source.replace("B -->|yes| C", "B -->|ok| C"))
  expect(shapeById(after, "flow:0:edge:1")).toMatchObject({ text: "ok", toHead: "triangle", dash: true })
  expect(shapeById(after, "flow:0:edge:2")).toMatchObject({ fromHead: "filled-diamond" })
})
