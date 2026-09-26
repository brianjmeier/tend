/** Collision-free placement of free text, shared by committed and optimistic
 * board patches. Widen an implicit wrap before moving the author's anchor. */
import { boardArrowEnds, boardArrowRoute, isBoundedShape, routeLength, segmentEntersRect, segmentsCross, type BoardLineShape, type BoardPoint, type BoardRecord, type BoardShape } from "./board-geometry"
import { boardLineDrawing } from "./board-line-ends"
import { BOARD_LABEL_CHAR_PX, BOARD_TEXT_LINE_OF, BOARD_TEXT_SIZE_PX, TEXT_SHAPE_MAX_WIDTH_PX, boardTextColumns, textShapeLines, wrapBoardText } from "./board-text"

export type BoardBounds = { x0: number; y0: number; x1: number; y1: number }
export const BOARD_TEXT_GAP = 6
const MAX_AUTO_TEXT_WIDTH = 1280

/** The actual wrapped text footprint, also used by routing. */
export const boardShapeBounds = (shape: BoardShape): BoardBounds | undefined => {
  /* Boxes, cards, pages and diagrams are their bounding box. */
  if (isBoundedShape(shape)) {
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

/* ————— edge labels (BD-27) ————— */

/** Where an arrow's label is printed: its centre and size, its wrapped
 *  lines, and a dotted leader back to the shaft when it had to step off it. */
export type BoardArrowLabel = {
  x: number
  y: number
  width: number
  height: number
  lines: string[]
  leader: { from: BoardPoint; to: BoardPoint } | undefined
}

/** How far a label keeps from another arrow's shaft. */
const LABEL_CLEAR_PX = 4
/** How far a label keeps from another label: an em of 12 px text, so two
 *  labels side by side never read as one phrase, nor one above the other
 *  as two lines of one label. */
const LABEL_APART_PX = 12
/** A label is plainly its own arrow's when every other arrow runs at least
 *  this much further from its centre than its own does (the scorecard's
 *  stray margin). */
export const BOARD_LABEL_OWN_MARGIN_PX = 20
/** The fractions along its own route a label tries first, in order. */
const LABEL_ALONG = [0.5, 0.35, 0.65] as const
/** Further places along the shaft are tried this far apart. */
const LABEL_STEP_PX = 6
/** How far a label may step off its shaft, at most. */
const LABEL_REACH_PX = 96
/** How far a label set beside its shaft, rather than on it, keeps its edge
 *  from the stroke: close enough to read as the shaft's, with no leader. */
const LABEL_BESIDE_PX = 3
/** How far from the diamond a branch's label looks for a place at the
 *  diamond, on its shaft or beside it, before it tries half-way. */
const LABEL_AT_SOURCE_PX = 48

const segmentDistance = (p: BoardPoint, a: BoardPoint, b: BoardPoint): number => {
  const dx = b.x - a.x, dy = b.y - a.y
  const length = dx * dx + dy * dy
  const t = length === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / length))
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy))
}

const pointsBounds = (points: readonly BoardPoint[]): BoardBounds => ({
  x0: Math.min(...points.map((p) => p.x)),
  y0: Math.min(...points.map((p) => p.y)),
  x1: Math.max(...points.map((p) => p.x)),
  y1: Math.max(...points.map((p) => p.y)),
})

const insideBounds = (p: BoardPoint, r: BoardBounds): boolean => p.x > r.x0 && p.x < r.x1 && p.y > r.y0 && p.y < r.y1

/** The distance from a segment to a rectangle: 0 when it touches or enters it. */
const segmentToBounds = (a: BoardPoint, b: BoardPoint, r: BoardBounds): number => {
  if (insideBounds(a, r) || insideBounds(b, r)) return 0
  const corners = [{ x: r.x0, y: r.y0 }, { x: r.x1, y: r.y0 }, { x: r.x1, y: r.y1 }, { x: r.x0, y: r.y1 }]
  for (let index = 0; index < 4; index += 1) {
    if (segmentsCross(a, b, corners[index]!, corners[(index + 1) % 4]!)) return 0
  }
  const clamp = (p: BoardPoint) => Math.hypot(p.x - Math.max(r.x0, Math.min(r.x1, p.x)), p.y - Math.max(r.y0, Math.min(r.y1, p.y)))
  return Math.min(clamp(a), clamp(b), ...corners.map((corner) => segmentDistance(corner, a, b)))
}

