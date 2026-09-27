/** Repeat the BD-55 class score and native/legacy agent-image proof. */
import { readFile, writeFile } from "node:fs/promises"
import { join } from "node:path"

import { applyBoardPatch } from "../../../../apps/daemon/src/sessions/session-boards"
import { boardToImage } from "../../../../apps/daemon/src/boards/board-image"
import { scoreDrawing } from "../../../../packages/boards/src/drawing-scorecard"
import { mermaidClass } from "../../../../packages/kit/src/board-authoring/mermaid-class"

const here = import.meta.dir
const source = await readFile(join(here, "fixture.mmd"), "utf8")
const empty = { revision: 0, shapes: [] }
const plan = mermaidClass(source, { destination: { context: "design", board: "classes" }, board: empty, namespace: "classproof", origin: { x: 40, y: 40 } })
const native = applyBoardPatch({ classes: empty }, "classes", plan.patch.ops, () => false)!.classes!
const score = scoreDrawing(native)
if (score.nodes !== 6 || score.edges !== 7 || score.through !== 0) {
  throw new Error(`BD-55 fixture missed its score gate: ${JSON.stringify(score)}`)
}
const opaque = {
  id: "prior-class-diagram", kind: "mermaid" as const,
  x: plan.extent.x + plan.extent.w + 100, y: 40, w: 640, h: 400, source,
}
for (const [name, board] of [
  ["agent-native.png", native],
  ["agent-comparison.png", { revision: 1, shapes: [...native.shapes, opaque] }],
] as const) {
  const image = await boardToImage(board)
  await writeFile(join(here, name), Buffer.from(image.data, "base64"))
}
await writeFile(join(here, "score.json"), JSON.stringify(score, null, 2) + "\n")
