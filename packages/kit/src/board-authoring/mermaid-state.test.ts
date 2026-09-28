import { expect, test } from "bun:test"
import type { BoardReadBoard } from "../../../tend/src/handle"
import { decodeBoardShape, BOARD_MAX_SHAPES } from "../../../boards/src/board-geometry"
import { scoreDrawing } from "../../../boards/src/drawing-scorecard"
import { applyBoardPatch } from "../../../../apps/daemon/src/sessions/session-boards"
import docs from "./mermaid-state-doc-examples.json"
import { mermaidState, readStateDiagram } from "./mermaid-state"

const board = (): BoardReadBoard => ({ revision: 7, shapes: [] })
const input = () => ({
  destination: { context: "work", board: "map" }, board: board(),
  namespace: "draft", origin: { x: 100, y: 200 },
})
const shapesOf = (source: string) => mermaidState(source, input()).patch.ops.flatMap(op =>
  op.op === "add" ? [decodeBoardShape(op.shape, "shape", detail => { throw new Error(detail) })] : [])

test("states, start and end, choice, fork and join become bound native shapes", () => {
  const shapes = shapesOf(`stateDiagram-v2
    [*] --> Draft
    state "Under review" as Review
    Draft --> Review: submit
    Review : wait for approval
    state Decision <<choice>>
    Review --> Decision
    Decision --> Published : yes
    state Split <<fork>>
    Published --> Split
    Split --> A
    Split --> B
    state Merge <<join>>
    A --> Merge
    B --> Merge
    Merge --> [*]`)
  const byId = (id: string) => shapes.find(shape => shape.id === `draft:0:state:TB:${id}`)
  expect(byId("start")).toMatchObject({ kind: "ellipse", w: 20, h: 20 })
  expect(byId("end")).toMatchObject({ kind: "ellipse", w: 20, h: 20 })
  expect(byId("node:Review")).toMatchObject({ kind: "rect", text: "Under review\nwait for approval" })
  expect(byId("choice:Decision")).toMatchObject({ kind: "diamond" })
  expect(byId("fork:Split")).toMatchObject({ kind: "rect", w: 80, h: 12 })
  expect(byId("join:Merge")).toMatchObject({ kind: "rect", w: 80, h: 12 })
  expect(shapes.filter(shape => shape.kind === "arrow")).toHaveLength(10)
  expect(shapes.find(shape => shape.kind === "arrow" && shape.text === "submit"))
    .toMatchObject({ from: "draft:0:state:TB:node:Draft", to: "draft:0:state:TB:node:Review" })
})

test("parallel transitions have separate ordered-pair IDs and independent event labels", () => {
  const first = shapesOf("stateDiagram-v2\nA --> B: accept\nA --> B: reject")
  const second = shapesOf("stateDiagram-v2\nA --> B: renamed\nA --> B: reject")
  const arrows = first.filter(shape => shape.kind === "arrow")
  expect(arrows).toHaveLength(2)
  expect(arrows.map(shape => shape.id)).toEqual(second.filter(shape => shape.kind === "arrow").map(shape => shape.id))
  expect(arrows[0]?.id).not.toBe(arrows[1]?.id)
  expect(arrows.map(shape => shape.text)).toEqual(["accept", "reject"])
  const patch = mermaidState("stateDiagram-v2\nA --> B: accept\nA --> B: reject", { ...input(), board: { revision: 0, shapes: [] } }).patch
  const drawn = applyBoardPatch(undefined, "map", patch.ops, () => true, { create: true })!.map!
  expect(scoreDrawing(drawn).labelOverlaps).toBe(0)
})

test("six-state fixture with choice, fork, join and a loop does not route through boxes", () => {
  const source = `stateDiagram-v2
    [*] --> Draft
    Draft --> Review : submit
    state Decision <<choice>>
    Review --> Decision
    Decision --> Fix : revise
    Fix --> Review : resubmit
    Decision --> Approved : accept
    state Split <<fork>>
    Approved --> Split
    Split --> Published
    Split --> Archived
    state Merge <<join>>
    Published --> Merge
    Archived --> Merge
    Merge --> [*]`
  const plan = mermaidState(source, { ...input(), board: { revision: 0, shapes: [] } })
  const drawn = applyBoardPatch(undefined, "map", plan.patch.ops, () => true, { create: true })!.map!
  const score = scoreDrawing(drawn)
  expect(score.nodes).toBe(11)
  expect(score.through).toBe(0)
})