/** The point `distance` along a polyline, and the direction it runs there. */
const alongRoute = (route: readonly BoardPoint[], distance: number): { at: BoardPoint; direction: BoardPoint } => {
  let remaining = Math.max(0, distance)
  for (let index = 1; index < route.length; index += 1) {
    const a = route[index - 1]!, b = route[index]!
    const leg = Math.hypot(b.x - a.x, b.y - a.y)
    if (leg === 0) continue
    const direction = { x: (b.x - a.x) / leg, y: (b.y - a.y) / leg }
    if (remaining <= leg || index === route.length - 1) {
      const t = Math.min(1, remaining / leg)
      return { at: { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }, direction }
    }
    remaining -= leg
  }
  return { at: route[0] ?? { x: 0, y: 0 }, direction: { x: 1, y: 0 } }
}

const labelSize = (arrow: BoardLineShape) => {
  const lines = wrapBoardText(arrow.text ?? "", TEXT_SHAPE_MAX_WIDTH_PX)
  const width = Math.max(0, ...lines.map((line) => boardTextColumns(line))) * BOARD_LABEL_CHAR_PX
  const height = lines.length * BOARD_TEXT_LINE_OF(BOARD_TEXT_SIZE_PX.s)
  return { lines, width, height }
}

type Segment = readonly [BoardPoint, BoardPoint]
const segmentsOf = (route: readonly BoardPoint[]): Segment[] =>
  route.slice(1).map((to, index) => [route[index]!, to] as const)

/** A box a label keeps clear of, by its own outline: a diamond's corners
 *  and an ellipse's are open paper. */
type LabelObstacle = { bounds: BoardBounds; outline: "rect" | "ellipse" | "diamond" }

/** How far into an outline the nearest point of `rect` reaches: under 1
 *  inside it. Both measures are separable in x and y, so the nearest point
 *  is each axis clamped on its own. */
const reachInto = (rect: BoardBounds, obstacle: LabelObstacle): number => {
  const { bounds, outline } = obstacle
  const cx = (bounds.x0 + bounds.x1) / 2, cy = (bounds.y0 + bounds.y1) / 2
  const rx = (bounds.x1 - bounds.x0) / 2, ry = (bounds.y1 - bounds.y0) / 2
  if (rx <= 0 || ry <= 0) return Infinity
  const dx = Math.max(0, rect.x0 - cx, cx - rect.x1) / rx
  const dy = Math.max(0, rect.y0 - cy, cy - rect.y1) / ry
  return outline === "ellipse" ? Math.hypot(dx, dy) : dx + dy
}

const labelMeets = (label: BoardBounds, obstacle: LabelObstacle): boolean => {
  if (obstacle.outline === "rect") return overlaps(label, obstacle.bounds)
  const gap = BOARD_TEXT_GAP
  return reachInto({ x0: label.x0 - gap, y0: label.y0 - gap, x1: label.x1 + gap, y1: label.y1 + gap }, obstacle) < 1
}

/** Whether a leader passes through a box: the rectangle's interior, or a
 *  rounder outline's, sampled along the leader. */
const leaderEnters = (a: BoardPoint, b: BoardPoint, obstacle: LabelObstacle): boolean => {
  if (!segmentEntersRect(a, b, obstacle.bounds)) return false
  if (obstacle.outline === "rect") return true
  const steps = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 2))
  for (let step = 0; step <= steps; step += 1) {
    const p = { x: a.x + ((b.x - a.x) * step) / steps, y: a.y + ((b.y - a.y) * step) / steps }
    if (reachInto({ x0: p.x, y0: p.y, x1: p.x, y1: p.y }, obstacle) < 1) return true
  }
  return false
}

/** One segment of an arrow's painted route, with its bounding box. */
type Shaft = BoardBounds & { id: string; a: BoardPoint; b: BoardPoint }

