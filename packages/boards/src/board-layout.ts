/** Collision-free placement of free text, shared by committed and optimistic
 * board patches. Widen an implicit wrap before moving the author's anchor. */
import { renderedArrowRoute, type BoardRecord, type BoardShape } from "./board-geometry"
import { BOARD_LABEL_CHAR_PX, BOARD_TEXT_LINE_OF, BOARD_TEXT_SIZE_PX, TEXT_SHAPE_MAX_WIDTH_PX, boardTextColumns, textShapeLines, wrapBoardText } from "./board-text"

export type BoardBounds = { x0: number; y0: number; x1: number; y1: number }
export const BOARD_TEXT_GAP = 6
const MAX_AUTO_TEXT_WIDTH = 1280

/** The actual wrapped text footprint, also used by routing. */
export const boardShapeBounds = (shape: BoardShape): BoardBounds | undefined => {
  /* Boxes and cards are their bounding box (WB-04-1a, DK-04). */
  if (shape.kind === "rect" || shape.kind === "ellipse" || shape.kind === "diamond" || shape.kind === "file" || shape.kind === "html") {
    return { x0: Math.min(shape.x, shape.x + shape.w), y0: Math.min(shape.y, shape.y + shape.h), x1: Math.max(shape.x, shape.x + shape.w), y1: Math.max(shape.y, shape.y + shape.h) }
  }
  if (shape.kind !== "text" || shape.text.trim() === "") return undefined
  const lines = textShapeLines(shape)
  const px = BOARD_TEXT_SIZE_PX[shape.size ?? "s"]
  const height = lines.length * BOARD_TEXT_LINE_OF(px)
  const width = Math.max(...lines.map((line) => boardTextColumns(line))) * BOARD_LABEL_CHAR_PX * px / BOARD_TEXT_SIZE_PX.s
  return { x0: shape.x, y0: shape.y - height / 2, x1: shape.x + width, y1: shape.y + height / 2 }
}

/** A shape's bounds as a box — its corner and its size — when it has any. */
export const boardShapeBox = (shape: BoardShape): { x: number; y: number; w: number; h: number } | undefined => {
  const bounds = boardShapeBounds(shape)
  return bounds === undefined ? undefined : { x: bounds.x0, y: bounds.y0, w: bounds.x1 - bounds.x0, h: bounds.y1 - bounds.y0 }
}

const overlaps = (a: BoardBounds, b: BoardBounds): boolean =>
  a.x0 < b.x1 + BOARD_TEXT_GAP && a.x1 > b.x0 - BOARD_TEXT_GAP &&
  a.y0 < b.y1 + BOARD_TEXT_GAP && a.y1 > b.y0 - BOARD_TEXT_GAP

/** The placed bounds, bucketed by a grid so asking whether a candidate is
 *  clear reads only the obstacles near it. It answers exactly as a scan of
 *  every obstacle would: an obstacle is filed under every cell its
 *  gap-widened bounds touch, and `overlaps` can only hold where the
 *  candidate shares one of those cells. Bounds too wide or too far out to
 *  file cheaply are kept in a list every query scans. */
export const createBoundsIndex = () => {
  const CELL = 64, MAX_SPAN = 64
  const columns = new Map<number, Map<number, BoardBounds[]>>(), unfiled: BoardBounds[] = [], all: BoardBounds[] = []
  const span = (from: number, to: number): readonly [number, number] | undefined => {
    const first = Math.floor(from / CELL), last = Math.floor(to / CELL)
    return Number.isSafeInteger(first) && Number.isSafeInteger(last) && last - first <= MAX_SPAN ? [first, last] : undefined
  }
  const blocks = (candidate: BoardBounds) => (other: BoardBounds) => overlaps(candidate, other)
  return {
    get all(): readonly BoardBounds[] { return all },
    add(bounds: BoardBounds): void {
      all.push(bounds)
      const xs = span(bounds.x0 - BOARD_TEXT_GAP, bounds.x1 + BOARD_TEXT_GAP), ys = span(bounds.y0 - BOARD_TEXT_GAP, bounds.y1 + BOARD_TEXT_GAP)
      if (xs === undefined || ys === undefined) { unfiled.push(bounds); return }
      for (let x = xs[0]; x <= xs[1]; x++) {
        let column = columns.get(x)
        if (column === undefined) columns.set(x, column = new Map())
        for (let y = ys[0]; y <= ys[1]; y++) {
          const bucket = column.get(y)
          if (bucket === undefined) column.set(y, [bounds]); else bucket.push(bounds)
        }
      }
    },
    clear(candidate: BoardBounds): boolean {
      const blocking = blocks(candidate)
      if (unfiled.some(blocking)) return false
      const xs = span(candidate.x0, candidate.x1), ys = span(candidate.y0, candidate.y1)
      if (xs === undefined || ys === undefined) return !all.some(blocking)
      for (let x = xs[0]; x <= xs[1]; x++) {
        const column = columns.get(x)
        if (column === undefined) continue
        for (let y = ys[0]; y <= ys[1]; y++) if (column.get(y)?.some(blocking)) return false
      }
      return true
    },
  }
}

