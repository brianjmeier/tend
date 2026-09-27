/** Isolated real BoardCanvas viewport for the BD-56 evidence screenshots. */
import "../../../../packages/kit/src/design-system.css"
import { createRoot } from "react-dom/client"
import { decodeBoard, type BoardRecord } from "../../../../packages/boards/src/board-geometry"
import type { TendBoardSession } from "../../../../packages/protocol/src/client"
import { installScreenMark } from "../../../../packages/kit/src/screen"
import { BoardCanvas } from "../../../../packages/renderer/src/boards/BoardCanvas"
import { createVisualTendClient } from "../../../../tooling/visual/src/visual-client"
import { getVisualState } from "../../../../tooling/visual/src/visual-fixtures"
import native from "./board.json"
import restored from "./legacy-restored-board.json"

installScreenMark()
const params = new URLSearchParams(window.location.search)
const mode = params.get("mode") ?? "native"
const companion = params.get("companion")
document.documentElement.dataset.appearance = "light"
const refuse = (detail: string): never => { throw new Error(detail) }
const nativeBoard = decodeBoard(native, "native state fixture", refuse)
const legacyBoard = decodeBoard(restored, "static restored legacy fixture", refuse)
const session = (board: BoardRecord, id: string): TendBoardSession => ({
  id, displayName: "Planner", alive: true, machine: "local", terminal: "rpc",
  mail: { revision: 0, count: 0 }, card: { context: null, agent: null },
  conversation: { program: "pi", status: "idle", revision: 1, epoch: 1, pendingRequests: 0,
    boards: { plan: board } } as unknown as NonNullable<TendBoardSession["conversation"]>,
})
const root = document.querySelector("#root")
if (root === null) throw new Error("BD-56 harness root missing")
root.setAttribute("style", mode === "comparison" ? "position:fixed;inset:0;display:grid;grid-template-columns:1fr 1fr" : "position:fixed;inset:0;display:flex")
const client = createVisualTendClient(getVisualState("whiteboard"))
createRoot(root).render(<>
  <div style={{ position: "relative", minWidth: 0, height: "100%" }}>
    <BoardCanvas client={client} session={session(nativeBoard, "sess-native")} initialCamera={{ x: 0, y: 0, scale: 1 }}
      {...(companion === "tablet" ? { companion, viewer: { kind: companion, name: companion } } : {})} />
  </div>
  {mode === "comparison" && <div style={{ position: "relative", minWidth: 0, height: "100%", borderLeft: "1px solid #d0d0d0" }}>
    <BoardCanvas client={client} session={session(legacyBoard, "sess-legacy")} initialCamera={{ x: 0, y: 0, scale: 1 }}
      {...(companion === "tablet" ? { companion, viewer: { kind: companion, name: companion } } : {})} />
  </div>}
</>)
