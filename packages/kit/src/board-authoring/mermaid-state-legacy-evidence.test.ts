import { expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { decodeBoard } from "../../../boards/src/board-geometry"
import { applyBoardPatch } from "../../../../apps/daemon/src/sessions/session-boards"
import { mermaidState } from "./mermaid-state"
import restored from "../../../../backlog/board/evidence/BD-56/legacy-restored-board.json"

const source = readFileSync(new URL("../../../../backlog/board/evidence/BD-56/fixture.mmd", import.meta.url), "utf8")
const refuse = (message: string): never => { throw new Error(message) }

test("static restored legacy BoardRecord decodes and carries exactly the native fixture source", () => {
  const board = decodeBoard(restored, "legacy restored fixture", refuse)
  expect(board.shapes).toHaveLength(1)
  expect(board.shapes[0]).toMatchObject({ id: "legacy-restored-state", kind: "mermaid", source })
  const native = mermaidState(source, { destination: { station: "design", board: "machine" },
    board: { revision: 0, shapes: [] }, namespace: "stateproof", origin: { x: 40, y: 40 } })
  expect(native.patch.ops.every(op => op.op === "add" && op.shape.kind !== "mermaid")).toBe(true)
})

test("the current Board writer cannot create the static legacy Mermaid shape", () => {
  const board = decodeBoard(restored, "legacy restored fixture", refuse)
  expect(() => applyBoardPatch(undefined, "machine", [{ op: "add", shape: board.shapes[0]! }], () => false, { artifacts: "agent", create: true }))
    .toThrow("new Mermaid blocks are unavailable")
})