export const layoutBoardText = (board: BoardRecord): BoardRecord => {
  // Boxes retain their authored places. Earlier free text takes precedence;
  // later notes find space around it. No wording or other shape is rewritten.
  const obstacles = createBoundsIndex()
  for (const shape of board.shapes) {
    if (shape.kind === "text") continue
    const bounds = boardShapeBounds(shape)
    if (bounds !== undefined) obstacles.add(bounds)
  }
  let changed = false
  const shapes = board.shapes.map((shape): BoardShape => {
    if (shape.kind !== "text") return shape
    const original = boardShapeBounds(shape)
    if (original === undefined) return shape
    const clear = (candidate: BoardBounds) => obstacles.clear(candidate)
    let next = shape
    if (!clear(original)) {
      // A hidden default wrap can turn a short note into a tall block. Use
      // available horizontal space first; explicit widths remain the author's.
      if (shape.wrapWidth === undefined) {
        for (let width = TEXT_SHAPE_MAX_WIDTH_PX * 2; width <= MAX_AUTO_TEXT_WIDTH; width *= 2) {
          const candidate = { ...shape, wrapWidth: width }
          if (clear(boardShapeBounds(candidate)!)) { next = candidate; break }
        }
      }
      if (next === shape) {
        const width = original.x1 - original.x0, halfHeight = (original.y1 - original.y0) / 2
        // Every obstacle contributes the nearest position on each side.
        // At least the outermost side is clear on a finite board.
        const candidates = obstacles.all.flatMap((other) => [
          { x: shape.x, y: other.y1 + BOARD_TEXT_GAP + halfHeight },
          { x: shape.x, y: other.y0 - BOARD_TEXT_GAP - halfHeight },
          { x: other.x1 + BOARD_TEXT_GAP, y: shape.y },
          { x: other.x0 - BOARD_TEXT_GAP - width, y: shape.y },
        ].map((at) => ({ ...at, distance: Math.hypot(at.x - shape.x, at.y - shape.y) })))
        candidates.sort((a, b) => a.distance - b.distance)
        // A text's footprint does not depend on where it stands: each
        // candidate is the original footprint, moved.
        const at = candidates.find((candidate) => {
          const dx = candidate.x - shape.x, dy = candidate.y - shape.y
          return clear({ x0: original.x0 + dx, y0: original.y0 + dy, x1: original.x1 + dx, y1: original.y1 + dy })
        })
        if (at !== undefined) next = { ...shape, x: at.x, y: at.y }
      }
    }
    obstacles.add(boardShapeBounds(next)!)
    changed ||= next !== shape
    return next
  })
  return changed ? { ...board, shapes } : board
}

/** A relation label stays near its shaft, but never over a node's text.
 * Both SVG and canvas use this placement and include it in their bounds. */
