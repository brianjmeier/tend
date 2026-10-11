import { expect, test } from "bun:test"
import { applyBoardPatch } from "../../../../apps/daemon/src/sessions/session-boards"
import { mermaidMindmap } from "./mermaid-mindmap"
import { mindmapSource, reviseMindmap } from "./mermaid-mindmap-revision"

const destination = { station: "design", board: "map" }
const source = "mindmap\n  root[Root]\n    First\n      One\n    Second\n      Two"
const insert = (text = source) => {
  const patch = mermaidMindmap(text, { destination, board: { revision: 0, shapes: [] }, namespace: "idea", origin: { x: 0, y: 0 } }).patch
  return applyBoardPatch({ map: { revision: 0, shapes: [] } }, "map", patch.ops, () => false, { artifacts: "agent" })!.map!
}
const revise = (text: string, board: ReturnType<typeof insert>) => reviseMindmap(text, { destination, board, namespace: "idea" })

test("canonical source has two-space indentation and board top-to-bottom sibling order", () => {
  const board = insert()
  const read = mindmapSource(board, "idea")
  expect(read.source).toBe("mindmap\n  root[Root]\n    First\n      One\n    Second\n      Two")
  const reparsed = mermaidMindmap(read.source, { destination, board: { revision: 0, shapes: [] }, namespace: "idea", origin: { x: 0, y: 0 } })
  const native = reparsed.patch.ops.flatMap(op => op.op === "add" ? [op.shape] : [])
  expect(native.filter(shape => shape.kind !== "line").map(shape => [shape.id, shape.kind, "text" in shape ? shape.text : undefined]))
    .toEqual(board.shapes.filter(shape => shape.kind !== "line").map(shape => [shape.id, shape.kind, "text" in shape ? shape.text : undefined]))
  expect(native.filter(shape => shape.kind === "line").map(shape => [shape.from, shape.to]))
    .toEqual(board.shapes.filter(shape => shape.kind === "line").map(shape => [shape.from, shape.to]))
  expect(revise(read.source, board)).toMatchObject({ patch: { ops: [] }, unchanged: true })
  const first = board.shapes.find(shape => shape.kind === "text" && shape.text === "First")!
  const second = board.shapes.find(shape => shape.kind === "text" && shape.text === "Second")!
  if (first.kind !== "text" || second.kind !== "text") throw new Error("expected text")
  const reordered = applyBoardPatch({ map: board }, "map", [
    { op: "set", id: first.id, fields: { y: second.y + 200 } },
  ], () => false, { artifacts: "agent" })!.map!
  expect(mindmapSource(reordered, "idea").source).toContain("    Second\n      Two\n    First\n      One")
  expect(revise(mindmapSource(reordered, "idea").source, reordered).unchanged).toBe(true)
})

test("a hand-moved child keeps its position when a sibling is added", () => {
  const board = insert()
  const child = board.shapes.find(shape => shape.kind === "text" && shape.text === "First")!
  if (child.kind !== "text") throw new Error("expected text")
  const moved = applyBoardPatch({ map: board }, "map", [{ op: "set", id: child.id, fields: { x: child.x + 90 } }], () => false, { artifacts: "agent" })!.map!
  const plan = revise("mindmap\n  root[Root]\n    First\n      One\n    New\n    Second\n      Two", moved)
  const changed = applyBoardPatch({ map: moved }, "map", plan.patch.ops, () => false, { artifacts: "agent" })!.map!
  expect(changed.shapes.find(shape => shape.id === child.id)).toMatchObject({ x: child.x + 90 })
  expect(changed.shapes.some(shape => shape.kind === "text" && shape.text === "New")).toBe(true)
  const canonical = mindmapSource(changed, "idea").source
  expect(canonical).toContain("New")
  const reparsed = mermaidMindmap(canonical, { destination, board: { revision: 0, shapes: [] }, namespace: "idea", origin: { x: 0, y: 0 } })
  const ids = reparsed.patch.ops.flatMap(op => op.op === "add" ? [op.shape.id] : []).sort()
  expect(ids).toEqual(changed.shapes.map(shape => shape.id).sort())
})

test("foreign rewiring refuses by line ID without a patch", () => {
  const board = insert()
  const line = board.shapes.find(shape => shape.kind === "line")!
  const foreign = { id: "foreign", kind: "text" as const, x: 900, y: 0, text: "foreign" }
  const rewired = applyBoardPatch({ map: { ...board, shapes: [...board.shapes, foreign] } }, "map", [
    { op: "set", id: line.id, fields: { to: foreign.id } },
  ], () => false, { artifacts: "agent" })!.map!
  expect(() => mindmapSource(rewired, "idea")).toThrow(line.id)
  expect(() => revise(source, rewired)).toThrow("foreign")
})

test("a changed explicit label updates in place and leaves a bound text branch alone", () => {
  const board = insert()
  const root = board.shapes.find(shape => shape.kind === "rect")!
  const plan = revise("mindmap\n  root[New Root]\n    First\n      One\n    Second\n      Two", board)
  expect(plan.summary.changed).toBe(1)
  const changed = applyBoardPatch({ map: board }, "map", plan.patch.ops, () => false, { artifacts: "agent" })!.map!
  expect(changed.shapes.find(shape => shape.id === root.id)).toMatchObject({ text: "New Root" })
  expect(changed.shapes.filter(shape => shape.kind === "line")).toHaveLength(4)
})
