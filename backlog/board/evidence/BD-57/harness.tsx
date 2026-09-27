import "../../../../packages/kit/src/design-system.css"
import { createRoot } from "react-dom/client"
import type { BoardRecord, BoardShape } from "../../../../packages/boards/src/board-geometry"
import { mermaidMindmap } from "../../../../packages/kit/src/board-authoring/mermaid-mindmap"
import { installScreenMark } from "../../../../packages/kit/src/screen"
import { BoardCanvas } from "../../../../packages/renderer/src/boards/BoardCanvas"
import type { TendBoardSession } from "../../../../packages/protocol/src/client"
import storedBd53 from "../BD-53/agent-image-board.json"
import { createVisualTendClient } from "../../../../tooling/visual/src/visual-client"
import { getVisualState } from "../../../../tooling/visual/src/visual-fixtures"

installScreenMark()
const params = new URLSearchParams(location.search)
const source = params.get("source")
if (source === null) throw new Error("Fixture source is required")
const mode = params.get("mode") ?? "native"
const companion = params.get("companion")
const legacy = storedBd53.shapes.find(shape => shape.id === "patchflow" && shape.kind === "mermaid") as BoardShape | undefined
if (legacy === undefined) throw new Error("The stored BD-53 agent-image board has no patchflow Mermaid shape.")
const plan = mermaidMindmap(source, { destination: { context: "design", board: "plan" }, board: { revision: 0, shapes: [] }, namespace: "proof", origin: { x: mode === "compare" ? 700 : 40, y: 40 } })
const native = plan.patch.ops.flatMap(op => op.op === "add" ? [op.shape] : [])
const shapes: BoardShape[] = mode === "diagram" ? [legacy] : mode === "compare" ? [...native, legacy] : native
const board: BoardRecord = { name: "mindmap proof", revision: 1, shapes }
const session: TendBoardSession = {
  id: "sess-proof", displayName: "Mindmap proof", alive: true, machine: "local", terminal: "rpc",
  mail: { revision: 0, count: 0 }, card: { context: null, agent: null },
  conversation: { program: "pi", status: "idle", revision: 1, epoch: 1, pendingRequests: 0, boards: { plan: board } } as unknown as NonNullable<TendBoardSession["conversation"]>,
}
const root = document.querySelector("#root")
if (root === null) throw new Error("Harness root is missing")
root.setAttribute("style", "position:fixed;inset:0;display:flex")
createRoot(root).render(
  <BoardCanvas client={createVisualTendClient(getVisualState("whiteboard"))} session={session}
    initialCamera={{ x: 0, y: 0, scale: 1 }}
    {...(companion === "tablet" ? { companion, viewer: { kind: "tablet" as const, name: "tablet" } } : {})} />,
)
