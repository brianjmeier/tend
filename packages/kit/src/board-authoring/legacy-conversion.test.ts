import { expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import type { BoardReadBoard } from "../../../tend/src/handle"
import { BOARD_MAX_OPS_PER_PATCH } from "../../../boards/src/board-geometry"
import { boardToSvg } from "../../../boards/src/board-svg"

const noPages = (page: { readonly id: string }): never => { throw new Error(`The board drew page ${page.id} without its face.`) }
import { planLegacyConversion } from "./legacy-conversion"

type FullBoard = Extract<BoardReadBoard, { shapes: unknown }>
const stored = JSON.parse(readFileSync(join(import.meta.dir, "fixtures/legacy-conversion-boards.json"), "utf8")) as Record<string, FullBoard>
const flow = stored.flowchart!
const er = stored.er!
const classes = stored.class!
const mindmap = stored.mindmap!
const state = stored.state!
const target = { session: "session-1", board: "sheet" }
const sourceOf = (board: BoardReadBoard, id: string): string => {
  if (!("shapes" in board)) throw new Error("full fixture required")
  const shape = board.shapes.find((entry) => entry.id === id)
  if (shape?.kind !== "mermaid") throw new Error("legacy fixture required")
  return shape.source
}
const plan = (board = flow, id = "legacy-flow") => planLegacyConversion({
  board, target, id, expectedRevision: board.revision, expectedSource: sourceOf(board, id),
})

test("a stored flowchart becomes one guarded remove plus native adds without changing neighbours", () => {
  const result = plan()
  expect(result.type).toBe("flowchart")
  expect(result.patch).toMatchObject({ ...target, expectedRevision: 7 })
  expect(result.patch.ops[0]).toEqual({ op: "remove", id: "legacy-flow" })
  expect(result.patch.ops.filter((op) => op.op === "add").map((op) => op.op === "add" ? op.shape.kind : "")).toEqual(["rect", "rect", "arrow"])
  expect(result.ids.every((id) => id !== "legacy-flow" && !flow.shapes.some((shape) => shape.id === id))).toBe(true)
  expect(result.patch.ops.filter((op) => op.op === "add").every((op) => op.op === "add" && op.at !== undefined)).toBe(true)
  expect(result.patch.ops.slice(1).map((op) => op.op === "add" ? op.at : undefined)).toEqual([1, 2, 3])
  expect(result.origin.x).toBeGreaterThanOrEqual(40)
  expect(result.origin.y).toBeGreaterThanOrEqual(60)
  expect(result.clearedSelection).toEqual(["legacy-flow"])
  const native = {
    revision: 8,
    shapes: [flow.shapes[0]!, ...result.patch.ops.flatMap((op) => op.op === "add" ? [op.shape] : [])],
  }
  const svg = boardToSvg(native, noPages).svg
  expect(svg).toContain("Read")
  expect(svg).toContain("Write")
  expect(native.shapes.some((shape) => shape.kind === "mermaid")).toBe(false)
})

test("a stored ER block becomes native entities and relationships, with a clear extent", () => {
  const result = plan(er, "legacy-er")
  expect(result.type).toBe("erDiagram")
  expect(result.patch.expectedRevision).toBe(3)
  expect(result.patch.ops.map((op) => op.op)).toEqual(["remove", "add", "add", "add"])
  expect(result.patch.ops.filter((op) => op.op === "add").map((op) => op.op === "add" ? op.shape.kind : "")).toEqual(["rect", "rect", "line"])
  expect(result.origin).toMatchObject({ x: 100, y: 200 })
})

test("a station board keeps its owner on the planned guarded patch", () => {
  const result = planLegacyConversion({
    board: er, target: { station: "design", board: "notes" }, id: "legacy-er",
    expectedRevision: 3, expectedSource: sourceOf(er, "legacy-er"),
  })
  expect(result.patch).toMatchObject({ station: "design", board: "notes", expectedRevision: 3 })
  expect(result.patch).not.toHaveProperty("session")
})

test("a stored class block becomes separate classes and a bound inheritance relation", () => {
  const result = plan(classes, "legacy-class")
  expect(result.type).toBe("classDiagram")
  expect(result.patch.expectedRevision).toBe(2)
  expect(result.patch.ops.map((op) => op.op)).toEqual(["remove", "add", "add", "add"])
  expect(result.patch.ops.filter((op) => op.op === "add").map((op) => op.op === "add" ? op.shape.kind : "")).toEqual(["rect", "rect", "arrow"])
  expect(result.ids.every((id) => id !== "legacy-class")).toBe(true)
})

test("a stored mindmap block becomes selectable nodes and bound branches", () => {
  const result = plan(mindmap, "legacy-map")
  expect(result.type).toBe("mindmap")
  expect(result.patch.expectedRevision).toBe(5)
  expect(result.patch.ops.map((op) => op.op)).toEqual(["remove", "add", "add", "add", "add", "add"])
  expect(result.patch.ops.filter((op) => op.op === "add").map((op) => op.op === "add" ? op.shape.kind : "")).toEqual(["text", "rect", "rect", "line", "line"])
})

test("a stored state block becomes selectable states and bound transitions", () => {
  const result = plan(state, "legacy-state")
  expect(result.type).toBe("stateDiagram")
  expect(result.patch.expectedRevision).toBe(6)
  expect(result.patch.ops[0]).toEqual({ op: "remove", id: "legacy-state" })
  expect(result.patch.ops.slice(1).every((op) => op.op === "add" && op.shape.kind !== "mermaid")).toBe(true)
  expect(result.ids).toHaveLength(result.patch.ops.length - 1)
})

test("source and revision must match the caller's exact observation", () => {
  expect(() => planLegacyConversion({ board: flow, target, id: "legacy-flow", expectedRevision: 6, expectedSource: sourceOf(flow, "legacy-flow") })).toThrow("revision 7")
  expect(() => planLegacyConversion({ board: flow, target, id: "legacy-flow", expectedRevision: 7, expectedSource: "flowchart TD\nA[X]" })).toThrow("source changed")
  expect(() => planLegacyConversion({ board: flow, target, id: "missing", expectedRevision: 7, expectedSource: "x" })).toThrow("no longer")
})

test("unsupported source, outside connectors and namespace collisions refuse before writing", () => {
  const unsupported = { ...flow, shapes: flow.shapes.map((shape) => shape.id === "legacy-flow" && shape.kind === "mermaid" ? { ...shape, source: "sequenceDiagram\nA->>B: ping" } : shape) }
  const original = JSON.stringify(unsupported)
  expect(() => plan(unsupported)).toThrow("No native sequenceDiagram converter")
  expect(JSON.stringify(unsupported)).toBe(original)
  const connected = { ...flow, shapes: [...flow.shapes, { id: "outside", kind: "arrow" as const, from: "note", to: "legacy-flow" }] }
  expect(() => plan(connected)).toThrow("connected")
  const occupied = { ...flow, shapes: [...flow.shapes, { id: "legacy0:foreign", kind: "text" as const, x: 0, y: 0, text: "reserved" }] }
  expect(plan(occupied).namespace).toBe("legacy1")
})

test("a whole-block link is reported as unsaid and requires explicit acceptance", () => {
  const linked = { ...flow, shapes: flow.shapes.map((shape) => shape.id === "legacy-flow" ? { ...shape, link: { session: "worker" } } : shape) }
  const original = JSON.stringify(linked)
  expect(() => plan(linked)).toThrow(/whole-block link.*worker.*Accept this loss explicitly/)
  expect(JSON.stringify(linked)).toBe(original)

  const accepted = planLegacyConversion({
    board: linked, target, id: "legacy-flow", expectedRevision: linked.revision,
    expectedSource: sourceOf(linked, "legacy-flow"), acceptUnsaid: true,
  })
  expect(accepted.unsaid).toEqual(['the whole-block link to session "worker" has no unambiguous native target'])
  expect(accepted.patch).toMatchObject({ ...target, expectedRevision: 7 })
  expect(accepted.patch.ops[0]).toEqual({ op: "remove", id: "legacy-flow" })
  expect(accepted.patch.ops.slice(1).every((op) => op.op === "add" && op.shape.kind !== "mermaid" && op.shape.link === undefined)).toBe(true)
})

test("a source comment's omitted meaning requires explicit acceptance", () => {
  const comment = { ...flow, shapes: flow.shapes.map((shape) => shape.id === "legacy-flow" && shape.kind === "mermaid"
    ? { ...shape, source: "flowchart TD\n%% A reviewer note\nA[One]" } : shape) }
  expect(() => plan(comment)).toThrow("Accept this loss explicitly")
  const accepted = planLegacyConversion({
    board: comment, target, id: "legacy-flow", expectedRevision: comment.revision,
    expectedSource: sourceOf(comment, "legacy-flow"), acceptUnsaid: true,
  })
  expect(accepted.unsaid).toEqual(["not drawn: the comment %% A reviewer note"])
  expect(accepted.patch.ops[0]).toEqual({ op: "remove", id: "legacy-flow" })
})

test("the remove and adds share the patch budget", () => {
  const nodes = Array.from({ length: 80 }, (_, i) => `N${i}[Node]`)
  const edges: string[] = []
  for (let to = 1; to < 80 && edges.length < 120; to++) {
    for (let from = 0; from < to && edges.length < 120; from++) edges.push(`N${from} --> N${to}`)
  }
  const source = ["flowchart TD", ...nodes, ...edges].join("\n")
  const tooLarge = { ...flow, shapes: flow.shapes.map((shape) => shape.id === "legacy-flow" && shape.kind === "mermaid" ? { ...shape, source } : shape) }
  expect(() => plan(tooLarge)).toThrow(`Conversion needs ${BOARD_MAX_OPS_PER_PATCH + 1} operations`)
})

test("a whole-block board link names its board, shape and holder in what is unsaid", () => {
  const linked = { ...flow, shapes: flow.shapes.map((shape) => shape.id === "legacy-flow" ? { ...shape, link: { to: { station: "prs", board: "queue", shape: "row-7" } } } : shape) }
  const accepted = planLegacyConversion({
    board: linked, target, id: "legacy-flow", expectedRevision: linked.revision,
    expectedSource: sourceOf(linked, "legacy-flow"), acceptUnsaid: true,
  })
  expect(accepted.unsaid).toEqual(["the whole-block link to board queue shape row-7 on station prs has no unambiguous native target"])
})
