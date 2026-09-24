/**
 * The Mermaid type harness (BD-53): one Board with one diagram, drawn by
 * the real renderer, for the gate and the evidence shots.
 *
 *   mermaid-types.html?fixture=04-sequence.mmd&appearance=dark
 *   mermaid-types.html?source=<encoded>&w=400&h=300&companion=phone
 *   mermaid-types.html?none=1            a board with no diagram at all
 *   mermaid-types.html?select=1          the diagram selected (its handles)
 *   mermaid-types.html?far=1             the diagram at 2000,40 — off screen
 *                                        at 1:1 until the camera pans to it
 *
 * A fixture is fetched from `./fixtures/<name>` — the gate serves the
 * type table's directory there. The renderer is on `window.tendDiagrams`
 * so the gate can ask it what Mermaid registered, and the secured
 * configuration as Mermaid holds it after a render is
 * `window.tendSecuredConfig()`, so the gate can prove a hostile source
 * changed none of it.
 */

import "../../../packages/kit/src/design-system.css"

import { createRoot } from "react-dom/client"

import type { BoardRecord, BoardShape } from "../../../packages/boards/src/board-geometry"
import { installScreenMark } from "../../../packages/kit/src/screen"
import { BoardCanvas } from "../../../packages/renderer/src/boards/BoardCanvas"
import { loadMermaid, mermaidRenderer, SECURED_KEYS } from "../../../packages/renderer/src/boards/mermaid-render"
import type { TendBoardSession } from "../../../packages/protocol/src/client"
import { createVisualTendClient } from "./visual-client"
import { getVisualState } from "./visual-fixtures"

installScreenMark()
;(window as unknown as { tendDiagrams: typeof mermaidRenderer }).tendDiagrams = mermaidRenderer
/* Lazily, like Mermaid itself: the probe names Mermaid's API, and the
   entry chunk must hold no word of it. */
;(window as unknown as { tendSecuredConfig: () => Promise<Record<string, unknown>> }).tendSecuredConfig = () =>
  import("./secured-config").then((probe) => probe.securedConfig(loadMermaid(), SECURED_KEYS))

const params = new URLSearchParams(window.location.search)
document.documentElement.dataset.appearance = params.get("appearance") === "dark" ? "dark" : "light"
const companion = params.get("companion")
const w = Number(params.get("w") ?? 640)
const h = Number(params.get("h") ?? 400)

const sourceOf = async (): Promise<string | undefined> => {
  const raw = params.get("source")
  if (raw !== null) return raw
  const fixture = params.get("fixture")
  if (fixture === null) return undefined
  const answer = await fetch(`./fixtures/${fixture}`)
  if (!answer.ok) throw new Error(`${fixture} answered ${answer.status}`)
  return answer.text()
}

const session = (board: BoardRecord): TendBoardSession => ({
  id: "sess-plan",
  displayName: "Planner",
  alive: true,
  machine: "local",
  terminal: "rpc",
  mail: { revision: 0, count: 0 },
  card: { context: null, agent: null },
  conversation: {
    program: "pi",
    status: "idle",
    revision: 1,
    epoch: 1,
    pendingRequests: 0,
    boards: { plan: board },
  } as unknown as NonNullable<TendBoardSession["conversation"]>,
})

const source = await sourceOf()
const shapes: BoardShape[] =
  source === undefined
    ? [{ id: "intake", kind: "rect", x: 40, y: 40, w: 160, h: 56, text: "no diagram here" }]
    : [{ id: "flow", kind: "mermaid", x: params.get("far") === "1" ? 2000 : 40, y: 40, w, h, source }]
const board: BoardRecord = { name: "types", revision: 2, shapes, ...(params.get("select") === "1" ? { selection: ["flow"] } : {}) }
/* Every patch is taken: the harness has no daemon to refuse one. */
const client = createVisualTendClient(getVisualState("whiteboard"), { patchBoard: () => Promise.resolve() })
const root = document.querySelector("#root")
if (root === null) throw new Error("Tend harness root is missing")
root.setAttribute("style", "position:fixed;inset:0;display:flex")
createRoot(root).render(
  <BoardCanvas
    client={client}
    session={session(board)}
    initialCamera={{ x: 0, y: 0, scale: Number(params.get("scale") ?? 1) }}
    {...(companion === "phone" || companion === "tablet" ? { companion, viewer: { kind: companion, name: companion } } : {})}
  />,
)
