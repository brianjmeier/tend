/** An existing opaque Mermaid block's deliberate, whole conversion plan.
 * It reads geometry only and returns one guarded `board.patch` for a future
 * authorized caller to commit. No conversion happens during a read. */
import type { BoardOp, BoardPatchInput, BoardReadBoard } from "../../../tend/src/handle"
import { BOARD_MAX_OPS_PER_PATCH } from "../../../boards/src/board-geometry"
import { mermaidHeader } from "../../../boards/src/board-mermaid"
import { mermaidFlowchart, type Destination, type FlowchartInput } from "./mermaid-flowchart"
import { mermaidEr } from "./mermaid-er"
import { mermaidClass } from "./mermaid-class"
import { mermaidMindmap } from "./mermaid-mindmap"
import { mermaidState } from "./mermaid-state"

type FullBoard = Extract<BoardReadBoard, { shapes: unknown }>
type Target = Destination

/** Add a converter here only when it can express the entire stored source as
 * native shapes. Unsupported syntax remains an untouched legacy block. */
const NATIVE_CONVERTERS = [
  { type: "flowchart", headers: ["flowchart", "graph"], convert: mermaidFlowchart },
  { type: "erDiagram", headers: ["erDiagram"], convert: mermaidEr },
  { type: "classDiagram", headers: ["classDiagram"], convert: mermaidClass },
  { type: "mindmap", headers: ["mindmap"], convert: mermaidMindmap },
  { type: "stateDiagram", headers: ["stateDiagram-v2", "stateDiagram"], convert: mermaidState },
] as const satisfies readonly {
  type: string
  headers: readonly string[]
  convert: (source: string, input: FlowchartInput) => {
    patch: BoardPatchInput; origin: { x: number; y: number }; unsaid: string[]
  }
}[]

export type LegacyConversionInput = {
  board: BoardReadBoard
  target: Target
  id: string
  expectedSource: string
  expectedRevision: number
  /** Set only after the person accepts every unsaid source comment or
   * whole-block link whose meaning has no native per-element target. */
  acceptUnsaid?: boolean
}

const namespaceOf = (board: FullBoard, oldId: string): string => {
  const ids = new Set(board.shapes.map((shape) => shape.id))
  for (let index = 0; index <= ids.size; index++) {
    const candidate = `legacy${index}`
    if (candidate === oldId || [...ids].some((id) => id === candidate || id.startsWith(`${candidate}:`))) continue
    return candidate
  }
  throw new Error("No collision-free native namespace is available on this board.")
}

export const planLegacyConversion = (input: LegacyConversionInput): {
  type: "flowchart" | "erDiagram" | "classDiagram" | "mindmap" | "stateDiagram"
  namespace: string
  patch: BoardPatchInput
  ids: string[]
  origin: { x: number; y: number }
  clearedSelection: string[]
  unsaid: string[]
} => {
  const { board, target, id, expectedRevision, expectedSource } = input
  if (!("shapes" in board)) throw new Error("Convert to elements needs a full board read.")
  if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 1 || board.revision !== expectedRevision) {
    throw new Error(`The board is at revision ${board.revision}, not the observed revision ${expectedRevision}; read it again before converting.`)
  }
  const index = board.shapes.findIndex((shape) => shape.id === id)
  const old = board.shapes[index]
  if (old === undefined || old.kind !== "mermaid") {
    throw new Error(`The legacy Mermaid block "${id}" no longer stands; read the current board before retrying.`)
  }
  if (old.source !== expectedSource) {
    throw new Error(`The legacy Mermaid block "${id}" source changed; read it again before converting.`)
  }
  if (board.shapes.some((shape) => (shape.kind === "arrow" || shape.kind === "line") && (shape.from === id || shape.to === id))) {
    throw new Error(`The legacy Mermaid block "${id}" is connected to another shape; reconnect that relation after conversion or remove it first.`)
  }

  const keyword = mermaidHeader(old.source).keyword
  const converter = NATIVE_CONVERTERS.find((entry) => entry.headers.some((header) => header === keyword))
  if (converter === undefined) {
    throw new Error(`No native ${keyword ?? "Mermaid"} converter yet. Supported today: flowchart, graph, erDiagram, classDiagram, stateDiagram-v2, stateDiagram and mindmap.`)
  }
  const namespace = namespaceOf(board, id)
  const remaining = board.shapes.filter((shape) => shape.id !== id)
  const converterInput = {
    destination: target,
    board: { ...board, shapes: remaining },
    namespace,
    origin: { x: old.x, y: old.y },
  }
  const converted = converter.convert(old.source, converterInput)
  const unsaid = [
    ...(old.link === undefined ? [] : [`the whole-block link to session "${old.link.session}" has no unambiguous native target`]),
    ...converted.unsaid,
  ]
  if (unsaid.length > 0 && !input.acceptUnsaid) {
    throw new Error(`Conversion would omit: ${unsaid.join("; ")}. Accept this loss explicitly before converting.`)
  }
  if (converted.patch.ops.some((op) => op.op !== "add")) {
    throw new Error("This native converter returned a non-add operation; the legacy block remains unchanged.")
  }
  const additions = converted.patch.ops.filter((op): op is Extract<BoardOp, { op: "add" }> => op.op === "add")
  if (additions.length + 1 > BOARD_MAX_OPS_PER_PATCH) {
    throw new Error(`Conversion needs ${additions.length + 1} operations; a patch holds at most ${BOARD_MAX_OPS_PER_PATCH}.`)
  }
  const patch: BoardPatchInput = {
    ...target,
    expectedRevision,
    ops: [
      { op: "remove", id },
      ...additions.map((op, offset) => ({ ...op, at: index + offset })),
    ],
  }
  return {
    type: converter.type,
    namespace,
    patch,
    ids: additions.map((op) => op.shape.id),
    origin: converted.origin,
    clearedSelection: board.selection?.includes(id) ? [id] : [],
    unsaid,
  }
}