test("direction selects ranks and turns fork and join bars across the flow", () => {
  for (const direction of ["TB", "BT", "LR", "RL"] as const) {
    const shapes = shapesOf(`stateDiagram-v2\ndirection ${direction}\nstate F <<fork>>\nA --> F\nF --> B`)
    const a = shapes.find(shape => shape.id.endsWith(":node:A"))!
    const b = shapes.find(shape => shape.id.endsWith(":node:B"))!
    const bar = shapes.find(shape => shape.id.endsWith(":fork:F"))!
    if (a.kind !== "rect" || b.kind !== "rect" || bar.kind !== "rect") throw new Error("expected rectangles")
    if (direction === "TB") expect(a.y).toBeLessThan(b.y)
    if (direction === "BT") expect(a.y).toBeGreaterThan(b.y)
    if (direction === "LR") expect(a.x).toBeLessThan(b.x)
    if (direction === "RL") expect(a.x).toBeGreaterThan(b.x)
    expect([bar.w, bar.h]).toEqual(direction === "TB" || direction === "BT" ? [80, 12] : [12, 80])
  }
})

test("all 21 literal mermaid-example fences at mermaid@12.0.0 convert or refuse by construct", () => {
  // Source: packages/mermaid/src/docs/syntax/stateDiagram.md at the pinned tag.
  // Each JSON source string is the exact UTF-8 content between its fence lines,
  // including indentation, blank lines and its final newline.
  expect(docs.tag).toBe("mermaid@12.0.0")
  expect(docs.peeledCommit).toBe("98a0945418c76238f15df2afaddbba4272656c3b")
  expect(docs.sha256).toBe("161c0aa290e79ddd5ced601a36dff946083214d8664bc697b86e1aea0989c583")
  const expected: [line: number, because: string | null][] = [
    [10, "front matter"], [26, null], [52, "composite state"], [71, "front matter"],
    [99, null], [106, null], [113, null], [125, null], [132, null], [142, null],
    [156, "composite state"], [175, "composite state"], [196, "composite state"],
    [222, null], [235, null], [255, "note"], [270, "composite state"],
    [294, "composite state"], [399, "accTitle"], [433, "accTitle"], [461, "classDef"],
  ]
  expect(docs.examples).toHaveLength(expected.length)
  for (const [index, example] of docs.examples.entries()) {
    const [line, because] = expected[index]!
    expect(example.line, `fence ${index + 1}`).toBe(line)
    expect(example.source.endsWith("\n"), `fence ${index + 1}`).toBe(true)
    if (because) expect(() => mermaidState(example.source, input()), `fence ${index + 1}`).toThrow(because)
    else expect(shapesOf(example.source).length, `fence ${index + 1}`).toBeGreaterThan(0)
  }
})

test("comments are reported, and unsupported constructs never return a partial patch", () => {
  const parsed = readStateDiagram("stateDiagram-v2\nA --> B %% explains event\n%% another comment")
  expect(parsed.unsaid).toHaveLength(2)
  for (const [source, name] of [
    ["stateDiagram-v2\nA --> B\nstate C {\n}", "composite state"],
    ["stateDiagram-v2\nA --> B\nnote left of A : text", "note"],
    ["stateDiagram-v2\nA --> B\nstyle A fill:red", "style"],
    ["stateDiagram-v2\nA --> B\n--", "concurrency"],
    ["stateDiagram-v2\nA\nmindmap", "mindmap"],
  ]) expect(() => mermaidState(source, input())).toThrow(name)
  expect(readStateDiagram("stateDiagram-v2\nstate mindmap").graphs[0]?.nodes.map(node => node.id)).toEqual(["mindmap"])
})

test("insertion refuses alias and event text that native readback cannot spell", () => {
  for (const [source, construct] of [
    ['stateDiagram-v2\nstate "A;B" as X', "alias"],
    ['stateDiagram-v2\nstate "A%%B" as X', "alias"],
    ['stateDiagram-v2\nA --> B : "go;now"', "event"],
    ['stateDiagram-v2\nA --> B : "go%%now"', "event"],
  ]) expect(() => mermaidState(source, input())).toThrow(construct)
})

test("validates collision, source, shape and patch budgets", () => {
  const made = shapesOf("stateDiagram-v2\nA --> B")
  expect(() => mermaidState("stateDiagram-v2\nA --> B", { ...input(), board: { revision: 8, shapes: made } })).toThrow("collision")
  expect(() => mermaidState("stateDiagram-v2\nA --> B", { ...input(), board: { revision: 8, unchanged: true } })).toThrow("full board")
  expect(() => mermaidState("stateDiagram-v2\nA --> B", { ...input(), origin: { x: Infinity, y: 0 } })).toThrow("finite")
  expect(() => mermaidState("stateDiagram-v2\nA --> B", { ...input(), board: { revision: 8, shapes: Array.from({ length: BOARD_MAX_SHAPES - 1 }, (_, i) => ({ id: `e${i}`, kind: "text", x: i, y: 0, text: "." })) } })).toThrow(`${BOARD_MAX_SHAPES} shapes`)
  expect(() => readStateDiagram(`stateDiagram-v2\n${Array.from({ length: 81 }, (_, i) => `N${i}`).join("\n")}`)).toThrow("80 states")
})