/** What a label on the board must keep clear of. */
type LabelScene = {
  boxes: readonly LabelObstacle[]
  /** Every arrow's painted segments, each with its arrow's id and its
   *  bounding box, built once per board rather than once per candidate. */
  shafts: readonly Shaft[]
  /** Hand control legs as well as their smoothed paint: an opt-in label
   *  beside a stroke stays clearly owned in both the model's score and eye. */
  rawShafts: readonly Shaft[]
  /** The labels placed so far, by their arrow's id. */
  placed: Map<string, BoardBounds>
}

/** One arrow's label to place: its route, and whether it leaves a diamond. */
type Placing = { arrow: BoardLineShape; route: readonly BoardPoint[]; leavesDiamond: boolean }
type Placed = BoardArrowLabel & { onShaft: boolean }

const boundsOfLabel = (label: { x: number; y: number; width: number; height: number }): BoardBounds =>
  ({ x0: label.x - label.width / 2, y0: label.y - label.height / 2, x1: label.x + label.width / 2, y1: label.y + label.height / 2 })

const labelsMeet = (a: BoardBounds, b: BoardBounds): boolean =>
  a.x0 < b.x1 + LABEL_APART_PX && b.x0 < a.x1 + LABEL_APART_PX && a.y0 < b.y1 + LABEL_APART_PX && b.y0 < a.y1 + LABEL_APART_PX

/** One label's place: along its own shaft first (at the diamond, on the
 *  shaft or just beside it, when it leaves one; then half-way, a third
 *  either side, then anywhere along it), clear of every box, every other
 *  shaft and every label placed before it; only when none is clear does it
 *  step sideways, and then only where its leader crosses no box. When
 *  nothing is clear it stays on its shaft, half-way, where the knockout
 *  behind its words keeps them legible.
 *  `onShaftOnly` answers nothing rather than step off; `ignoring` names
 *  placed labels to see through. */
