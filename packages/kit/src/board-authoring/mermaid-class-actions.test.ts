import { expect, test } from "bun:test"
import type { BoardPatchInput, BoardReadBoard } from "../../../tend/src/handle"
import type { ActionProps, Tend } from "../../../tend/src/index"
import { applyBoardPatch } from "../../../../apps/daemon/src/sessions/session-boards"
import { boardActions, mermaidRoute } from "./board-actions"

type FullBoard = Extract<BoardReadBoard, { shapes: unknown }>
const fixture = () => {
  let board: FullBoard = { revision: 0, shapes: [{ id: "anchor", kind: "rect", x: 20, y: 20, w: 120, h: 60, text: "Anchor" }] }
  const patches: BoardPatchInput[] = []
  const tend = { board: {
    read: async () => ({ boards: { sheet: board } }),
    patch: async (patch: BoardPatchInput) => {
      patches.push(patch)
      board = applyBoardPatch({ sheet: board }, "sheet", patch.ops, () => true, { artifacts: "agent" })!.sheet!
      return { revision: board.revision }
    },
  } } as unknown as Pick<Tend, "board">
  const ctx = { id: "design", sessions: [{ id: "session" }], caller: { kind: "agent", sessionId: "session" } } as unknown as ActionProps
  const insert = (source: string, other: object = {}) => boardActions.boardMermaid.run(tend, { board: "sheet", namespace: "classproof", source, x: 200, y: 100, ...other } as never, ctx)
  const read = () => boardActions.boardMermaidSource.run(tend, { board: "sheet", namespace: "classproof" }, ctx)
  const revise = (source: string) => boardActions.boardMermaidRevise.run(tend, { board: "sheet", namespace: "classproof", source }, ctx)
  return { insert, read, revise, patches, board: () => board, tend, ctx }
}

test("boardMermaid dispatches classDiagram as one native patch, then generalized source and revise use the class ID scheme", async () => {
  const f = fixture()
  const source = "classDiagram\n class A {\n +int age\n }\n A <|-- B"
  expect(mermaidRoute(source)).toEqual({ converter: "classDiagram" })
  const inserted = await f.insert(source)
  expect(inserted.kept).toBe("native")
  expect(f.patches).toHaveLength(1)
  expect(f.board().shapes.some(shape => shape.id === "classproof:0:class:TB:A")).toBe(true)
  expect(f.board().shapes.some(shape => shape.kind === "arrow" && shape.fromHead === "triangle")).toBe(true)
  const read = await f.read()
  expect(read.type).toBe("classDiagram")
  expect(read.source).toContain("A <|-- B")
  const unchanged = await f.revise(read.source)
  expect(unchanged).toMatchObject({ unchanged: true })
  expect(f.patches).toHaveLength(1)
  const changed = await f.revise(read.source.replace("+int age", "+int years"))
  expect(changed.summary.changed).toBe(1)
  expect(f.patches).toHaveLength(2)
  expect(f.patches[1]!.ops).toHaveLength(1)
  expect(f.board().shapes.find(shape => shape.id === "classproof:0:class:TB:A")).toMatchObject({ text: "A\n+int years" })
})

test("class insertion beside an anchor reports the placed side", async () => {
  const f = fixture()
  const result = await f.insert("classDiagram\n class A\n A --> B", { x: undefined, y: undefined, anchor: "anchor", relation: "below", gap: 30 })
  expect(result.side).toBe("below")
  expect(result.origin.y).toBeGreaterThanOrEqual(110)
})

test("unsupported and mixed class sources refuse before any Board patch", async () => {
  const f = fixture()
  await expect(f.insert("classDiagram\n class A\n note for A \"hi\"")).rejects.toThrow("note")
  await expect(f.insert("classDiagram\n class A\nerDiagram\n A ||--|| B : owns")).rejects.toThrow("Mixed")
  await expect(f.insert("classDiagram\n A --> B : many")).rejects.toThrow("cardinality")
  await expect(f.insert('classDiagram\n class A["First<br>Second"]')).rejects.toThrow("formatting")
  await expect(f.insert("classDiagram\n A --> B : **owns**")).rejects.toThrow("formatting")
  expect(f.patches).toHaveLength(0)
})
