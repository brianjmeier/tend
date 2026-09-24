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
  segmentEntersRect,
  segmentsCross,
  type BoardAnchor,
  type BoardLineShape,
  type BoardPoint,
  type BoardRecord,
  type BoardShape,
} from "./board-geometry"
import { BOARD_LABEL_OWN_MARGIN_PX, boardShapeBounds as obstacleRect } from "./board-layout"
import { BOARD_LABEL_CHAR_PX, TEXT_SHAPE_MAX_WIDTH_PX, boardTextColumns, wrapBoardText } from "./board-text"
import { boardHeadSpan, lineHeadsOf } from "./board-line-ends"

/** How wide the closed head an arrow wears at one end stands across its
 *  shaft; 0 for none or today's open arrow. */
const closedHeadSpan = (arrow: BoardLineShape, end: "from" | "to"): number => {
  const head = lineHeadsOf(arrow)[end]
  return head === "none" || head === "arrow" ? 0 : boardHeadSpan(head).width
}

/** How far a route stands off the shapes it passes — and how far a port sits
 *  outside the side it leaves, so the shaft meets the stroke square on. */
export const BOARD_ROUTE_MARGIN_PX = 16
/** What a corner costs, in pixels of detour. High enough that a route
 *  prefers a longer straight run to an extra pair of bends. */
export const BOARD_ROUTE_BEND_COST = 30
/** What crossing another arrow costs: dearer than two bends, so a route
 *  goes round when it can — a few pixels and a corner more — and over only
 *  when going round is dearer still. At 40, three crossings through the
 *  middle of a drawing undercut a clear way round by 4 px (BD-26). */
export const BOARD_ROUTE_CROSSING_COST = 80
/** The grid bound. Boards are unbounded, so the search runs on the sparse
 *  grid of the obstacles' own edges; past this many coordinates on a side
 *  the arrow stays straight rather than stalling a patch. */
export const BOARD_ROUTE_MAX_COORDS = 160
/** What running along another arrow costs, per grid step within
 *  `BOARD_ROUTE_SHARED_WITHIN_PX` of it: more than a bend, less than a
 *  crossing, so a route takes its own corridor when one is near (BD-28). */
export const BOARD_ROUTE_SHARED_COST = 40
export const BOARD_ROUTE_SHARED_WITHIN_PX = 4
/** How far apart two arrows run when they share a corridor, and how far
 *  apart two straight arrows between the same boxes are drawn (BD-28). */
export const BOARD_ROUTE_CHANNEL_PX = 8
/** The clear space between two closed heads (BD-58) that share a side:
 *  their ports stand a head's width and this far apart. */
export const BOARD_ROUTE_HEAD_GAP_PX = 4

type Rect = { x0: number; y0: number; x1: number; y1: number }

const EPS = 1e-6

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

/* ————— terminals and ports ————— */

/** A side of a box, clockwise from the top. */
type Side = 0 | 1 | 2 | 3
const TOP: Side = 0
const RIGHT: Side = 1
const BOTTOM: Side = 2
const LEFT: Side = 3
const SIDES: readonly Side[] = [TOP, RIGHT, BOTTOM, LEFT]

/** Which way a side faces, and which way its coordinate runs along it. */
const normalOf = (side: Side): BoardPoint =>
  side === TOP ? { x: 0, y: -1 } : side === RIGHT ? { x: 1, y: 0 } : side === BOTTOM ? { x: 0, y: 1 } : { x: -1, y: 0 }
const runsAlongX = (side: Side): boolean => side === TOP || side === BOTTOM

type Outline = "rect" | "ellipse" | "diamond"

/** A box an arrow ends on: its bounds, and the outline the canvas clips to. */
type Box = { id: string; rect: Rect; outline: Outline; center: BoardPoint }

/** An end of a route: a box's side at a point along it, or a free point. */
type Terminal = { center: BoardPoint; box: Box | undefined }

/** A way out of a box: the point a margin clear of the side, and where on
 *  the outline the stem to it starts. */
type Port = { point: BoardPoint; side: Side | undefined; along: number; middle: number; boundary: BoardPoint }

const outlineOf = (shape: BoardShape): Outline =>
  shape.kind === "ellipse" ? "ellipse" : shape.kind === "diamond" ? "diamond" : "rect"

const sideSpan = (rect: Rect, side: Side): [number, number] =>
  runsAlongX(side) ? [rect.x0, rect.x1] : [rect.y0, rect.y1]

const sideMiddle = (rect: Rect, side: Side): number => {
  const [low, high] = sideSpan(rect, side)
  return (low + high) / 2
}

/** Where a straight stem square to `side`, at `along`, meets the box's
 *  outline: the side itself for a rect, the rim for an ellipse, a facet for
 *  a diamond. */
const outlinePoint = (box: Box, side: Side, along: number): BoardPoint => {
  const { rect, outline, center } = box
  const rx = (rect.x1 - rect.x0) / 2
  const ry = (rect.y1 - rect.y0) / 2
  const across = runsAlongX(side) ? (along - center.x) / (rx || 1) : (along - center.y) / (ry || 1)
  const depth = outline === "rect" ? 1
    : outline === "ellipse" ? Math.sqrt(Math.max(0, 1 - across * across))
      : Math.max(0, 1 - Math.abs(across))
  if (side === TOP) return { x: along, y: center.y - ry * depth }
  if (side === BOTTOM) return { x: along, y: center.y + ry * depth }
  if (side === LEFT) return { x: center.x - rx * depth, y: along }
  return { x: center.x + rx * depth, y: along }
}

const portAt = (box: Box, side: Side, along: number): Port => {
  const { rect } = box
  const m = BOARD_ROUTE_MARGIN_PX
  const point = side === TOP ? { x: along, y: rect.y0 - m }
    : side === BOTTOM ? { x: along, y: rect.y1 + m }
      : side === LEFT ? { x: rect.x0 - m, y: along }
        : { x: rect.x1 + m, y: along }
  return { point, side, along, middle: sideMiddle(rect, side), boundary: outlinePoint(box, side, along) }
}