const placeLabel = ({ arrow, route, leavesDiamond }: Placing, scene: LabelScene, onShaftOnly = false, ignoring?: ReadonlySet<string>): Placed | undefined => {
  const { lines, width, height } = labelSize(arrow)
  const boundsAt = (c: BoardPoint): BoardBounds => boundsOfLabel({ x: c.x, y: c.y, width, height })
  const others = (arrow.labelBeside === true ? [...scene.shafts, ...scene.rawShafts] : scene.shafts)
    .filter((shaft) => shaft.id !== arrow.id)
  /** How far a segment's bounding box lies from a rect: a floor on how far
   *  the segment itself does, so a far segment is passed over unmeasured. */
  const boxGap = (s: BoardBounds, r: BoardBounds) => Math.hypot(Math.max(0, s.x0 - r.x1, r.x0 - s.x1), Math.max(0, s.y0 - r.y1, r.y0 - s.y1))
  const own = segmentsOf(route)
  const ownRaw = scene.rawShafts.filter((shaft) => shaft.id === arrow.id)
  const nearest = (p: BoardPoint, segments: readonly Segment[]) => Math.min(Infinity, ...segments.map(([a, b]) => segmentDistance(p, a, b)))
  const placed = [...scene.placed].flatMap(([id, bounds]) => (id === arrow.id || ignoring?.has(id) ? [] : [bounds]))

  // A label never covers its own arrow's tail or head — unless it is
  // longer than the arrow, when it sits over the whole of it.
  const length = routeLength(route)
  const ends = length > Math.max(width, height) ? [route[0], route.at(-1)].filter((end): end is BoardPoint => end !== undefined) : []
  // Nor the whole of a closed head (BD-58): a triangle or a diamond
  // reaches 12 or 16 px back from its tip, and the label leaves it be.
  const drawing = ends.length === 0 ? undefined : boardLineDrawing(arrow, route)
  const heads = [drawing?.from, drawing?.to].flatMap((head) => (head === undefined || !head.closed ? [] : [pointsBounds(head.points)]))
  const clear = (c: BoardPoint, strict: boolean): boolean => {
    const bounds = boundsAt(c)
    if (ends.some((end) => insideBounds(end, bounds))) return false
    if (heads.some((head) => head.x0 < bounds.x1 && bounds.x0 < head.x1 && head.y0 < bounds.y1 && bounds.y0 < head.y1)) return false
    if (scene.boxes.some((box) => labelMeets(bounds, box))) return false
    if (placed.some((other) => labelsMeet(bounds, other))) return false
    if (others.some((s) => boxGap(s, bounds) < LABEL_CLEAR_PX && segmentToBounds(s.a, s.b, bounds) < LABEL_CLEAR_PX)) return false
    if (!strict) return true
    const reach = nearest(c, own) + BOARD_LABEL_OWN_MARGIN_PX
    const at = { x0: c.x, y0: c.y, x1: c.x, y1: c.y }
    return !others.some((s) => boxGap(s, at) <= reach && segmentDistance(c, s.a, s.b) <= reach)
  }

  const distances: number[] = LABEL_ALONG.map((t) => t * length)
  const swept: number[] = []
  for (let d = 0; d <= length; d += LABEL_STEP_PX) swept.push(d)
  swept.sort((a, b) => Math.abs(a - length / 2) - Math.abs(b - length / 2))
  const along = [...distances, ...swept].map((d) => alongRoute(route, d))
  // A branch out of a diamond is read at the diamond: its label is tried
  // there first, so it is never taken for another decision's. Where the
  // diamond's branches crowd its shaft, it sits just beside the shaft
  // instead: after a place on the shaft that is plainly its own, but before
  // one that is not, anywhere else along it.
  const atSource: BoardPoint[] = []
  const besideSource: BoardPoint[] = []
  if (leavesDiamond) {
    const first = Math.min(length / 2, Math.max(width, height) / 2 + BOARD_TEXT_GAP * 2)
    for (let d = first; d <= Math.min(length / 2, first + LABEL_AT_SOURCE_PX); d += LABEL_STEP_PX) {
      const { at: point, direction } = alongRoute(route, d)
      const normal = { x: -direction.y, y: direction.x }
      const off = (Math.abs(normal.x) * width + Math.abs(normal.y) * height) / 2 + LABEL_BESIDE_PX
      atSource.push(point)
      for (const sign of [1, -1]) besideSource.push({ x: point.x + normal.x * off * sign, y: point.y + normal.y * off * sign })
    }
  }
  const onShaft = along.map(({ at: point }) => point)
  const besideShaft = along.flatMap(({ at: point, direction }) => {
    const normal = { x: -direction.y, y: direction.x }
    const off = (Math.abs(normal.x) * width + Math.abs(normal.y) * height) / 2 + LABEL_BESIDE_PX
    return [1, -1].map(sign => ({ x: point.x + normal.x * off * sign, y: point.y + normal.y * off * sign }))
  })
  const clearsOwnStroke = (c: BoardPoint): boolean => {
    const bounds = boundsAt(c)
    return own.every(([a, b]) => segmentToBounds(a, b, bounds) >= 1) &&
      ownRaw.every(({ a, b }) => segmentToBounds(a, b, bounds) >= 1)
  }

  const at = (c: BoardPoint, leader: BoardArrowLabel["leader"], onShaft = leader === undefined): Placed =>
    ({ x: c.x, y: c.y, width, height, lines, leader, onShaft })
  const orders = arrow.labelBeside === true
    ? [[true, [besideShaft]]] as const
    : [[true, [atSource, onShaft, besideSource]], [false, [atSource, besideSource, onShaft]]] as const
  for (const [strict, order] of orders) {
    for (const points of order) {
      const point = points.find((candidate) => clear(candidate, strict) && (arrow.labelBeside !== true || clearsOwnStroke(candidate)))
      if (point !== undefined) return at(point, undefined, arrow.labelBeside !== true)
    }
  }
  if (onShaftOnly) return undefined
  // Sideways, square to the shaft, nearest first (from the preferred places
  // along it before the rest); the leader must cross no box.
  const sideways = along.flatMap(({ at: from, direction }) => {
    const normal = { x: -direction.y, y: direction.x }
    const base = (Math.abs(normal.x) * width + Math.abs(normal.y) * height) / 2 + LABEL_CLEAR_PX
    const out: { from: BoardPoint; c: BoardPoint; step: number }[] = []
    for (let step = base; step <= base + LABEL_REACH_PX; step += LABEL_STEP_PX) {
      for (const sign of [-1, 1]) out.push({ from, c: { x: from.x + normal.x * step * sign, y: from.y + normal.y * step * sign }, step })
    }
    return out
  }).sort((a, b) => a.step - b.step)
  const leaderTo = (from: BoardPoint, c: BoardPoint): BoardPoint => {
    const bounds = boundsAt(c)
    return { x: Math.max(bounds.x0, Math.min(bounds.x1, from.x)), y: Math.max(bounds.y0, Math.min(bounds.y1, from.y)) }
  }
  for (const strict of arrow.labelBeside === true ? [true] : [true, false]) {
    const off = sideways.find(({ from, c }) => clear(c, strict) && (arrow.labelBeside !== true || clearsOwnStroke(c)) && !scene.boxes.some((box) => leaderEnters(from, leaderTo(from, c), box)))
    if (off !== undefined) return { ...at(off.c, { from: off.from, to: leaderTo(off.from, off.c) }), onShaft: false }
  }
  if (arrow.labelBeside === true) {
    // An opt-in label must never fall back onto its own stroke. In a board
    // crowded on every side, put it just outside the finite drawing extent.
    // This is a bounded, deterministic last resort with a visible leader.
    const extents = [...scene.boxes.map(box => box.bounds), ...scene.shafts, ...scene.rawShafts, ...scene.placed.values()]
    const x = Math.max(route[0]?.x ?? 0, ...extents.map(bounds => bounds.x1)) + width / 2 + LABEL_CLEAR_PX + 1
    const y = Math.max(route[0]?.y ?? 0, ...extents.map(bounds => bounds.y1)) + height / 2 + LABEL_CLEAR_PX + 1
    const c = { x, y }
    const from = alongRoute(route, length / 2).at
    return { ...at(c, { from, to: leaderTo(from, c) }), onShaft: false }
  }
  return { ...at(alongRoute(route, length / 2).at, undefined), onShaft: false }
}

