/** Repeat the BD-56 native score and agent-image proof from its source fixture. */
import { readFile, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { applyBoardPatch } from "../../../../apps/daemon/src/sessions/session-boards"
import { boardToImage } from "../../../../apps/daemon/src/boards/board-image"
import { scoreDrawing } from "../../../../packages/boards/src/drawing-scorecard"
import { mermaidState } from "../../../../packages/kit/src/board-authoring/mermaid-state"

const here = import.meta.dir
const source = await readFile(join(here, "fixture.mmd"), "utf8")
const empty = { revision: 0, shapes: [] }
const plan = mermaidState(source, { destination: { context: "design", board: "machine" }, board: empty,
  namespace: "stateproof", origin: { x: 40, y: 40 } })
const native = applyBoardPatch({ machine: empty }, "machine", plan.patch.ops, () => false)!.machine!
const score = scoreDrawing(native)
if (score.nodes !== 11 || score.through !== 0 || score.labelOverlaps !== 0) {
  throw new Error(`BD-56 fixture missed its score gate: ${JSON.stringify(score)}`)
}
const image = await boardToImage(native)
await writeFile(join(here, "agent-native.png"), Buffer.from(image.data, "base64"))
await writeFile(join(here, "score.json"), JSON.stringify(score, null, 2) + "\n")
await writeFile(join(here, "board.json"), JSON.stringify(native, null, 2) + "\n")