/** The four ways out of a shape: each side's midpoint, pushed clear by the
 *  margin so the renderer's clip meets that side square on. */
const midpointPorts = (box: Box): Port[] => SIDES.map((side) => portAt(box, side, sideMiddle(box.rect, side)))

/* ————— the search ————— */

type Segment = { a: BoardPoint; b: BoardPoint }

/** What one search is handed: the arrows it may cross (priced), the runs it
 *  should not share (priced), and optionally the one port to use at an end. */
type SearchInput = {
  crossings: readonly Segment[]
  rails: readonly Segment[]
  startPort?: Port
  endPort?: Port
  stats?: BoardRouteStats | undefined
}

/** What routing a board did: searches run, and grid states expanded. */
export type BoardRouteStats = { searches: number; expansions: number }

/** A found route: the full polyline, outline to outline (or free point to
 *  free point), and the port it used at each boxed end. */
type Found = { full: BoardPoint[]; start: Port | undefined; end: Port | undefined }

const axisAligned = (a: BoardPoint, b: BoardPoint): "h" | "v" | undefined =>
  Math.abs(a.y - b.y) <= EPS ? "h" : Math.abs(a.x - b.x) <= EPS ? "v" : undefined

const overlapLength = (a0: number, a1: number, b0: number, b1: number): number =>
  Math.min(Math.max(a0, a1), Math.max(b0, b1)) - Math.max(Math.min(a0, a1), Math.min(b0, b1))

/** How steep a shaft may be and still run along an axis: one pixel across
 *  in four along. A straight arrow between two boxes a pixel out of line is
 *  as much a rail as a level one. */
const NEAR_PARALLEL = 0.25

/** Does the axis-aligned run a–b lie within `within` of c–d — parallel to it
 *  or nearly — for more than a pixel along it? Called for every rail on
 *  every grid step, so it rejects on plain arithmetic first. */
const runsAlong = (a: BoardPoint, b: BoardPoint, c: BoardPoint, d: BoardPoint, within: number): boolean => {
  const horizontal = Math.abs(a.y - b.y) <= EPS
  if (!horizontal && Math.abs(a.x - b.x) > EPS) return false
  // Along and across the run, for a, b, c and d.
  const a0 = horizontal ? a.x : a.y, b0 = horizontal ? b.x : b.y, c0 = horizontal ? c.x : c.y, d0 = horizontal ? d.x : d.y
  const line = horizontal ? a.y : a.x, c1 = horizontal ? c.y : c.x, d1 = horizontal ? d.y : d.x
  if (Math.min(c1, d1) >= line + within || Math.max(c1, d1) <= line - within) return false
  const run = d0 - c0
  const drift = d1 - c1
  if (Math.abs(run) <= EPS || Math.abs(drift) > Math.abs(run) * NEAR_PARALLEL) return false
  // The stretch of c–d over a–b's span, and within `within` across of it.
  const low = Math.max(Math.min(a0, b0), Math.min(c0, d0))
  const high = Math.min(Math.max(a0, b0), Math.max(c0, d0))
  if (high - low <= 1) return false
  const slope = drift / run
  const offset = c1 + slope * (low - c0) - line
  if (Math.abs(slope) <= EPS) return Math.abs(offset) < within
  const t0 = low + (-within - offset) / slope, t1 = low + (within - offset) / slope
  return Math.min(high, Math.max(t0, t1)) - Math.max(low, Math.min(t0, t1)) > 1
}

type Setting = {
  byId: ReadonlyMap<string, BoardShape>
  anchorIds: Set<string>
  start: Terminal
  end: Terminal
  /** Every box and note but the arrow's own ends, inflated by the margin. */
  obstacles: Rect[]
}

const terminalOf = (anchor: BoardAnchor, self: string, byId: ReadonlyMap<string, BoardShape>): Terminal | undefined => {
  if (typeof anchor !== "string") return { center: anchor, box: undefined }
  if (anchor === self) return undefined
  const shape = byId.get(anchor)
  if (shape === undefined) return undefined
  const rect = obstacleRect(shape)
  const center = centerOf(shape)
  if (rect === undefined || center === undefined) return undefined
  return { center, box: { id: shape.id, rect, outline: outlineOf(shape), center } }
}

const settingOf = (arrow: BoardLineShape, shapes: readonly BoardShape[], byId: ReadonlyMap<string, BoardShape>): Setting | undefined => {
  const anchorIds = new Set([arrow.from, arrow.to].filter((anchor): anchor is string => typeof anchor === "string"))
  const start = terminalOf(arrow.from, arrow.id, byId)
  const end = terminalOf(arrow.to, arrow.id, byId)
  if (start === undefined || end === undefined) return undefined
  const obstacles: Rect[] = []
  for (const shape of shapes) {
    if (shape.id === arrow.id || anchorIds.has(shape.id)) continue
    const rect = obstacleRect(shape)
    if (rect !== undefined) obstacles.push(inflate(rect, BOARD_ROUTE_MARGIN_PX))
  }
  return { byId, anchorIds, start, end, obstacles }
}

/** Whether the straight shaft between the ends' centres clears everything
 *  worth avoiding. Only the boxes decide it, never another arrow. */
const runsStraight = (setting: Setting): boolean =>
  !setting.obstacles.some((rect) => segmentEntersRect(setting.start.center, setting.end.center, rect))

const freePort = (point: BoardPoint): Port => ({ point, side: undefined, along: 0, middle: 0, boundary: point })