/** Every labelled arrow's label on a board, placed in stack order, each
 *  one an obstacle for the next. A label that could not stay on its shaft
 *  then asks the labels in its way to move along theirs: when every one of
 *  them can, it takes its shaft and they take their new places. */
const placeLabels = (shapes: readonly BoardShape[]): { labels: Map<string, Placed>; scene: LabelScene } => {
  const byId = new Map(shapes.map((shape) => [shape.id, shape]))
  const boxes = shapes.flatMap((shape): LabelObstacle[] => {
    if (shape.kind === "arrow" || shape.kind === "line") return []
    const bounds = boardShapeBounds(shape)
    const outline = shape.kind === "ellipse" || shape.kind === "diamond" ? shape.kind : "rect"
    return bounds === undefined ? [] : [{ bounds, outline }]
  })
  const routes = new Map<string, BoardPoint[]>()
  for (const shape of shapes) {
    if (shape.kind !== "arrow" && shape.kind !== "line") continue
    const route = boardArrowRoute(shape, byId)
    if (route !== undefined) routes.set(shape.id, route)
  }
  const shafts = [...routes].flatMap(([id, route]) => segmentsOf(route).map(([a, b]): Shaft =>
    ({ id, a, b, x0: Math.min(a.x, b.x), y0: Math.min(a.y, b.y), x1: Math.max(a.x, b.x), y1: Math.max(a.y, b.y) })))
  const rawShafts = shapes.flatMap((shape): Shaft[] => {
    if (shape.kind !== "arrow" || shape.points === undefined || shape.points.length === 0) return []
    const ends = boardArrowEnds(shape, byId)
    if (ends === undefined) return []
    return segmentsOf([ends.from, ...shape.points, ends.to]).map(([a, b]) =>
      ({ id: shape.id, a, b, x0: Math.min(a.x, b.x), y0: Math.min(a.y, b.y), x1: Math.max(a.x, b.x), y1: Math.max(a.y, b.y) }))
  })
  const scene: LabelScene = { boxes, shafts, rawShafts, placed: new Map() }
  const labels = new Map<string, Placed>()
  const placing = new Map<string, Placing>()
  const waiting: string[] = []
  const place = (id: string, label: Placed) => { labels.set(id, label); scene.placed.set(id, boundsOfLabel(label)) }
  // First every label that fits on its own shaft, in stack order.
  for (const shape of shapes) {
    if ((shape.kind !== "arrow" && shape.kind !== "line") || !shape.text) continue
    const route = routes.get(shape.id)
    if (route === undefined) continue
    const source = typeof shape.from === "string" ? byId.get(shape.from) : undefined
    const item = { arrow: shape, route, leavesDiamond: source?.kind === "diamond" }
    placing.set(shape.id, item)
    const label = placeLabel(item, scene, true)
    if (label === undefined) waiting.push(shape.id)
    else place(shape.id, label)
  }
  // Then each that did not: it asks the labels in its way to move along
  // their own shafts, and only when they cannot does it step off its own.
  for (const id of waiting) {
    const item = placing.get(id)!
    const blockers = new Set([...labels].flatMap(([other, placed]) => (placed.onShaft ? [other] : [])))
    const onShaft = placeLabel(item, scene, true, blockers)
    if (onShaft !== undefined) {
      const mine = boundsOfLabel(onShaft)
      const inWay = [...blockers].filter((other) => labelsMeet(mine, scene.placed.get(other)!))
      const trial: LabelScene = { ...scene, placed: new Map([...scene.placed].filter(([other]) => !inWay.includes(other))) }
      trial.placed.set(id, mine)
      const moved = new Map<string, Placed>()
      for (const other of inWay) {
        const again = placeLabel(placing.get(other)!, trial, true)
        if (again === undefined) break
        moved.set(other, again)
        trial.placed.set(other, boundsOfLabel(again))
      }
      if (moved.size === inWay.length) {
        labels.set(id, onShaft)
        for (const [other, again] of moved) labels.set(other, again)
        scene.placed = trial.placed
        continue
      }
    }
    place(id, placeLabel(item, scene)!)
  }
  return { labels, scene }
}

