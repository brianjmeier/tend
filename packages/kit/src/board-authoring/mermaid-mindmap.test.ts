import { expect, test } from "bun:test"
import { BOARD_MAX_SHAPES, decodeBoardShape } from "../../../boards/src/board-geometry"
import { boardArrowEnds } from "../../../boards/src/board-fit"
import { lineHeadsOf } from "../../../boards/src/board-line-ends"
import { scoreDrawing, scorecardLayout } from "../../../boards/src/drawing-scorecard"
import { applyBoardPatch } from "../../../../apps/daemon/src/sessions/session-boards"
import { readMindmap, mermaidMindmap } from "./mermaid-mindmap"

const input = () => ({
  destination: { station: "design", board: "architecture" },
  board: { revision: 7, shapes: [] }, namespace: "map1", origin: { x: 40, y: 60 },
})

test("nearest shallower node owns a child even when indentation is irregular", () => {
  const parsed = readMindmap("mindmap\n Root\n   A\n      B\n    C\n  D")
  expect(parsed.nodes.map(node => [node.text, node.parent])).toEqual([
    ["Root", undefined], ["A", 0], ["B", 1], ["C", 1], ["D", 0],
  ])
})

test("bare labels become text shapes and all branches are bound headless lines", () => {
  const plan = mermaidMindmap("mindmap\n Root\n   a[Square]\n   b(Round)\n   c((Circle))\n   Plain", input())
  const shapes = plan.patch.ops.flatMap(op => op.op === "add" ? [op.shape] : [])
  expect(shapes.slice(0, 5).map(shape => shape.kind)).toEqual(["text", "rect", "rect", "ellipse", "text"])
  expect(shapes[1]!.id).toBe("map1:node:i:a")
  expect(shapes.slice(5).map(shape => shape.kind)).toEqual(["line", "line", "line", "line"])
  for (const line of shapes.slice(5)) {
    if (line.kind !== "line") throw new Error("expected line")
    expect(line.from).toBe(shapes[0]!.id)
    expect(shapes.some(shape => shape.id === line.to)).toBe(true)
    expect(lineHeadsOf(line)).toEqual({ from: "none", to: "none" })
  }
  expect(mermaidMindmap("mindmap\n Root\n   a[Square]", input())).toEqual(mermaidMindmap("mindmap\n Root\n   a[Square]", input()))
})

test("comments are unsaid; unsupported semantics refuse the entire source", () => {
  expect(mermaidMindmap("%% heading\nmindmap\n  Root %% root note\n    Child", input()).unsaid).toHaveLength(2)
  for (const [source, reason] of [
    ["mindmap\n Root:::urgent", "class"],
    ["mindmap\n Root\n classDef urgent fill:red", "class"],
    ["mindmap\n Root\n ::icon(fa fa-book)", "icon"],
    ["mindmap\n Root<br/>tail", "HTML"],
    ["mindmap\n Root\n   sequenceDiagram", "sequenceDiagram"],
    ["%%{init: {}}%%\nmindmap\n Root", "directive"],
    ["mindmap\n Root\n  bad[unclosed", "shape"],
    ["mindmap\n Root\n Root2", "root"],
  ]) expect(() => mermaidMindmap(source, input())).toThrow(reason)
  expect(mermaidMindmap("mindmap\n Root\n   s[sequenceDiagram]", input()).patch.ops.some(op => op.op === "add" && op.shape.kind === "rect" && op.shape.text === "sequenceDiagram")).toBe(true)
})

test("a bound line follows a text node moved through the real patcher", () => {
  const plan = mermaidMindmap("mindmap\n Root\n  Child", input())
  const inserted = applyBoardPatch({ architecture: { revision: 0, shapes: [] } }, "architecture", plan.patch.ops, () => false, { artifacts: "agent" })!
  const root = inserted.architecture!.shapes.find(shape => shape.kind === "text" && shape.text === "Root")!
  const line = inserted.architecture!.shapes.find(shape => shape.kind === "line")!
  if (root.kind !== "text" || line.kind !== "line") throw new Error("expected text and line")
  expect(line.from).toBe(root.id)
  const beforeEnds = boardArrowEnds(line, new Map(inserted.architecture!.shapes.map(shape => [shape.id, shape])))!
  const moved = applyBoardPatch(inserted, "architecture", [{ op: "set", id: root.id, fields: { x: root.x + 90 } }], () => false, { artifacts: "agent" })!
  const movedRoot = moved.architecture!.shapes.find(shape => shape.id === root.id)!
  const movedLine = moved.architecture!.shapes.find(shape => shape.id === line.id)!
  expect(movedRoot).toMatchObject({ x: root.x + 90 })
  expect(movedLine).toMatchObject({ from: root.id, to: line.to })
  if (movedLine.kind !== "line") throw new Error("expected line")
  const afterEnds = boardArrowEnds(movedLine, new Map(moved.architecture!.shapes.map(shape => [shape.id, shape])))!
  expect(afterEnds.from).not.toEqual(beforeEnds.from)
})

test("node identity survives a new sibling, including a label-path key", () => {
  const before = mermaidMindmap("mindmap\n root[Root]\n  A\n  B", input())
  const after = mermaidMindmap("mindmap\n root[Root]\n  A\n  New\n  B", input())
  const ids = (plan: typeof before) => plan.patch.ops.flatMap(op => op.op === "add" && op.shape.kind !== "line" ? [op.shape.id] : [])
  expect(ids(after).filter(id => ids(before).includes(id))).toHaveLength(3)
})

test("bounded patch and destination admission refuse before drawing", () => {
  const source = `mindmap\n root\n${Array.from({ length: 80 }, (_, index) => `  Child ${index}`).join("\n")}`
  expect(() => mermaidMindmap(source, input())).toThrow("80")
  expect(() => mermaidMindmap("mindmap\n Root", { ...input(), board: { revision: 0, shapes: Array(BOARD_MAX_SHAPES).fill({ id: "old", kind: "text", x: 0, y: 0, text: "old" }) } })).toThrow("shapes")
  expect(() => mermaidMindmap("mindmap\n Root", { ...input(), origin: { x: Infinity, y: 0 } })).toThrow("finite")
  expect(() => mermaidMindmap(`mindmap\n ${"a".repeat(60)}[Long id]`, input())).toThrow("shorten")
})

test("scorecard fixture: a root, four branches and twelve leaves have no through routes", () => {
  const source = `mindmap\n Root\n${Array.from({ length: 4 }, (_, branch) => `  Branch ${branch + 1}\n${Array.from({ length: 3 }, (_, leaf) => `    Leaf ${branch + 1}.${leaf + 1}`).join("\n")}`).join("\n")}`
  const plan = mermaidMindmap(source, input())
  const shapes = plan.patch.ops.flatMap(op => op.op === "add" ? [op.shape] : [])
  expect(shapes.filter(shape => shape.kind === "line")).toHaveLength(16)
  const board = scorecardLayout({ revision: 1, shapes })
  expect(scoreDrawing(board).through).toBe(0)
})
