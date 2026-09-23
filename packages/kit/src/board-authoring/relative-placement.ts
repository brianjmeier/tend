import type { BoardOp, BoardReadBoard } from "../../../tend/src/handle"
import { isBoxKind } from "../../../boards/src/board-geometry"
import { blocking, occupiedBy, type Obstacle, type Rect } from "./occupied-space"

type Shape = Extract<BoardOp, { op: "add" }>["shape"]
type Box = Extract<Shape, { kind: "rect" | "ellipse" | "diamond" | "mermaid" }>

export type RelativePlacementInput = {
  anchor: string
  relation: "below" | "rightOf"
  gap: number
  /** Start/end align the left/right edges below, or top/bottom edges rightOf. */
  alignment: "start" | "center" | "end"
  size: { w: number; h: number }
}

/** The side of the anchor a placement landed on: the one asked for, or,
 *  when something already drawn is in the way there, the nearest clear one. */
export type PlacementSide = "rightOf" | "below" | "leftOf" | "above"

/** The order sides are tried in after the one asked for; it breaks ties. */
const SIDES: readonly PlacementSide[] = ["rightOf", "below", "leftOf", "above"]
/** Two walks that end this close to the place asked for are equally near. */
const TIE_PX = 0.5

/** Resolve one placement from a full read. This does not patch or fence a revision.
 *
 *  The answer is the rectangle and the revision it was read at, nothing
 *  else, so `const { basedOnRevision, ...geometry } = relativePlacement(…)`
 *  spreads straight into an `add` shape. `placeBeside` is the same
 *  placement with the side it landed on. */
export function relativePlacement(board: BoardReadBoard, input: RelativePlacementInput): {
  x: number; y: number; w: number; h: number; basedOnRevision: number
} {
  const { side: _side, ...placed } = placeBeside(board, input)
  return placed
}

/** The placement `relativePlacement` answers, and the side it landed on.
 *
 *  The place is next to the anchor on the side asked for, `gap` from it and
 *  aligned as asked, when that keeps `gap` from every shape on the board —
 *  boxes, notes, file cards, ink and arrow routes alike (BD-31). When it does
 *  not, each side in turn (the one asked for, then right, below, left and
 *  above) walks past whatever is in its way — out from the anchor, or along
 *  the anchor's side either way, but never so far along that it no longer
 *  shares any of the anchor's span, since it would then read as beside
 *  something else — and the clear rectangle nearest the place asked for
 *  wins. On a tie the one that leaves the drawing's longer side shorter wins,
 *  since that is what a Fit shrinks the drawing to show; then the earlier
 *  walk. A walk stops on whole board units, so a half-stroke of ink does not
 *  leave fractions in everything placed after it. */
