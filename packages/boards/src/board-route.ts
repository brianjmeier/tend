/**
 * Routing: where an arrow between two shapes actually runs.
 *
 * A board stays semantically free — a rectangle is a rectangle — but an
 * arrow whose ends are two shapes has one obvious job, and drawing it
 * through whatever happens to sit between them is never what the author
 * meant. So the daemon finds the route: an orthogonal path from a port on
 * one shape to a port on the other, around everything else on the board,
 * preferring few bends and few crossings. The renderer rounds the corners.
 *
 * Pure and node-free: the daemon routes at patch time (one truth for the
 * canvas, the image and the agent's read-back) and the canvas routes the
 * same way optimistically, so a shape the hand just drew does not jump when
 * the snapshot returns.
 *
 * Only arrows carrying `route: "auto"` are routed. Points an author gave are
 * the author's, forever, until they hand them back.
 */

import {
  BOARD_MAX_PATH_POINTS,
  isLineKind,
  renderedArrowRoute,
  type BoardAnchor,
  type BoardPoint,
  type BoardRecord,
  type BoardShape,
} from "./board-geometry"
import {
  BOARD_LABEL_CHAR_PX,
  BOARD_TEXT_LINE_OF,
  BOARD_TEXT_SIZE_PX,
  textShapeLines,
} from "./board-text"

/** How far a route stands off the shapes it passes — and how far a port sits
 *  outside the side it leaves, so the shaft meets the stroke square on. */
export const BOARD_ROUTE_MARGIN_PX = 16
/** What a corner costs, in pixels of detour. High enough that a route
 *  prefers a longer straight run to an extra pair of bends. */
export const BOARD_ROUTE_BEND_COST = 30
/** What crossing another arrow costs. Dearer than a bend: a route goes
 *  round when it can, and over only when going round is dearer still. */
export const BOARD_ROUTE_CROSSING_COST = 40
/** The grid bound. Boards are unbounded, so the search runs on the sparse
 *  grid of the obstacles' own edges; past this many coordinates on a side
 *  the arrow stays straight rather than stalling a patch. */
export const BOARD_ROUTE_MAX_COORDS = 160

type Rect = { x0: number; y0: number; x1: number; y1: number }

const EPS = 1e-6

/** What a shape occupies, for the purpose of being routed around. Boxes are
 *  their bounding box; a free text is the block of words it paints. Arrows,
 *  lines and freehand paths are not obstacles — a route crosses them, at a
 *  price. */
const obstacleRect = (shape: BoardShape): Rect | undefined => {
  if (shape.kind === "rect" || shape.kind === "ellipse" || shape.kind === "diamond") {
    return {
      x0: Math.min(shape.x, shape.x + shape.w),
      y0: Math.min(shape.y, shape.y + shape.h),
      x1: Math.max(shape.x, shape.x + shape.w),
      y1: Math.max(shape.y, shape.y + shape.h),
    }
  }
  if (shape.kind !== "text") return undefined
  const lines = textShapeLines(shape)
  if (lines.length === 0) return undefined
  const px = BOARD_TEXT_SIZE_PX[shape.size ?? "s"]
  const height = lines.length * BOARD_TEXT_LINE_OF(px)
  const widest = lines.reduce((wide, line) => Math.max(wide, Array.from(line).length), 0)
  const width = (widest * BOARD_LABEL_CHAR_PX * px) / BOARD_TEXT_SIZE_PX.s
  return { x0: shape.x, y0: shape.y - height / 2, x1: shape.x + width, y1: shape.y + height / 2 }
}

const inflate = (rect: Rect, by: number): Rect => ({
  x0: rect.x0 - by,
  y0: rect.y0 - by,
  x1: rect.x1 + by,
  y1: rect.y1 + by,
})

const centerOf = (shape: BoardShape): BoardPoint | undefined => {
  const rect = obstacleRect(shape)
  if (rect !== undefined) return { x: (rect.x0 + rect.x1) / 2, y: (rect.y0 + rect.y1) / 2 }
  if (shape.kind === "path") {
    if (shape.points.length === 0) return undefined
    const sum = shape.points.reduce((acc, p) => ({ x: acc.x + p.x, y: acc.y + p.y }), { x: 0, y: 0 })
    return { x: sum.x / shape.points.length, y: sum.y / shape.points.length }
  }
  return undefined
}

const inside = (point: BoardPoint, rect: Rect): boolean =>
  point.x > rect.x0 + EPS &&
  point.x < rect.x1 - EPS &&
  point.y > rect.y0 + EPS &&
  point.y < rect.y1 - EPS

/** Does the open segment pass through the rect's interior? Liang–Barsky, so
 *  a segment that merely grazes an edge is not a crossing. */
