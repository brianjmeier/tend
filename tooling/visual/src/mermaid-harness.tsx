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

import { browserRendererIO, createRendererRoot } from "../../../packages/renderer/src/platform/renderer-io"

import type { BoardRecord, BoardShape } from "../../../packages/boards/src/board-geometry"
import type { BoardOp } from "../../../packages/tend/src/handle"
import { mermaidEr } from "../../../packages/kit/src/board-authoring/mermaid-er"
import { mermaidClass } from "../../../packages/kit/src/board-authoring/mermaid-class"
import { installScreenMark, reducedMotionIsRequested } from "../../../packages/kit/src/screen"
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
  card: { station: null, agent: null },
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
const erMode = params.get("native-er")
const nativeEr = erMode === "1" || erMode === "compare"
const classMode = params.get("native-class")
const nativeClass = classMode === "1" || classMode === "compare"
const erPlan = nativeEr && source !== undefined
  ? mermaidEr(source, { destination: { station: "design", board: "types" }, board: { revision: 0, shapes: [] }, namespace: "erproof", origin: { x: 40, y: 40 } })
  : null
const classPlan = nativeClass && source !== undefined
  ? mermaidClass(source, { destination: { station: "design", board: "types" }, board: { revision: 0, shapes: [] }, namespace: "classproof", origin: { x: 40, y: 40 } })
  : null
const nativePlan = erPlan ?? classPlan
const compare = erMode === "compare" || classMode === "compare"
const shapes: BoardShape[] = nativePlan !== null
  ? [
    ...nativePlan.patch.ops.flatMap(op => op.op === "add" ? [op.shape] : []),
    ...(compare && source !== undefined ? [{
      id: nativeClass ? "prior-class-diagram" : "prior-er-diagram", kind: "mermaid" as const,
      x: nativePlan.extent.x + nativePlan.extent.w + 100, y: 40, w: 640, h: 400, source,
    }] : []),
  ]
  :
  source === undefined
    ? [{ id: "intake", kind: "rect", x: 40, y: 40, w: 160, h: 56, text: "no diagram here" }]
    : [{ id: "flow", kind: "mermaid", x: params.get("far") === "1" ? 2000 : 40, y: 40, w, h, source }]
let board: BoardRecord = { name: "types", revision: 2, shapes, ...(params.get("select") === "1" ? { selection: ["flow"] } : {}) }
const root = document.querySelector("#root")
if (root === null) throw new Error("Tend harness root is missing")
root.setAttribute("style", "position:fixed;inset:0;display:flex")
const mount = createRendererRoot(root, browserRendererIO())
const apply = (ops: readonly BoardOp[]) => {
  let next = [...board.shapes]
  let selection = board.selection
  for (const op of ops) {
    if (op.op === "set") next = next.map(shape => shape.id === op.id ? { ...shape, ...op.fields } as BoardShape : shape)
    else if (op.op === "replace") next = next.map(shape => shape.id === op.shape.id ? op.shape : shape)
    else if (op.op === "add") next.push(op.shape)
    else if (op.op === "remove") next = next.filter(shape => shape.id !== op.id)
    else if (op.op === "select") selection = op.ids
  }
  board = { ...board, revision: board.revision + 1, shapes: next, ...(selection === undefined ? {} : { selection }) }
  render()
}
/* A native comparison can accept a drag's ordinary board patch and
 * republish it without a daemon. The legacy diagram mode stays inert. */
const client = createVisualTendClient(getVisualState("whiteboard"), { patchBoard: async input => { if (nativeEr || nativeClass) apply(input.ops) } })
const render = () => mount.render(
  <BoardCanvas
    client={client}
    session={session(board)}
    fitting="whole"
    prefersReducedMotion={reducedMotionIsRequested}
    initialCamera={{ x: 0, y: 0, scale: Number(params.get("scale") ?? 1) }}
    {...(companion === "phone" || companion === "tablet" ? { companion, viewer: { kind: companion, name: companion } } : {})}
  />,
)
;(window as unknown as { tendErBoard: () => BoardRecord }).tendErBoard = () => board
;(window as unknown as { tendClassBoard: () => BoardRecord }).tendClassBoard = () => board
render()