export const boardArrowLabel = (arrow: Extract<BoardShape, { kind: "arrow" | "line" }>, midpoint: { x: number; y: number }, shapes: readonly BoardShape[]): BoardArrowLabel => {
  /* Placed once per board revision (BD-05): the revision's shapes array
     and the arrow object stand for the revision, and the midpoint says
     the route did not move. Asked again for the same three, the canvas is
     handed the placement it already holds rather than a walk over every
     shape and every other arrow's route. */
  let placed = placedLabels.get(shapes)
  if (placed === undefined) placedLabels.set(shapes, (placed = new WeakMap()))
  const standing = placed.get(arrow)
  if (standing !== undefined && standing.midpoint.x === midpoint.x && standing.midpoint.y === midpoint.y) return standing.label
  const label = placeArrowLabel(arrow, midpoint, shapes)
  placed.set(arrow, { midpoint: { x: midpoint.x, y: midpoint.y }, label })
  return label
}

export type BoardArrowLabel = {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
  readonly lines: readonly string[]
  readonly leader: { readonly from: { x: number; y: number }; readonly to: { x: number; y: number } } | undefined
}

const placedLabels = new WeakMap<readonly BoardShape[], WeakMap<BoardShape, { readonly midpoint: { x: number; y: number }; readonly label: BoardArrowLabel }>>()

const placeArrowLabel = (arrow: Extract<BoardShape, { kind: "arrow" | "line" }>, midpoint: { x: number; y: number }, shapes: readonly BoardShape[]): BoardArrowLabel => {
  const lines = wrapBoardText(arrow.text ?? "", TEXT_SHAPE_MAX_WIDTH_PX)
  const width = Math.max(0, ...lines.map((line) => boardTextColumns(line))) * BOARD_LABEL_CHAR_PX
  const height = lines.length * BOARD_TEXT_LINE_OF(BOARD_TEXT_SIZE_PX.s)
  const x = midpoint.x, desiredY = midpoint.y - BOARD_TEXT_LINE_OF(BOARD_TEXT_SIZE_PX.s) / 2
  const boundsAt = (y: number): BoardBounds => ({ x0: x - width / 2, y0: y - height / 2, x1: x + width / 2, y1: y + height / 2 })
  const obstacles = shapes.flatMap((shape) => { const bounds = boardShapeBounds(shape); return bounds === undefined ? [] : [bounds] })
  const byId = new Map(shapes.map((shape) => [shape.id, shape]))
  const anchorPoint = (anchor: string | { x: number; y: number }) => {
    if (typeof anchor !== "string") return anchor
    const shape = byId.get(anchor)
    const bounds = shape === undefined ? undefined : boardShapeBounds(shape)
    return bounds === undefined ? undefined : { x: (bounds.x0 + bounds.x1) / 2, y: (bounds.y0 + bounds.y1) / 2 }
  }
  // A label displaced onto a different arrow tells the wrong story. Keep
  // its words clear of every other shaft as well as the nodes.
  for (const shape of shapes) {
    if (shape.id === arrow.id || (shape.kind !== "arrow" && shape.kind !== "line")) continue
    const from = anchorPoint(shape.from), to = anchorPoint(shape.to)
    if (from === undefined || to === undefined) continue
    const route = renderedArrowRoute(shape, from, to)
    for (let i = 1; i < route.length; i++) {
      const a = route[i - 1]!, b = route[i]!
      // Only segments near the label's horizontal span can affect its y.
      if (Math.max(a.x, b.x) < x - width / 2 - BOARD_TEXT_GAP || Math.min(a.x, b.x) > x + width / 2 + BOARD_TEXT_GAP) continue
      obstacles.push({ x0: Math.min(a.x, b.x) - 1, x1: Math.max(a.x, b.x) + 1, y0: Math.min(a.y, b.y) - 1, y1: Math.max(a.y, b.y) + 1 })
    }
  }
  const clear = (y: number) => !obstacles.some((other) => overlaps(boundsAt(y), other))
  const candidates = [desiredY, ...obstacles.flatMap((other) => [other.y0 - BOARD_TEXT_GAP - height / 2, other.y1 + BOARD_TEXT_GAP + height / 2])]
  candidates.sort((a, b) => Math.abs(a - desiredY) - Math.abs(b - desiredY))
  const y = candidates.find(clear) ?? desiredY
  return { x, y, width, height, lines,
    leader: Math.abs(y - desiredY) < 1 ? undefined : {
      from: midpoint, to: { x, y: y + (y < midpoint.y ? height / 2 : -height / 2) },
    },
  }
}
