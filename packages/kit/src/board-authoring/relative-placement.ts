import type { BoardOp, BoardReadBoard } from "../../../tend/src/handle"
import { isBoxKind } from "../../../boards/src/board-geometry"

type Shape = Extract<BoardOp, { op: "add" }>["shape"]
type Box = Extract<Shape, { kind: "rect" | "ellipse" | "diamond" }>

export type RelativePlacementInput = {
  anchor: string
  relation: "below" | "rightOf"
  gap: number
  /** Start/end align the left/right edges below, or top/bottom edges rightOf. */
  alignment: "start" | "center" | "end"
  size: { w: number; h: number }
}

/** Resolve one placement from a full read. This does not patch or fence a revision. */
export function relativePlacement(board: BoardReadBoard, input: RelativePlacementInput): {
  x: number; y: number; w: number; h: number; basedOnRevision: number
} {
  if (!("shapes" in board)) throw new Error("Relative placement requires a full board read.")
  if (!Number.isSafeInteger(board.revision) || board.revision < 0) throw new Error("Invalid board revision.")
  const matches = board.shapes.filter(shape => shape.id === input.anchor)
  if (matches.length !== 1) throw new Error(`Relative placement requires exactly one anchor "${input.anchor}".`)
  const anchor = matches[0]!
  if (!isBoxKind(anchor.kind)) {
    throw new Error("The anchor must be a rect, ellipse or diamond with explicit bounds.")
  }
  const bounds = anchor as Box
  const { w, h } = input.size
  if (![bounds.x, bounds.y, bounds.w, bounds.h, bounds.x + bounds.w, bounds.y + bounds.h, w, h, input.gap].every(Number.isFinite)) {
    throw new Error("Placement bounds and gap must be finite.")
  }
  if (bounds.w <= 0 || bounds.h <= 0 || w <= 0 || h <= 0 || input.gap < 0) {
    throw new Error("Placement sizes must be positive and gap must be nonnegative.")
  }
  if (!["start", "center", "end"].includes(input.alignment)) throw new Error("Invalid alignment.")
  if (input.relation !== "below" && input.relation !== "rightOf") throw new Error("Invalid placement relation.")
  const factor = input.alignment === "start" ? 0 : input.alignment === "center" ? 0.5 : 1
  const x = input.relation === "below" ? bounds.x + (bounds.w - w) * factor : bounds.x + bounds.w + input.gap
  const y = input.relation === "below" ? bounds.y + bounds.h + input.gap : bounds.y + (bounds.h - h) * factor
  if (![x, y, x + w, y + h].every(Number.isFinite)) throw new Error("Resulting placement must be finite.")
  return { x, y, w, h, basedOnRevision: board.revision }
}