/** The cheapest orthogonal route between the ends' ports, or nothing. */
const search = (setting: Setting, input: SearchInput): Found | undefined => {
  const { start, end, byId, anchorIds } = setting
  const obstacles = [...setting.obstacles]
  const clearStem = (port: Port): boolean =>
    !obstacles.some((rect) => inside(port.point, rect) || segmentEntersRect(port.boundary, port.point, rect))
  const portsOf = (terminal: Terminal, fixed: Port | undefined): Port[] =>
    terminal.box === undefined ? [freePort(terminal.center)] : (fixed === undefined ? midpointPorts(terminal.box) : [fixed])
  const startPorts = portsOf(start, input.startPort).filter(clearStem)
  const endPorts = portsOf(end, input.endPort).filter(clearStem)
  if (startPorts.length === 0 || endPorts.length === 0) return undefined

  // Only the terminal stems may touch the endpoint shapes. The search
  // between ports must go around them too, or a detour can double back
  // through its own source (or approach its destination through its text).
  for (const id of anchorIds) {
    const shape = byId.get(id)
    const rect = shape === undefined ? undefined : obstacleRect(shape)
    if (rect !== undefined) obstacles.push(inflate(rect, BOARD_ROUTE_MARGIN_PX))
  }

  const xs = uniqueSorted([
    ...obstacles.flatMap((rect) => [rect.x0, rect.x1]),
    ...startPorts.map((port) => port.point.x),
    ...endPorts.map((port) => port.point.x),
  ])
  const ys = uniqueSorted([
    ...obstacles.flatMap((rect) => [rect.y0, rect.y1]),
    ...startPorts.map((port) => port.point.y),
    ...endPorts.map((port) => port.point.y),
  ])
  if (xs.length > BOARD_ROUTE_MAX_COORDS || ys.length > BOARD_ROUTE_MAX_COORDS) return undefined
  if (input.stats !== undefined) input.stats.searches += 1

  const nx = xs.length
  const ny = ys.length
  const pointAt = (node: number): BoardPoint => ({ x: xs[Math.floor(node / ny)]!, y: ys[node % ny]! })

  const edgeCost = new Map<number, number>()
  /** What it costs to run from one grid node to the next along a line, or
   *  Infinity when an inflated obstacle is in the way. */
  const stepCost = (from: number, to: number, horizontal: boolean): number => {
    const key = Math.min(from, to) * 2 + (horizontal ? 0 : 1)
    const memo = edgeCost.get(key)
    if (memo !== undefined) return memo
    const a = pointAt(from)
    const b = pointAt(to)
    let cost = Math.abs(b.x - a.x) + Math.abs(b.y - a.y)
    if (obstacles.some((rect) => segmentEntersRect(a, b, rect))) {
      cost = Number.POSITIVE_INFINITY
    } else {
      for (const segment of input.crossings) {
        if (segmentsCross(a, b, segment.a, segment.b)) cost += BOARD_ROUTE_CROSSING_COST
      }
      if (input.rails.some((rail) => runsAlong(a, b, rail.a, rail.b, BOARD_ROUTE_SHARED_WITHIN_PX))) cost += BOARD_ROUTE_SHARED_COST
    }
    edgeCost.set(key, cost)
    return cost
  }

  const nodeOf = (point: BoardPoint): number => {
    const xi = indexOfCoord(xs, point.x)
    const yi = indexOfCoord(ys, point.y)
    return xi < 0 || yi < 0 ? -1 : xi * ny + yi
  }
  const targets = new Map<number, Port>()
  for (const port of endPorts) {
    const node = nodeOf(port.point)
    if (node >= 0 && !targets.has(node)) targets.set(node, port)
  }
  if (targets.size === 0) return undefined
  const targetPoints = [...targets.keys()].map(pointAt)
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
  const sources = new Map<number, Port>()
  for (const port of startPorts) {
    const node = nodeOf(port.point)
    if (node < 0 || sources.has(node)) continue
    sources.set(node, port)
    const state = node * 3 + UNTURNED
    best[state] = 0
    queue.push(heuristic(node), state)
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
    if (input.stats !== undefined) input.stats.expansions += 1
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
  const startPort = sources.get(nodes[0]!)!
  const endPort = targets.get(nodes.at(-1)!)!
  const interior = dropCollinear(nodes.map(pointAt))
  const full = [
    ...(start.box === undefined ? [] : [startPort.boundary]),
    ...interior,
    ...(end.box === undefined ? [] : [endPort.boundary]),
  ]
  return {
    full,
    start: start.box === undefined ? undefined : startPort,
    end: end.box === undefined ? undefined : endPort,
  }
}

/** The polyline an arrow is drawn along before its stems are known: a
 *  routed arrow's waypoints between its ends' centres, or the straight run. */
const drawnSegments = (line: BoardLineShape, byId: ReadonlyMap<string, BoardShape>): Segment[] => {
  const from = typeof line.from === "string" ? centerOf(byId.get(line.from) ?? line) : line.from
  const to = typeof line.to === "string" ? centerOf(byId.get(line.to) ?? line) : line.to
  if (from === undefined || to === undefined) return []
  return segmentsOf(renderedArrowRoute(line, from, to))
}

const segmentsOf = (points: readonly BoardPoint[]): Segment[] => {
  const out: Segment[] = []
  for (let index = 0; index + 1 < points.length; index += 1) {
    const a = points[index]!
    const b = points[index + 1]!
    if (Math.abs(a.x - b.x) > EPS || Math.abs(a.y - b.y) > EPS) out.push({ a, b })
  }
  return out
}

/** The stored waypoints for a full route: a free point is the arrow's own
 *  end, never a waypoint, and a stem the renderer's clip already draws (one
 *  from a side's midpoint) needs no point on the outline. */
const waypointsOf = (arrow: BoardLineShape, found: Found): BoardPoint[] => {
  let full = found.full
  const redundant = (port: Port | undefined) =>
    port !== undefined && port.side !== undefined && Math.abs(port.along - port.middle) <= 0.5
  const startBoxed = found.start !== undefined
  const endBoxed = found.end !== undefined
  if (startBoxed && redundant(found.start)) full = full.slice(1)
  if (endBoxed && redundant(found.end)) full = full.slice(0, -1)
  /* Straightened first, so a point anchor's own end still counts as a
     corner: a free point is the arrow's end, never a waypoint of its route. */
  let waypoints = dropCollinear(full)
  if (typeof arrow.from !== "string") waypoints = waypoints.slice(1)
  if (typeof arrow.to !== "string") waypoints = waypoints.slice(0, -1)
  return withinBound(waypoints)
}

/**
 * The interior waypoints of one arrow's route, against the board as it
 * stands: every other arrow as it is drawn now.
 *
 * `[]` when the straight run between its anchors clears everything worth
 * avoiding; `undefined` when there is no route at all (an enclosed shape, a
 * dangling anchor, a board too large to search) — the arrow then stays
 * straight, which is the honest drawing of "nowhere to go".
 */
export const routeArrow = (
  arrow: BoardLineShape,
  shapes: readonly BoardShape[],
): BoardPoint[] | undefined => {
  const byId = new Map(shapes.map((shape) => [shape.id, shape]))
  const setting = settingOf(arrow, shapes, byId)
  if (setting === undefined) return undefined
  if (runsStraight(setting)) return []
  const others = shapes.flatMap((shape) =>
    shape.id === arrow.id || !isLineKind(shape.kind) ? [] : drawnSegments(shape as BoardLineShape, byId))
  const found = search(setting, { crossings: others, rails: others })
  return found === undefined ? undefined : waypointsOf(arrow, found)
}

/* ————— the board ————— */

/** One arrow's route while the board is being laid out. */
type Working = {
  index: number
  arrow: Extract<BoardShape, { kind: "arrow" }>
  setting: Setting
  found: Found
}

/** Which way an end turns once it has left its side, along the side
 *  (-1, 0 or 1), and how far out it runs before it turns. */
type Turn = { turn: number; reach: number }

/** An end that uses a side of a box: a routed arrow's port, or where a
 *  straight arrow's shaft meets the side (fixed). */
type SideUse = Turn & (
  | { kind: "routed"; working: Working; end: "start" | "end"; along: number; head: number }
  | { kind: "straight"; along: number; head: number })

const sideKey = (id: string, side: Side) => `${id}\u0000${side}`

const alongOf = (side: Side, point: BoardPoint): number => (runsAlongX(side) ? point.x : point.y)
const outOf = (side: Side, from: BoardPoint, to: BoardPoint): number => {
  const normal = normalOf(side)
  return (to.x - from.x) * normal.x + (to.y - from.y) * normal.y
}

/** Where a route turns once it has left its port (`full` runs outline,
 *  port, onward): the first point that moves along the side, or the far end
 *  when the route never does. */
const turnOf = (full: readonly BoardPoint[], side: Side, far: BoardPoint): Turn => {
  const port = full[1] ?? full[0]!
  for (let index = 2; index < full.length; index += 1) {
    const moved = alongOf(side, full[index]!) - alongOf(side, port)
    if (Math.abs(moved) > EPS) return { turn: Math.sign(moved), reach: outOf(side, port, full[index - 1]!) }
  }
  return { turn: Math.sign(Math.round(alongOf(side, far) - alongOf(side, port))), reach: outOf(side, port, far) }
}

/** The order along a side that keeps the ends on it from crossing: those
 *  that turn toward the low end first; of two that turn the same way, the
 *  one that runs further out before turning wraps the other, so it sits
 *  on the far side of the turn. A straight shaft counts as turning at
 *  once: ranking it by how far out it runs crossed more arrows on 300
 *  random boards, since a routed end's reach is only what its first
 *  search found, and its second search from the new port can turn sooner. */
const sideOrder = (a: SideUse, b: SideUse): number => {
  if (a.turn !== b.turn) return a.turn - b.turn
  if (a.turn > 0 && a.reach !== b.reach) return b.reach - a.reach
  if (a.turn < 0 && a.reach !== b.reach) return a.reach - b.reach
  return a.along - b.along
}

/** Which side of a box a straight shaft from its centre toward `toward`
 *  leaves by, and where along it. */
const straightContact = (box: Box, toward: BoardPoint): { side: Side; along: number } | undefined => {
  const { rect, center } = box
  const dx = toward.x - center.x
  const dy = toward.y - center.y
  const rx = (rect.x1 - rect.x0) / 2
  const ry = (rect.y1 - rect.y0) / 2
  if ((dx === 0 && dy === 0) || rx <= 0 || ry <= 0) return undefined
  if (Math.abs(dx) / rx > Math.abs(dy) / ry) {
    const t = rx / Math.abs(dx)
    return { side: dx > 0 ? RIGHT : LEFT, along: center.y + dy * t }
  }
  const t = ry / Math.abs(dy)
  return { side: dy > 0 ? BOTTOM : TOP, along: center.x + dx * t }
}

/** Each side's ports, spread along it in proportion to the arrows that use
 *  it and ordered by the angle to where each goes, so none cross at the box.
 *  A straight shaft keeps its own place and takes its turn in the order: it
 *  cannot move, so the routed ends either side of it are spread between it
 *  and its neighbours, never onto it. */
const spreadPorts = (
  working: readonly Working[],
  straight: readonly { index: number; setting: Setting; arrow: BoardLineShape }[],
  pairs: ReadonlyMap<number, readonly BoardPoint[]>,
): Map<Working, { start?: Port; end?: Port }> => {
  const uses = new Map<string, { box: Box; side: Side; members: SideUse[] }>()
  const useOf = (box: Box, side: Side) => {
    const key = sideKey(box.id, side)
    let entry = uses.get(key)
    if (entry === undefined) uses.set(key, entry = { box, side, members: [] })
    return entry
  }
  for (const item of working) {
    const { found, setting } = item
    if (found.start?.side !== undefined && setting.start.box !== undefined) {
      const side = found.start.side
      useOf(setting.start.box, side).members.push({
        kind: "routed", working: item, end: "start", along: found.start.along, head: closedHeadSpan(item.arrow, "from"),
        ...turnOf(found.full, side, setting.end.center),
      })
    }
    if (found.end?.side !== undefined && setting.end.box !== undefined) {
      const side = found.end.side
      const reversed = [...found.full].reverse()
      useOf(setting.end.box, side).members.push({
        kind: "routed", working: item, end: "end", along: found.end.along, head: closedHeadSpan(item.arrow, "to"),
        ...turnOf(reversed, side, setting.start.center),
      })
    }
  }
  for (const { index, setting, arrow } of straight) {
    const offset = pairs.get(index)
    for (const [terminal, other, at, end] of [[setting.start, setting.end, offset?.[0], "from"], [setting.end, setting.start, offset?.at(-1), "to"]] as const) {
      if (terminal.box === undefined) continue
      const contact = straightContact(terminal.box, other.center)
      if (contact === undefined) continue
      // An offset pair leaves where its own shaft does, not the centres' line.
      const along = at === undefined ? contact.along : alongOf(contact.side, at)
      useOf(terminal.box, contact.side).members.push({
        kind: "straight", along, reach: 0, head: closedHeadSpan(arrow, end),
        turn: Math.sign(Math.round(alongOf(contact.side, other.center) - along)),
      })
    }
  }
  const moved = new Map<Working, { start?: Port; end?: Port }>()
  for (const { box, side, members } of uses.values()) {
    if (members.length < 2 || !members.some((member) => member.kind === "routed")) continue
    const [low, high] = sideSpan(box.rect, side)
    const order = members
      .map((member, at) => ({ member, at }))
      .sort((a, b) => sideOrder(a.member, b.member) || a.at - b.at)
      .map(({ member }) => member)
    // The straight ends cut the side into gaps; each routed end is spread
    // over the gap its place in the order puts it in.
    const fixed = order.flatMap((member) => (member.kind === "straight" ? [Math.max(low, Math.min(high, member.along))] : [])).sort((a, b) => a - b)
    const bounds = [low, ...fixed, high]
    const gaps: Extract<SideUse, { kind: "routed" }>[][] = bounds.slice(1).map(() => [])
    let gap = 0
    for (const member of order) {
      if (member.kind === "straight") gap += 1
      else gaps[gap]!.push(member)
    }
    const spacing = (at: number, count: number) => (bounds[at + 1]! - bounds[at]!) / (count + 1)
    // Ends that wear a triangle or a diamond (BD-58) stand far enough apart
    // for their heads not to touch; today's open heads keep the channel.
    const apart = Math.max(BOARD_ROUTE_CHANNEL_PX, ...members.map((member) => (member.head === 0 ? 0 : member.head + BOARD_ROUTE_HEAD_GAP_PX)))
    // A gap too narrow for its ends a channel apart hands the end nearest a
    // neighbour to it, when the neighbour has room: a crossing at the box
    // reads better than two ends on one point.
    for (let pass = 0; pass < members.length; pass += 1) {
      const at = gaps.findIndex((ends, index) => ends.length > 0 && spacing(index, ends.length) < apart)
      if (at < 0) break
      const room = (index: number) => (index < 0 || index >= gaps.length ? -1 : spacing(index, gaps[index]!.length + 1))
      const to = room(at - 1) >= room(at + 1) ? at - 1 : at + 1
      if (room(to) < apart) break
      if (to < at) gaps[to]!.push(gaps[at]!.shift()!)
      else gaps[to]!.unshift(gaps[at]!.pop()!)
    }
    gaps.forEach((ends, at) => ends.forEach((member, slot) => {
      const along = Math.round(bounds[at]! + spacing(at, ends.length) * (slot + 1))
      if (Math.abs(along - member.along) <= 0.5) return
      const entry = moved.get(member.working) ?? {}
      entry[member.end] = portAt(box, side, along)
      moved.set(member.working, entry)
    }))
  }
  return moved
}

/* ————— nudging: parallel channels 8 px apart ————— */

/** One axis-aligned run of a routed arrow, as a nudge sees it. */
type Run = {
  working: Working | undefined
  /** Index of the run's first point in its route's full polyline. */
  at: number
  vertical: boolean
  /** Across the run (x for a vertical run), and its span along it. */
  lateral: number
  low: number
  high: number
  /** Which way the route turns off each end, across the run: -1, 0 or 1. */
  turnLow: number
  turnHigh: number
  order: number
}

const runsOfWorking = (item: Working, order: number): Run[] => {
  const full = item.found.full
  const out: Run[] = []
  for (let at = 0; at + 1 < full.length; at += 1) {
    const a = full[at]!
    const b = full[at + 1]!
    const axis = axisAligned(a, b)
    if (axis === undefined || (Math.abs(a.x - b.x) <= EPS && Math.abs(a.y - b.y) <= EPS)) continue
    const vertical = axis === "v"
    const along = (p: BoardPoint) => (vertical ? p.y : p.x)
    const across = (p: BoardPoint) => (vertical ? p.x : p.y)
    const turn = (end: BoardPoint, neighbour: BoardPoint | undefined) =>
      neighbour === undefined ? 0 : Math.sign(Math.round(across(neighbour) - across(end)))
    const lowFirst = along(a) <= along(b)
    const [lowEnd, highEnd] = lowFirst ? [a, b] : [b, a]
    const [lowNeighbour, highNeighbour] = lowFirst ? [full[at - 1], full[at + 2]] : [full[at + 2], full[at - 1]]
    out.push({
      working: item, at, vertical, lateral: across(a), low: along(lowEnd), high: along(highEnd),
      turnLow: turn(lowEnd, lowNeighbour), turnHigh: turn(highEnd, highNeighbour), order,
    })
  }
  return out
}

/** Fixed runs: arrows the router does not move, which a channel keeps clear
 *  of. A shaft that drifts less than half a channel across its length is a
 *  run too, at its middle: set a channel from that, a route stays more than
 *  half a channel from all of it. */
const fixedRuns = (segments: readonly Segment[], order: number): Run[] =>
  segments.flatMap(({ a, b }) => {
    const dx = Math.abs(b.x - a.x), dy = Math.abs(b.y - a.y)
    const vertical = dy > dx
    if ((vertical ? dx : dy) >= BOARD_ROUTE_CHANNEL_PX / 2 - EPS) return []
    const along = (p: BoardPoint) => (vertical ? p.y : p.x)
    const across = (p: BoardPoint) => (vertical ? p.x : p.y)
    return [{
      working: undefined, at: -1, vertical, lateral: (across(a) + across(b)) / 2,
      low: Math.min(along(a), along(b)), high: Math.max(along(a), along(b)), turnLow: 0, turnHigh: 0, order,
    }]
  })

/** The order of the runs across a shared channel that keeps them from
 *  crossing: runs that turn the lower way sit on the lower side; of two
 *  that turn the same way at both ends, the longer one wraps the shorter. */
const channelOrder = (a: Run, b: Run): number => {
  const leanA = a.turnLow + a.turnHigh
  const leanB = b.turnLow + b.turnHigh
  if (leanA !== leanB) return leanA - leanB
  if (leanA > 0) return (b.high - b.low) - (a.high - a.low) || a.order - b.order
  if (leanA < 0) return (a.high - a.low) - (b.high - b.low) || a.order - b.order
  if (a.turnLow < 0 && b.turnLow < 0) return b.low - a.low || a.order - b.order
  if (a.turnLow > 0 && b.turnLow > 0) return a.low - b.low || a.order - b.order
  return a.order - b.order
}

/** Moves one run across by `to`, or answers false and leaves it when the
 *  move would run into a box, leave its side, or fold an adjacent leg back. */
const moveRun = (run: Run, to: number, boxes: readonly Rect[]): boolean => {
  const item = run.working!
  const full = item.found.full
  const a = full[run.at]!
  const b = full[run.at + 1]!
  const setAcross = (p: BoardPoint): BoardPoint => (run.vertical ? { x: to, y: p.y } : { x: p.x, y: to })
  const next = [...full]
  let start = item.found.start
  let end = item.found.end
  const last = full.length - 1
  for (const index of [run.at, run.at + 1]) {
    const isStart = index === 0
    const isEnd = index === last
    if (!isStart && !isEnd) {
      next[index] = setAcross(full[index]!)
      continue
    }
    // A stem slides along its side: the port moves, and the outline point with it.
    const port = isStart ? start : end
    const box = isStart ? item.setting.start.box : item.setting.end.box
    if (port === undefined || port.side === undefined || box === undefined) return false
    if (runsAlongX(port.side) !== run.vertical) return false
    const [low, high] = sideSpan(box.rect, port.side)
    if (to < low + BOARD_ROUTE_CHANNEL_PX / 2 || to > high - BOARD_ROUTE_CHANNEL_PX / 2) return false
    const moved = portAt(box, port.side, to)
    next[index] = moved.boundary
    if (isStart) start = moved
    else end = moved
  }
  // The leg into the head keeps the stem the router gave it: shorter, the
  // corner takes half of it and the head is drawn across the bend.
  const intoHead = (points: readonly BoardPoint[]) => Math.hypot(points[last]!.x - points[last - 1]!.x, points[last]!.y - points[last - 1]!.y)
  if (intoHead(next) < Math.min(intoHead(full), BOARD_ROUTE_MARGIN_PX) - EPS) return false
  // So does the leg out of a head worn at `from` (BD-58).
  const outOfTail = (points: readonly BoardPoint[]) => Math.hypot(points[1]!.x - points[0]!.x, points[1]!.y - points[0]!.y)
  if (lineHeadsOf(item.arrow).from !== "none" && outOfTail(next) < Math.min(outOfTail(full), BOARD_ROUTE_MARGIN_PX) - EPS) return false
  // The legs either side keep their direction and some length.
  for (const [p, q, was, wasQ] of [
    [next[run.at - 1], next[run.at], full[run.at - 1], a],
    [next[run.at + 1], next[run.at + 2], b, full[run.at + 2]],
  ] as const) {
    if (p === undefined || q === undefined || was === undefined || wasQ === undefined) continue
    const before = run.vertical ? wasQ.x - was.x : wasQ.y - was.y
    const after = run.vertical ? q.x - p.x : q.y - p.y
    if (Math.abs(after) < 1 || Math.sign(after) !== Math.sign(before)) return false
  }
  const own = new Set([item.setting.start.box?.id, item.setting.end.box?.id])
  for (let index = Math.max(0, run.at - 1); index <= Math.min(last - 1, run.at + 1); index += 1) {
    const p = next[index]!
    const q = next[index + 1]!
    if (boxes.some((rect) => segmentEntersRect(p, q, rect))) return false
    // Past its stems, a route stays clear of its own ends too.
    if (index > 0 && index < last - 1) {
      for (const terminal of [item.setting.start, item.setting.end]) {
        if (terminal.box !== undefined && own.has(terminal.box.id) && segmentEntersRect(p, q, terminal.box.rect)) return false
      }
    }
  }
  item.found = { full: next, start, end }
  return true
}

/** Parallel runs of different arrows closer than a channel apart, side by
 *  side or end to end within two channels, are set a channel apart, in the
 *  order that keeps them from crossing. */
const nudge = (working: readonly Working[], fixed: readonly Segment[], boxes: readonly (Rect & { id: string })[], channel = BOARD_ROUTE_CHANNEL_PX): void => {
  for (let round = 0; round < 3; round += 1) {
    const runs = [
      ...working.flatMap((item, order) => runsOfWorking(item, order)),
      ...fixedRuns(fixed, Number.MAX_SAFE_INTEGER),
    ]
    const parent = runs.map((_, index) => index)
    const find = (index: number): number => {
      while (parent[index] !== index) index = parent[index] = parent[parent[index]!]!
      return index
    }
    let any = false
    for (let i = 0; i < runs.length; i += 1) {
      for (let j = i + 1; j < runs.length; j += 1) {
        const r = runs[i]!
        const s = runs[j]!
        if (r.vertical !== s.vertical || (r.working === s.working && r.working !== undefined)) continue
        if (r.working === undefined && s.working === undefined) continue
        if (Math.abs(r.lateral - s.lateral) >= channel - EPS) continue
        // Runs that overlap, or meet end to end on one line: two legs a
        // few pixels apart on one line read as one trunk.
        if (Math.min(r.high, s.high) - Math.max(r.low, s.low) <= -2 * channel) continue
        parent[find(i)] = find(j)
        any = true
      }
    }
    if (!any) return
    const clusters = new Map<number, Run[]>()
    runs.forEach((run, index) => {
      const root = find(index)
      clusters.set(root, [...(clusters.get(root) ?? []), run])
    })
    let changed = false
    for (const members of clusters.values()) {
      if (members.length < 2) continue
      const ordered = [...members].sort(channelOrder)
      const fixedAt = ordered.flatMap((run, index) => (run.working === undefined ? [index] : []))
      if (fixedAt.length > 1) continue
      const mean = ordered.reduce((sum, run) => sum + run.lateral, 0) / ordered.length
      // Runs that meet end to end, none beside another, cross in no order:
      // the reverse is tried too, so a leg into a head can take the outer
      // channel when the inner one would leave it too short.
      const endToEnd = members.every((run, i) => members.every((other, j) => j <= i || Math.min(run.high, other.high) <= Math.max(run.low, other.low) + EPS))
      const orders = endToEnd ? [ordered, [...ordered].reverse()] : [ordered]
      // Centred on the channel, or around the one run that cannot move.
      const anchorsOf = (order: readonly Run[]) => {
        const fixed = order.findIndex((run) => run.working === undefined)
        return fixed >= 0
          ? [{ order, index: fixed, at: order[fixed]!.lateral }]
          : [{ order, index: (order.length - 1) / 2, at: Math.round(mean) }, ...order.map((run, index) => ({ order, index, at: run.lateral }))]
      }
      const attempts = orders.map(anchorsOf)
      // Keep ordinary channel choices stable. A labelled return needs to
      // try anchoring either rail: its inner one may be pinned by a source.
      const anchors = channel === BOARD_ROUTE_CHANNEL_PX
        ? attempts.flatMap((_, rank) => attempts.map((list) => list[rank]).filter((anchor) => anchor !== undefined))
        : attempts.flatMap((list) => list)
      for (const { order, ...anchor } of anchors) {
        const targets = order.map((_, index) => anchor.at + (index - anchor.index) * channel)
        const saved = order.map((run) => (run.working === undefined ? undefined : run.working.found))
        let ok = true
        order.forEach((run, index) => {
          if (!ok || run.working === undefined || Math.abs(run.lateral - targets[index]!) <= EPS) return
          const own = new Set([run.working.setting.start.box?.id, run.working.setting.end.box?.id])
          const others = boxes.filter((box) => !own.has(box.id)).map((box) => inflate(box, channel / 2))
          if (!moveRun(run, targets[index]!, others)) ok = false
        })
        if (ok) { changed = true; break }
        order.forEach((run, index) => { if (run.working !== undefined) run.working.found = saved[index]! })
      }
    }
    if (!changed) return
  }
}

/* ————— straight pairs ————— */

/** Where a ray from inside a box leaves its outline. */
const exitPoint = (box: Box, from: BoardPoint, direction: BoardPoint): BoardPoint | undefined => {
  const { rect, outline, center } = box
  const rx = (rect.x1 - rect.x0) / 2
  const ry = (rect.y1 - rect.y0) / 2
  if (rx <= 0 || ry <= 0) return undefined
  const px = from.x - center.x
  const py = from.y - center.y
  const { x: dx, y: dy } = direction
  let t: number
  if (outline === "ellipse") {
    const A = (dx / rx) ** 2 + (dy / ry) ** 2
    const B = 2 * ((px * dx) / (rx * rx) + (py * dy) / (ry * ry))
    const C = (px / rx) ** 2 + (py / ry) ** 2 - 1
    if (C >= 0 || A === 0) return undefined
    t = (-B + Math.sqrt(B * B - 4 * A * C)) / (2 * A)
  } else if (outline === "diamond") {
    if (Math.abs(px) / rx + Math.abs(py) / ry >= 1) return undefined
    t = Number.POSITIVE_INFINITY
    for (const [sx, sy] of [[1, 1], [1, -1], [-1, 1], [-1, -1]] as const) {
      const rate = (sx * dx) / rx + (sy * dy) / ry
      if (rate <= EPS) continue
      t = Math.min(t, (1 - (sx * px) / rx - (sy * py) / ry) / rate)
    }
  } else {
    if (Math.abs(px) >= rx || Math.abs(py) >= ry) return undefined
    const tx = Math.abs(dx) <= EPS ? Number.POSITIVE_INFINITY : (Math.sign(dx) * rx - px) / dx
    const ty = Math.abs(dy) <= EPS ? Number.POSITIVE_INFINITY : (Math.sign(dy) * ry - py) / dy
    t = Math.min(tx, ty)
  }
  if (!Number.isFinite(t)) return undefined
  return { x: from.x + dx * t, y: from.y + dy * t }
}

/** Straight arrows between the same two boxes — a pair either way, or the
 *  same relation twice — are drawn a channel apart instead of on one shaft.
 *  Each keeps straight, on a line parallel to the centres', and its points
 *  are where that line leaves one box and meets the other — exactly, never
 *  rounded: the canvas and the image clip an end again toward its point, and
 *  a point a hundredth off an ellipse's rim leaves a sliver of a segment,
 *  pointing anywhere, for the head to follow. */
const offsetPairs = (straight: readonly { index: number; setting: Setting; arrow: BoardLineShape }[]): Map<number, BoardPoint[]> => {
  const groups = new Map<string, typeof straight[number][]>()
  for (const item of straight) {
    const { start, end } = item.setting
    if (start.box === undefined || end.box === undefined || start.box.id === end.box.id) continue
    const key = [start.box.id, end.box.id].sort().join("\u0000")
    groups.set(key, [...(groups.get(key) ?? []), item])
  }
  const out = new Map<number, BoardPoint[]>()
  for (const group of groups.values()) {
    if (group.length < 2) continue
    // One frame for the pair, from the box whose id sorts first.
    const first = group[0]!.setting
    const [low, high] = first.start.box!.id < first.end.box!.id ? [first.start, first.end] : [first.end, first.start]
    const dx = high.center.x - low.center.x
    const dy = high.center.y - low.center.y
    const length = Math.hypot(dx, dy)
    if (length <= EPS) continue
    const unit = { x: dx / length, y: dy / length }
    const normal = { x: -unit.y, y: unit.x }
    group.forEach((item, slot) => {
      const offset = (slot - (group.length - 1) / 2) * BOARD_ROUTE_CHANNEL_PX
      const shift = (p: BoardPoint) => ({ x: p.x + normal.x * offset, y: p.y + normal.y * offset })
      const leaveLow = exitPoint(low.box!, shift(low.center), unit)
      const leaveHigh = exitPoint(high.box!, shift(high.center), { x: -unit.x, y: -unit.y })
      if (leaveLow === undefined || leaveHigh === undefined) return
      const [from, to] = item.setting.start.box!.id === low.box!.id ? [leaveLow, leaveHigh] : [leaveHigh, leaveLow]
      out.set(item.index, [from, to])
    })
  }
  return out
}

/** The runs a route should not share with another: all but the legs into
 *  its ends, which the ports spread and the nudge sets apart anyway. */
const railsOf = (item: Working): Segment[] => segmentsOf(dropCollinear(item.found.full)).slice(1, -1)

const samePoints = (a: readonly BoardPoint[] | undefined, b: readonly BoardPoint[] | undefined): boolean => {
  if (a === undefined || b === undefined) return a === b
  return a.length === b.length && a.every((point, index) => point.x === b[index]!.x && point.y === b[index]!.y)
}

/**
 * Every auto-routed arrow on the board, routed again from the boxes alone,
 * so the result never depends on the routes the board held before (routing
 * a routed board changes nothing).
 *
 *  1. An arrow whose straight shaft clears every box stays straight.
 *  2. The others are routed in stack order, each around the boxes, pricing
 *     a crossing of any arrow drawn so far and a run along one.
 *  3. Each side's ports are spread along it, one per arrow, in the order
 *     that keeps them from crossing, and the arrows that moved are routed
 *     again from their new ports.
 *  4. Parallel runs closer than a channel are nudged a channel apart.
 *  5. Straight arrows between the same two boxes are offset from each other.
 *
 * The board comes back as the very same object when nothing moved.
 */
export const routeBoard = (board: BoardRecord, stats?: BoardRouteStats): BoardRecord => {
  const shapes = board.shapes
  const byId = new Map(shapes.map((shape) => [shape.id, shape]))
  const straight: { index: number; setting: Setting; arrow: BoardLineShape }[] = []
  const toRoute: { index: number; setting: Setting; arrow: Extract<BoardShape, { kind: "arrow" }> }[] = []
  const fixed: Segment[] = []
  const result = new Map<number, BoardPoint[] | undefined>()
  shapes.forEach((shape, index) => {
    if (!isLineKind(shape.kind)) return
    const line = shape as BoardLineShape
    if (line.kind !== "arrow" || line.route !== "auto") {
      fixed.push(...drawnSegments(line, byId))
      return
    }
    const setting = settingOf(line, shapes, byId)
    if (setting === undefined) { result.set(index, undefined); return }
    if (runsStraight(setting)) {
      straight.push({ index, setting, arrow: line })
      fixed.push(...segmentsOf([setting.start.center, setting.end.center]))
      result.set(index, undefined)
      return
    }
    toRoute.push({ index, setting, arrow: line })
  })

  const working: Working[] = []
  for (const item of toRoute) {
    const drawn = working.flatMap((other) => segmentsOf(other.found.full))
    const found = search(item.setting, { crossings: [...fixed, ...drawn], rails: [...fixed, ...working.flatMap(railsOf)], stats })
    if (found === undefined) { result.set(item.index, undefined); continue }
    working.push({ ...item, found })
  }

  const pairs = offsetPairs(straight)
  const moved = spreadPorts(working, straight, pairs)
  for (const item of working) {
    const ports = moved.get(item)
    if (ports === undefined) continue
    const others = working.filter((other) => other !== item)
    const found = search(item.setting, {
      crossings: [...fixed, ...others.flatMap((other) => segmentsOf(other.found.full))], rails: [...fixed, ...others.flatMap(railsOf)],
      startPort: ports.start ?? item.found.start, endPort: ports.end ?? item.found.end,
      stats,
    })
    if (found !== undefined) item.found = found
  }

  const boxes = shapes.flatMap((shape) => {
    if (isLineKind(shape.kind)) return []
    const rect = obstacleRect(shape)
    return rect === undefined ? [] : [{ ...rect, id: shape.id }]
  })
  nudge(working, fixed, boxes)
  // Branches returning from decisions to the same target can climb side by
  // side. Leave one label's width plus the ownership margin between their
  // corridors so its text reads as belonging to its own arrow.
  const labelledReturns = new Map<string, Working[]>()
  for (const item of working) {
    const target = item.setting.end.box?.id
    if (!item.arrow.text || item.setting.start.box?.outline !== "diamond" || target === undefined) continue
    labelledReturns.set(target, [...(labelledReturns.get(target) ?? []), item])
  }
  for (const returns of labelledReturns.values()) {
    if (returns.length < 2) continue
    const labelWidth = Math.max(...returns.flatMap((item) => wrapBoardText(item.arrow.text!, TEXT_SHAPE_MAX_WIDTH_PX)
      .map((line) => boardTextColumns(line) * BOARD_LABEL_CHAR_PX)))
    const neighbours = [...fixed, ...working.filter((item) => !returns.includes(item)).flatMap((item) => segmentsOf(item.found.full))]
    nudge(returns, neighbours, boxes, BOARD_LABEL_OWN_MARGIN_PX + labelWidth)
  }

  for (const item of working) result.set(item.index, waypointsOf(item.arrow, item.found))
  for (const [index, points] of pairs) result.set(index, points)

  const next = [...shapes]
  let changed = false
  for (const [index, routed] of result) {
    const shape = next[index]!
    if (shape.kind !== "arrow") continue
    const points = routed === undefined || routed.length === 0 ? undefined : routed
    if (samePoints(shape.points, points)) continue
    const { points: _standing, ...rest } = shape
    next[index] = points === undefined ? rest : { ...rest, points }
    changed = true
  }
  return changed ? { ...board, shapes: next } : board
}