const segmentEntersRect = (a: BoardPoint, b: BoardPoint, rect: Rect): boolean => {
  const dx = b.x - a.x
  const dy = b.y - a.y
  let near = 0
  let far = 1
  const slab = (delta: number, from: number, low: number, high: number): boolean => {
    if (Math.abs(delta) < EPS) return from > low + EPS && from < high - EPS
    const t0 = (low - from) / delta
    const t1 = (high - from) / delta
    near = Math.max(near, Math.min(t0, t1))
    far = Math.min(far, Math.max(t0, t1))
    return true
  }
  if (!slab(dx, a.x, rect.x0, rect.x1)) return false
  if (!slab(dy, a.y, rect.y0, rect.y1)) return false
  return far - near > EPS
}

const segmentsCross = (a: BoardPoint, b: BoardPoint, c: BoardPoint, d: BoardPoint): boolean => {
  const side = (p: BoardPoint, q: BoardPoint, r: BoardPoint): number =>
    (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x)
  const d1 = side(a, b, c)
  const d2 = side(a, b, d)
  const d3 = side(c, d, a)
  const d4 = side(c, d, b)
  return (
    ((d1 > EPS && d2 < -EPS) || (d1 < -EPS && d2 > EPS)) &&
    ((d3 > EPS && d4 < -EPS) || (d3 < -EPS && d4 > EPS))
  )
}

/** The four ways out of a shape: each side's midpoint, pushed clear by the
 *  margin so the renderer's clip meets that side square on. */
const portsOf = (rect: Rect, margin: number): BoardPoint[] => [
  { x: (rect.x0 + rect.x1) / 2, y: rect.y0 - margin },
  { x: rect.x1 + margin, y: (rect.y0 + rect.y1) / 2 },
  { x: (rect.x0 + rect.x1) / 2, y: rect.y1 + margin },
  { x: rect.x0 - margin, y: (rect.y0 + rect.y1) / 2 },
]

const uniqueSorted = (values: readonly number[]): number[] => {
  const sorted = [...values].sort((a, b) => a - b)
  const out: number[] = []
  for (const value of sorted) {
    const last = out.at(-1)
    if (last === undefined || Math.abs(value - last) > EPS) out.push(value)
  }
  return out
}

const indexOfCoord = (coords: readonly number[], value: number): number => {
  for (let index = 0; index < coords.length; index += 1) {
    if (Math.abs(coords[index]! - value) <= EPS) return index
  }
  return -1
}

/** A tiny binary heap; ties break on insertion order so a board routes the
 *  same way twice. */
class Queue {
  private readonly heap: { priority: number; seq: number; state: number }[] = []
  private seq = 0

  push(priority: number, state: number): void {
    const item = { priority, seq: this.seq++, state }
    this.heap.push(item)
    let index = this.heap.length - 1
    while (index > 0) {
      const parent = (index - 1) >> 1
      if (this.less(index, parent)) {
        ;[this.heap[index], this.heap[parent]] = [this.heap[parent]!, this.heap[index]!]
        index = parent
      } else break
    }
  }

  pop(): { priority: number; state: number } | undefined {
    const top = this.heap[0]
    if (top === undefined) return undefined
    const last = this.heap.pop()!
    if (this.heap.length > 0) {
      this.heap[0] = last
      let index = 0
      for (;;) {
        const left = index * 2 + 1
        const right = left + 1
        let best = index
        if (left < this.heap.length && this.less(left, best)) best = left
        if (right < this.heap.length && this.less(right, best)) best = right
        if (best === index) break
        ;[this.heap[index], this.heap[best]] = [this.heap[best]!, this.heap[index]!]
        index = best
      }
    }
    return top
  }

  private less(a: number, b: number): boolean {
    const left = this.heap[a]!
    const right = this.heap[b]!
    return left.priority < right.priority || (left.priority === right.priority && left.seq < right.seq)
  }
}

const HORIZONTAL = 0
const VERTICAL = 1
const UNTURNED = 2

const dropCollinear = (points: readonly BoardPoint[]): BoardPoint[] => {
  const kept: BoardPoint[] = []
  for (let index = 0; index < points.length; index += 1) {
    const point = points[index]!
    const before = kept.at(-1)
    const after = points[index + 1]
    if (before !== undefined && after !== undefined) {
      const cross = (point.x - before.x) * (after.y - before.y) - (point.y - before.y) * (after.x - before.x)
      if (Math.abs(cross) <= EPS) continue
    }
    if (before !== undefined && Math.abs(before.x - point.x) <= EPS && Math.abs(before.y - point.y) <= EPS) {
      continue
    }
    kept.push(point)
  }
  return kept
}

