import { boardArrowEnds, boardArrowRoute, isBoundedShape, isBoxKind, routeLength, segmentEntersRect, segmentsCross, type BoardLineShape, type BoardPoint, type BoardRecord, type BoardShape } from "./board-geometry"
import { boardLineDrawing } from "./board-line-ends"
import { BOARD_LABEL_CHAR_PX, BOARD_TEXT_LINE_OF, BOARD_TEXT_SIZE_PX, TEXT_SHAPE_MAX_WIDTH_PX, boardTextColumns, textShapeLines, wrapBoardText } from "./board-text"

export type BoardBounds = { x0: number; y0: number; x1: number; y1: number }
export const BOARD_TEXT_GAP = 6
const MAX_AUTO_TEXT_WIDTH = 1280

export const boardShapeBounds = (shape: BoardShape): BoardBounds | undefined => {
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

export const boardShapeBox = (shape: BoardShape): { x: number; y: number; w: number; h: number } | undefined => {
  const bounds = boardShapeBounds(shape)
  return bounds === undefined ? undefined : { x: bounds.x0, y: bounds.y0, w: bounds.x1 - bounds.x0, h: bounds.y1 - bounds.y0 }
}

/** Whether `inner` lies wholly inside `outer`: a shape inside a box is that box's contents, as `overlapsOf` reads it. */
export const boardBoundsHold = (outer: BoardBounds, inner: BoardBounds): boolean =>
  outer.x0 <= inner.x0 && outer.y0 <= inner.y0 && outer.x1 >= inner.x1 && outer.y1 >= inner.y1

const overlaps = (a: BoardBounds, b: BoardBounds): boolean =>
  a.x0 < b.x1 + BOARD_TEXT_GAP && a.x1 > b.x0 - BOARD_TEXT_GAP &&
  a.y0 < b.y1 + BOARD_TEXT_GAP && a.y1 > b.y0 - BOARD_TEXT_GAP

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
    clear(candidate: BoardBounds, ignoring: ReadonlySet<BoardBounds> = new Set()): boolean {
      const overlapping = blocks(candidate)
      const blocking = (other: BoardBounds) => !ignoring.has(other) && overlapping(other)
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
  const obstacles = createBoundsIndex()
  const boxes: BoardBounds[] = []
  for (const shape of board.shapes) {
    if (shape.kind === "text") continue
    const bounds = boardShapeBounds(shape)
    if (bounds === undefined) continue
    obstacles.add(bounds)
    if (isBoxKind(shape.kind)) boxes.push(bounds)
  }
  let changed = false
  const shapes = board.shapes.map((shape): BoardShape => {
    if (shape.kind !== "text") return shape
    const original = boardShapeBounds(shape)
    if (original === undefined) return shape
    const holding = new Set(boxes.filter((box) => boardBoundsHold(box, original)))
    const clear = (candidate: BoardBounds) => obstacles.clear(candidate, holding)
    let next = shape
    if (!clear(original)) {
      if (shape.wrapWidth === undefined) {
        for (let width = TEXT_SHAPE_MAX_WIDTH_PX * 2; width <= MAX_AUTO_TEXT_WIDTH; width *= 2) {
          const candidate = { ...shape, wrapWidth: width }
          if (clear(boardShapeBounds(candidate)!)) { next = candidate; break }
        }
      }
      if (next === shape) {
        const width = original.x1 - original.x0, halfHeight = (original.y1 - original.y0) / 2
        const candidates = obstacles.all.flatMap((other) => [
          { x: shape.x, y: other.y1 + BOARD_TEXT_GAP + halfHeight },
          { x: shape.x, y: other.y0 - BOARD_TEXT_GAP - halfHeight },
          { x: other.x1 + BOARD_TEXT_GAP, y: shape.y },
          { x: other.x0 - BOARD_TEXT_GAP - width, y: shape.y },
        ].map((at) => ({ ...at, distance: Math.hypot(at.x - shape.x, at.y - shape.y) })))
        candidates.sort((a, b) => a.distance - b.distance)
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


export type BoardArrowLabel = {
  x: number
  y: number
  width: number
  height: number
  lines: string[]
  leader: { from: BoardPoint; to: BoardPoint } | undefined
}

const LABEL_CLEAR_PX = 4
const LABEL_APART_PX = 12
export const BOARD_LABEL_OWN_MARGIN_PX = 20
const LABEL_ALONG = [0.5, 0.35, 0.65] as const
const LABEL_STEP_PX = 6
const LABEL_REACH_PX = 96
const LABEL_BESIDE_PX = 3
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

const segmentToBounds = (a: BoardPoint, b: BoardPoint, r: BoardBounds): number => {
  if (insideBounds(a, r) || insideBounds(b, r)) return 0
  const corners = [{ x: r.x0, y: r.y0 }, { x: r.x1, y: r.y0 }, { x: r.x1, y: r.y1 }, { x: r.x0, y: r.y1 }]
  for (let index = 0; index < 4; index += 1) {
    if (segmentsCross(a, b, corners[index]!, corners[(index + 1) % 4]!)) return 0
  }
  const clamp = (p: BoardPoint) => Math.hypot(p.x - Math.max(r.x0, Math.min(r.x1, p.x)), p.y - Math.max(r.y0, Math.min(r.y1, p.y)))
  return Math.min(clamp(a), clamp(b), ...corners.map((corner) => segmentDistance(corner, a, b)))
}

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

type LabelObstacle = { bounds: BoardBounds; outline: "rect" | "ellipse" | "diamond" }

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

type Shaft = BoardBounds & { id: string; a: BoardPoint; b: BoardPoint }

type LabelScene = {
  boxes: readonly LabelObstacle[]
  shafts: readonly Shaft[]
  rawShafts: readonly Shaft[]
  placed: Map<string, BoardBounds>
}

type Placing = { arrow: BoardLineShape; route: readonly BoardPoint[]; leavesDiamond: boolean }
type Placed = BoardArrowLabel & { onShaft: boolean }

const boundsOfLabel = (label: { x: number; y: number; width: number; height: number }): BoardBounds =>
  ({ x0: label.x - label.width / 2, y0: label.y - label.height / 2, x1: label.x + label.width / 2, y1: label.y + label.height / 2 })

const labelsMeet = (a: BoardBounds, b: BoardBounds): boolean =>
  a.x0 < b.x1 + LABEL_APART_PX && b.x0 < a.x1 + LABEL_APART_PX && a.y0 < b.y1 + LABEL_APART_PX && b.y0 < a.y1 + LABEL_APART_PX

const placeLabel = ({ arrow, route, leavesDiamond }: Placing, scene: LabelScene, onShaftOnly = false, ignoring?: ReadonlySet<string>): Placed | undefined => {
  const { lines, width, height } = labelSize(arrow)
  const boundsAt = (c: BoardPoint): BoardBounds => boundsOfLabel({ x: c.x, y: c.y, width, height })
  const others = (arrow.labelBeside === true ? [...scene.shafts, ...scene.rawShafts] : scene.shafts)
    .filter((shaft) => shaft.id !== arrow.id)
  const boxGap = (s: BoardBounds, r: BoardBounds) => Math.hypot(Math.max(0, s.x0 - r.x1, r.x0 - s.x1), Math.max(0, s.y0 - r.y1, r.y0 - s.y1))
  const own = segmentsOf(route)
  const ownRaw = scene.rawShafts.filter((shaft) => shaft.id === arrow.id)
  const nearest = (p: BoardPoint, segments: readonly Segment[]) => Math.min(Infinity, ...segments.map(([a, b]) => segmentDistance(p, a, b)))
  const placed = [...scene.placed].flatMap(([id, bounds]) => (id === arrow.id || ignoring?.has(id) ? [] : [bounds]))

  const length = routeLength(route)
  const ends = length > Math.max(width, height) ? [route[0], route.at(-1)].filter((end): end is BoardPoint => end !== undefined) : []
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
    const extents = [...scene.boxes.map(box => box.bounds), ...scene.shafts, ...scene.rawShafts, ...scene.placed.values()]
    const x = Math.max(route[0]?.x ?? 0, ...extents.map(bounds => bounds.x1)) + width / 2 + LABEL_CLEAR_PX + 1
    const y = Math.max(route[0]?.y ?? 0, ...extents.map(bounds => bounds.y1)) + height / 2 + LABEL_CLEAR_PX + 1
    const c = { x, y }
    const from = alongRoute(route, length / 2).at
    return { ...at(c, { from, to: leaderTo(from, c) }), onShaft: false }
  }
  return { ...at(alongRoute(route, length / 2).at, undefined), onShaft: false }
}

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

let lastPlaced: { shapes: readonly BoardShape[]; labels: Map<string, Placed>; scene: LabelScene } | undefined

const sameShapes = (a: readonly BoardShape[], b: readonly BoardShape[]) =>
  a === b || (a.length === b.length && a.every((shape, index) => shape === b[index]))

const placedOn = (shapes: readonly BoardShape[]) => {
  if (lastPlaced === undefined || !sameShapes(lastPlaced.shapes, shapes)) lastPlaced = { shapes: [...shapes], ...placeLabels(shapes) }
  return lastPlaced
}

const publicLabels = new WeakMap<Placed, BoardArrowLabel>()
const publicLabel = (placed: Placed): BoardArrowLabel => {
  let label = publicLabels.get(placed)
  if (label === undefined) {
    const { onShaft: _onShaft, ...shown } = placed
    publicLabels.set(placed, (label = shown))
  }
  return label
}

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
