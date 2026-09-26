/** Repeat the ER parser's stored-board score and agent-image proof. */
import { readFile, writeFile } from "node:fs/promises"
import { join } from "node:path"

import { applyBoardPatch } from "../../../../apps/daemon/src/sessions/session-boards"
import { boardToImage } from "../../../../apps/daemon/src/boards/board-image"
import { scoreDrawing } from "../../../../packages/boards/src/drawing-scorecard"
import { mermaidEr } from "../../../../packages/kit/src/board-authoring/mermaid-er"

const here = import.meta.dir
const source = await readFile(join(here, "fixture.mmd"), "utf8")
const empty = { revision: 0, shapes: [] }
const plan = mermaidEr(source, { destination: { context: "design", board: "schema" }, board: empty, namespace: "schema", origin: { x: 40, y: 40 } })
const native = applyBoardPatch({ schema: empty }, "schema", plan.patch.ops, () => false)!.schema!
const score = scoreDrawing(native)
if (score.nodes !== 5 || score.edges !== 6 || score.through !== 0 || score.strays !== 0 || score.labelOverlaps !== 0) {
  throw new Error(`BD-54 fixture missed its score gate: ${JSON.stringify(score)}`)
}
const opaque = {
  id: "prior-er-diagram", kind: "mermaid" as const,
  x: 560, y: 40, w: 640, h: 400, source,
}
for (const [name, board] of [
  ["agent-native.png", native],
  ["agent-comparison.png", { revision: 1, shapes: [...native.shapes, opaque] }],
] as const) {
  const image = await boardToImage(board)
  await writeFile(join(here, name), Buffer.from(image.data, "base64"))
}
await writeFile(join(here, "score.json"), JSON.stringify(score, null, 2) + "\n")