/** Past the path bound the route keeps its two ends — the bends that meet
 *  the shapes are the ones that carry the meaning. */
const withinBound = (points: BoardPoint[]): BoardPoint[] => {
  if (points.length <= BOARD_MAX_PATH_POINTS) return points
  const head = Math.ceil(BOARD_MAX_PATH_POINTS / 2)
  return [...points.slice(0, head), ...points.slice(points.length - (BOARD_MAX_PATH_POINTS - head))]
}

/**
 * The interior waypoints of an arrow's route.
 *
 * `[]` when the straight run between its anchors clears everything worth
 * avoiding; `undefined` when there is no route at all (an enclosed shape, a
 * dangling anchor, a board too large to search) — the arrow then stays
 * straight, which is the honest drawing of "nowhere to go".
 */
export const routeArrow = (
  arrow: Extract<BoardShape, { kind: "arrow" | "line" }>,
  shapes: readonly BoardShape[],
): BoardPoint[] | undefined => {
  const byId = new Map(shapes.map((shape) => [shape.id, shape]))
  const anchorIds = new Set(
    [arrow.from, arrow.to].filter((anchor): anchor is string => typeof anchor === "string"),
  )

  const terminalOf = (
    anchor: BoardAnchor,
  ): { center: BoardPoint; ports: BoardPoint[] } | undefined => {
    if (typeof anchor !== "string") return { center: anchor, ports: [anchor] }
    if (anchor === arrow.id) return undefined
    const shape = byId.get(anchor)
    if (shape === undefined) return undefined
    const rect = obstacleRect(shape)
    const center = centerOf(shape)
    if (rect === undefined || center === undefined) return undefined
    return { center, ports: portsOf(rect, BOARD_ROUTE_MARGIN_PX) }
  }

  const start = terminalOf(arrow.from)
  const end = terminalOf(arrow.to)
  if (start === undefined || end === undefined) return undefined

  const obstacles: Rect[] = []
  for (const shape of shapes) {
    if (shape.id === arrow.id || anchorIds.has(shape.id)) continue
    const rect = obstacleRect(shape)
    if (rect === undefined) continue
    obstacles.push(inflate(rect, BOARD_ROUTE_MARGIN_PX))
  }

  /* Nothing in the way of the straight shaft: the arrow is already right. */
  if (!obstacles.some((rect) => segmentEntersRect(start.center, end.center, rect))) return []

  const startPorts = start.ports.filter((port) => !obstacles.some((rect) => inside(port, rect)))
  const endPorts = end.ports.filter((port) => !obstacles.some((rect) => inside(port, rect)))
  if (startPorts.length === 0 || endPorts.length === 0) return undefined

  const xs = uniqueSorted([
    ...obstacles.flatMap((rect) => [rect.x0, rect.x1]),
    ...startPorts.map((port) => port.x),
    ...endPorts.map((port) => port.x),
  ])
  const ys = uniqueSorted([
    ...obstacles.flatMap((rect) => [rect.y0, rect.y1]),
    ...startPorts.map((port) => port.y),
    ...endPorts.map((port) => port.y),
  ])
  if (xs.length > BOARD_ROUTE_MAX_COORDS || ys.length > BOARD_ROUTE_MAX_COORDS) return undefined

  const nx = xs.length
  const ny = ys.length
  const pointAt = (node: number): BoardPoint => ({ x: xs[Math.floor(node / ny)]!, y: ys[node % ny]! })

  /* Other arrows, as the polylines they are actually drawn along: crossing
     one is allowed, and priced. */
  const crossings: { a: BoardPoint; b: BoardPoint }[] = []
  for (const shape of shapes) {
    if (shape.id === arrow.id || !isLineKind(shape.kind)) continue
    const line = shape as Extract<BoardShape, { kind: "arrow" | "line" }>
    const from = typeof line.from === "string" ? centerOf(byId.get(line.from) ?? line) : line.from
    const to = typeof line.to === "string" ? centerOf(byId.get(line.to) ?? line) : line.to
    if (from === undefined || to === undefined) continue
    const drawn = renderedArrowRoute(line, from, to)
    for (let index = 0; index + 1 < drawn.length; index += 1) {
      crossings.push({ a: drawn[index]!, b: drawn[index + 1]! })
    }
  }

  const edgeCost = new Map<number, number>()
  /** What it costs to run from one grid node to the next along a line, or
   *  Infinity when an inflated obstacle is in the way. */
  const stepCost = (from: number, to: number, horizontal: boolean): number => {
    const key = horizontal ? from * 2 : from * 2 + 1
    const memo = edgeCost.get(key)
    if (memo !== undefined) return memo
    const a = pointAt(from)
    const b = pointAt(to)
    let cost = Math.abs(b.x - a.x) + Math.abs(b.y - a.y)
    if (obstacles.some((rect) => segmentEntersRect(a, b, rect))) {
      cost = Number.POSITIVE_INFINITY
    } else {
      for (const segment of crossings) {
        if (segmentsCross(a, b, segment.a, segment.b)) cost += BOARD_ROUTE_CROSSING_COST
      }
    }
    edgeCost.set(key, cost)
    return cost
  }

  const targets = new Set<number>()
  for (const port of endPorts) {
    const xi = indexOfCoord(xs, port.x)
    const yi = indexOfCoord(ys, port.y)
    if (xi >= 0 && yi >= 0) targets.add(xi * ny + yi)
  }
  if (targets.size === 0) return undefined
  const targetPoints = [...targets].map(pointAt)
  const heuristic = (node: number): number => {
    const point = pointAt(node)
    let best = Number.POSITIVE_INFINITY
    for (const target of targetPoints) {
      best = Math.min(best, Math.abs(target.x - point.x) + Math.abs(target.y - point.y))
    }
    return best
  }

  const states = nx * ny * 3
  const best = new Float64Array(states).fill(Number.POSITIVE_INFINITY)
  const came = new Int32Array(states).fill(-1)
  const queue = new Queue()
  for (const port of startPorts) {
    const xi = indexOfCoord(xs, port.x)
    const yi = indexOfCoord(ys, port.y)
    if (xi < 0 || yi < 0) continue
    const state = (xi * ny + yi) * 3 + UNTURNED
    best[state] = 0
    queue.push(heuristic(xi * ny + yi), state)
  }

  let landed = -1
  for (;;) {
    const top = queue.pop()
    if (top === undefined) break
    const state = top.state
    const node = Math.floor(state / 3)
    const axis = state % 3
    const cost = best[state]!
    if (top.priority > cost + heuristic(node) + EPS) continue
    if (targets.has(node)) {
      landed = state
      break
    }
    const xi = Math.floor(node / ny)
    const yi = node % ny
    const steps: [number, number][] = [
      [xi + 1 < nx ? (xi + 1) * ny + yi : -1, HORIZONTAL],
      [xi > 0 ? (xi - 1) * ny + yi : -1, HORIZONTAL],
      [yi + 1 < ny ? xi * ny + (yi + 1) : -1, VERTICAL],
      [yi > 0 ? xi * ny + (yi - 1) : -1, VERTICAL],
    ]
    for (const [next, nextAxis] of steps) {
      if (next < 0) continue
      const step = stepCost(node, next, nextAxis === HORIZONTAL)
      if (!Number.isFinite(step)) continue
      const bend = axis !== UNTURNED && axis !== nextAxis ? BOARD_ROUTE_BEND_COST : 0
      const candidate = cost + step + bend
      const nextState = next * 3 + nextAxis
      if (candidate < best[nextState]! - EPS) {
        best[nextState] = candidate
        came[nextState] = state
        queue.push(candidate + heuristic(next), nextState)
      }
    }
  }
  if (landed < 0) return undefined

  const nodes: number[] = []
  for (let state = landed; state >= 0; state = came[state]!) nodes.push(Math.floor(state / 3))
  nodes.reverse()

  /* Straightened first, so a point anchor's own end still counts as a
     corner: a free point is the arrow's end, never a waypoint of its route. */
  let waypoints = dropCollinear(nodes.map(pointAt))
  if (typeof arrow.from !== "string") waypoints = waypoints.slice(1)
  if (typeof arrow.to !== "string") waypoints = waypoints.slice(0, -1)
  return withinBound(waypoints)
}

const samePoints = (a: readonly BoardPoint[] | undefined, b: readonly BoardPoint[] | undefined): boolean => {
  if (a === undefined || b === undefined) return a === b
  return a.length === b.length && a.every((point, index) => point.x === b[index]!.x && point.y === b[index]!.y)
}

/**
 * Every auto-routed arrow on the board, re-routed. Arrows run in stack
 * order, so a later one steers around the one drawn before it; the board
 * comes back as the very same object when nothing moved.
 */
export const routeBoard = (board: BoardRecord): BoardRecord => {
  const shapes = [...board.shapes]
  let changed = false
  for (let index = 0; index < shapes.length; index += 1) {
    const shape = shapes[index]!
    if (shape.kind !== "arrow" || shape.route !== "auto") continue
    const routed = routeArrow(shape, shapes)
    const points = routed === undefined || routed.length === 0 ? undefined : routed
    if (samePoints(shape.points, points)) continue
    const { points: _standing, ...rest } = shape
    shapes[index] = points === undefined ? rest : { ...rest, points }
    changed = true
  }
  return changed ? { ...board, shapes } : board
}
