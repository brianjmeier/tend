/** Regenerate BD-57's stored score and agent-image proof. */
import { readFile, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { applyBoardPatch } from "../../../../apps/daemon/src/sessions/session-boards"
import { boardToImage } from "../../../../apps/daemon/src/boards/board-image"
import { scoreDrawing } from "../../../../packages/boards/src/drawing-scorecard"
import { mermaidMindmap } from "../../../../packages/kit/src/board-authoring/mermaid-mindmap"

const here = import.meta.dir
const root = join(here, "../../../..")
const source = await readFile(join(here, "fixture.mmd"), "utf8")
const storedBd53 = JSON.parse(await readFile(join(root, "backlog/board/evidence/BD-53/agent-image-board.json"), "utf8")) as { revision: number; shapes: import("../../../../packages/boards/src/board-geometry").BoardShape[] }
const legacy = storedBd53.shapes.find(shape => shape.id === "patchflow" && shape.kind === "mermaid")
if (legacy === undefined) throw new Error("The stored BD-53 agent-image board has no patchflow Mermaid shape.")
const empty = { revision: 0, shapes: [] }
const plan = mermaidMindmap(source, { destination: { context: "design", board: "map" }, board: empty, namespace: "proof", origin: { x: 40, y: 40 } })
const native = applyBoardPatch({ map: empty }, "map", plan.patch.ops, () => false)!.map!
const score = scoreDrawing(native)
const nodes = native.shapes.filter(shape => shape.kind === "rect" || shape.kind === "ellipse" || shape.kind === "text").length
if (nodes !== 17 || score.edges !== 16 || score.through !== 0) throw new Error(`BD-57 score gate failed: ${JSON.stringify({ nodes, score })}`)
const comparisonPlan = mermaidMindmap(source, { destination: { context: "design", board: "map" }, board: empty, namespace: "proof", origin: { x: 700, y: 40 } })
const comparisonNative = applyBoardPatch({ map: empty }, "map", comparisonPlan.patch.ops, () => false)!.map!
for (const [name, board] of [
  ["agent-native.png", native],
  ["agent-comparison.png", { revision: storedBd53.revision, shapes: [...comparisonNative.shapes, legacy] }],
] as const) {
  const image = await boardToImage(board)
  await writeFile(join(here, name), Buffer.from(image.data, "base64"))
}
await writeFile(join(here, "score.json"), JSON.stringify(score, null, 2) + "\n")