export function placeBeside(board: BoardReadBoard, input: RelativePlacementInput): {
  x: number; y: number; w: number; h: number; side: PlacementSide; basedOnRevision: number
} {
  if (!("shapes" in board)) throw new Error("Relative placement requires a full board read.")
  if (!Number.isSafeInteger(board.revision) || board.revision < 0) throw new Error("Invalid board revision.")
  const matches = board.shapes.filter(shape => shape.id === input.anchor)
  if (matches.length !== 1) throw new Error(`Relative placement requires exactly one anchor "${input.anchor}".`)
  const anchor = matches[0]!
  /* A Mermaid diagram is a box too (BD-53): a diagram goes beside a diagram. */
  if (!isBoxKind(anchor.kind) && anchor.kind !== "mermaid") {
    throw new Error("The anchor must be a rect, ellipse or diamond, or a Mermaid diagram, with explicit bounds.")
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
  const across = bounds.x + (bounds.w - w) * factor
  const down = bounds.y + (bounds.h - h) * factor
  const beside: Record<PlacementSide, Rect> = {
    rightOf: { x: bounds.x + bounds.w + input.gap, y: down, w, h },
    leftOf: { x: bounds.x - input.gap - w, y: down, w, h },
    below: { x: across, y: bounds.y + bounds.h + input.gap, w, h },
    above: { x: across, y: bounds.y - input.gap - h, w, h },
  }
  const asked = beside[input.relation]
  if (![asked.x, asked.y, asked.x + w, asked.y + h].every(Number.isFinite)) throw new Error("Resulting placement must be finite.")
  const occupied = occupiedBy(board.shapes)
  /* The drawing's extent before the new rectangle, taken once; each
     candidate only widens it. */
  const x0 = Math.min(...occupied.map(other => other.x)), x1 = Math.max(...occupied.map(other => other.x + other.w))
  const y0 = Math.min(...occupied.map(other => other.y)), y1 = Math.max(...occupied.map(other => other.y + other.h))
  const longerSide = (rect: Rect): number => Math.max(
    Math.max(x1, rect.x + rect.w) - Math.min(x0, rect.x),
    Math.max(y1, rect.y + rect.h) - Math.min(y0, rect.y))
  let best: { rect: Rect; side: PlacementSide; distance: number; longer: number } | undefined
  for (const side of [input.relation, ...SIDES.filter(other => other !== input.relation)]) {
    const [out, along] = side === "rightOf" || side === "leftOf" ? ["x", "y"] as const : ["y", "x"] as const
    const away = side === "rightOf" || side === "below" ? 1 : -1
    const consider = (rect: Rect | undefined) => {
      if (rect === undefined || !sharesSpan(rect, bounds, along)) return
      const distance = Math.hypot(rect.x - asked.x, rect.y - asked.y)
      const longer = longerSide(rect)
      const isNearer = best === undefined || distance < best.distance - TIE_PX ||
        (distance <= best.distance + TIE_PX && longer < best.longer)
      if (isNearer) best = { rect, side, distance, longer }
    }
    for (const [axis, sign] of [[out, away], [along, 1], [along, -1]] as const) {
      consider(walk(beside[side], axis, sign, occupied, input.gap))
      if (best?.distance === 0) break
    }
    /* The nearest clear rectangle may bend around two overlapping obstacles:
       pass one that blocks the asked place, then walk the other axis past
       anything still in the way. Each first move is to an obstacle edge,
       where a nearest clear placement can stand. */
    const tried = new Set<string>()
    if (best?.distance !== 0) for (const hit of blocking(beside[side], occupied, input.gap)) {
      for (const [first, sign] of [[out, away], [along, 1], [along, -1]] as const) {
        const start = { ...beside[side] }
        start[first] = past(hit, first, sign, start, input.gap)
        if (Math.abs(start[first] - asked[first]) > (best?.distance ?? Infinity) + TIE_PX) continue
        const key = `${first}:${sign}:${start[first]}`
        if (tried.has(key)) continue
        tried.add(key)
        const second = first === out ? along : out
        for (const nextSign of (second === out ? [away] : [1, -1]) as readonly (1 | -1)[]) {
          consider(walk(start, second, nextSign, occupied, input.gap))
        }
      }
    }
    if (best?.distance === 0) break
  }
  if (best === undefined) throw new Error("Resulting placement must be finite.")
  return { ...best.rect, side: best.side, basedOnRevision: board.revision }
}

/** Whether `rect` and the anchor overlap on `axis`: a placement right of
 *  the anchor still shares some of its height, one below some of its width. */
function sharesSpan(rect: Rect, anchor: Rect, axis: "x" | "y"): boolean {
  const size = axis === "x" ? "w" : "h"
  return rect[axis] < anchor[axis] + anchor[size] && anchor[axis] < rect[axis] + rect[size]
}

const past = (other: Rect, axis: "x" | "y", sign: 1 | -1, rect: Rect, gap: number): number =>
  sign > 0
    ? Math.ceil(other[axis] + (axis === "x" ? other.w : other.h) + gap)
    : Math.floor(other[axis] - gap - (axis === "x" ? rect.w : rect.h))

/** Move `start` along one axis, forward (`sign` 1) or back, past each
 *  obstacle it comes within `gap` of, until it keeps `gap` from all of them;
 *  each move rounds away from what it passes, onto a whole board unit.
 *  Each step passes at least one obstacle for good, so the walk ends; one
 *  that leaves finite coordinates finds nothing that way. */
function walk(start: Rect, axis: "x" | "y", sign: 1 | -1, occupied: readonly Obstacle[], gap: number): Rect | undefined {
  const rect = { ...start }
  for (let step = 0; step <= occupied.length; step++) {
    if (![rect.x, rect.y, rect.x + rect.w, rect.y + rect.h].every(Number.isFinite)) return undefined
    const hits = blocking(rect, occupied, gap)
    if (hits.length === 0) return rect
    rect[axis] = sign > 0
      ? Math.max(...hits.map(other => past(other, axis, sign, rect, gap)))
      : Math.min(...hits.map(other => past(other, axis, sign, rect, gap)))
  }
  return undefined
}
