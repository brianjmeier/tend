import { expect, test } from "bun:test"
import type { BoardPatchInput, BoardReadBoard } from "../../../tend/src/handle"
import type { ActionProps, Tend } from "../../../tend/src/index"
import { applyBoardPatch } from "../../../../apps/daemon/src/sessions/session-boards"
import { boardActions, mermaidRoute } from "./board-actions"

type FullBoard = Extract<BoardReadBoard, { shapes: unknown }>
function fixture() {
  let board: FullBoard = { revision: 7, shapes: [] }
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
  const insert = (source: string) => boardActions.boardMermaid.run(tend, { board: "sheet", namespace: "map", source, x: 40, y: 60 } as never, ctx)
  const read = () => boardActions.boardMermaidSource.run(tend, { board: "sheet", namespace: "map" }, ctx)
  const revise = (source: string) => boardActions.boardMermaidRevise.run(tend, { board: "sheet", namespace: "map", source }, ctx)
  return { tend, ctx, patches, board: () => board, insert, read, revise }
}

test("boardMermaid routes mindmaps to native shapes and generalized read/revise", async () => {
  const f = fixture()
  const source = "mindmap\n  root[Root]\n    First\n    second(Rounded)\n      leaf((Circle))"
  expect(mermaidRoute(source)).toEqual({ converter: "mindmap" })
  const inserted = await f.insert(source)
  expect(inserted).toMatchObject({ kept: "native", basedOnRevision: 7 })
  expect(f.patches).toHaveLength(1)
  expect(f.board().shapes.map(shape => shape.kind)).toEqual(["rect", "text", "rect", "ellipse", "line", "line", "line"])
  const read = await f.read()
  expect(read).toMatchObject({ type: "mindmap", source: "mindmap\n  root[Root]\n    First\n    second[Rounded]\n      leaf((Circle))" })
  const unchanged = await f.revise(read.source)
  expect(unchanged).toMatchObject({ type: "mindmap", unchanged: true })
  expect(f.patches).toHaveLength(1)
  const changed = await f.revise(read.source.replace("    First", "    First\n    Added"))
  expect(changed).toMatchObject({ type: "mindmap", summary: { added: 2 } })
  expect(f.patches).toHaveLength(2)
})

test("mindmap refusal and mixed diagram input stop before any board patch", async () => {
  const f = fixture()
  await expect(f.insert("mindmap\n Root\n  id{{hexagon}}" )).rejects.toThrow("hexagon")
  await expect(f.insert("mindmap\n Root\nflowchart TD\nA --> B")).rejects.toThrow("Mixed")
  expect(f.patches).toEqual([])
})