/** The last board placed, by its shapes: the canvas asks once per label per
 *  frame, with a fresh array of the same shapes, so it is matched element by
 *  element. */
let lastPlaced: { shapes: readonly BoardShape[]; labels: Map<string, Placed>; scene: LabelScene } | undefined

const sameShapes = (a: readonly BoardShape[], b: readonly BoardShape[]) =>
  a === b || (a.length === b.length && a.every((shape, index) => shape === b[index]))

const placedOn = (shapes: readonly BoardShape[]) => {
  if (lastPlaced === undefined || !sameShapes(lastPlaced.shapes, shapes)) lastPlaced = { shapes: [...shapes], ...placeLabels(shapes) }
  return lastPlaced
}

/* The renderer asks for the same label more than once per board revision.
 * Keep its public projection by identity as well as its placement. */
const publicLabels = new WeakMap<Placed, BoardArrowLabel>()
const publicLabel = (placed: Placed): BoardArrowLabel => {
  let label = publicLabels.get(placed)
  if (label === undefined) {
    const { onShaft: _onShaft, ...shown } = placed
    publicLabels.set(placed, (label = shown))
  }
  return label
}

/** An arrow's label, as the canvas, the SVG image, Fit and the pen all place
 *  it: the whole board's labels are placed together, in stack order, so each
 *  is clear of the ones before it. An arrow not on `shapes` (one being
 *  drawn) is placed after all of them; `midpoint` stands for its route when
 *  its ends do not resolve on the board. */
export const boardArrowLabel = (arrow: BoardLineShape, midpoint: BoardPoint, shapes: readonly BoardShape[]): BoardArrowLabel => {
  const { labels, scene } = placedOn(shapes)
  if (shapes.includes(arrow)) {
    const placed = labels.get(arrow.id)
    if (placed !== undefined) return publicLabel(placed)
  }
  const byId = new Map(shapes.map((shape) => [shape.id, shape]))
  const route = boardArrowRoute(arrow, byId) ?? [midpoint, midpoint]
  const source = typeof arrow.from === "string" ? byId.get(arrow.from) : undefined
  return publicLabel(placeLabel({ arrow, route, leavesDiamond: source?.kind === "diamond" }, scene)!)
}
