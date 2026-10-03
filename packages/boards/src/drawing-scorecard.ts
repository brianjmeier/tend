import { isBoundedShape, renderedArrowRoute, routeMidpoint, type BoardPoint, type BoardRecord, type BoardShape } from "./board-geometry"
import { boardArrowEnds, boardDrawingBounds, boardFitCamera, type BoardArrowEnds, type BoardLineShape, type BoardSheet } from "./board-fit"
import { BOARD_LABEL_OWN_MARGIN_PX, boardArrowLabel, boardShapeBounds, layoutBoardText, type BoardBounds } from "./board-layout"
import { routeBoard } from "./board-route"
import { BOARD_TEXT_LINE_OF, BOARD_TEXT_SIZE_PX, boardTextColumns, boxTextLines } from "./board-text"

export const DRAWING_SHEETS = {
  desk: { width: 1440, height: 1000 },
  ipadPortrait: { width: 1024, height: 1366 },
  phone: { width: 390, height: 844 },
} as const satisfies Record<string, BoardSheet>
export type DrawingSheetName = keyof typeof DRAWING_SHEETS

export type DrawingScore = {
  nodes: number
  edges: number
  crossings: number
  shared: number
  through: number
  diagonalPct: number
  leaders: number
  strays: number
  labelOverlaps: number
  extent: { w: number; h: number }
  labelPx: Record<DrawingSheetName, number>
  textFillPct: number
  misranks: number
  climbs: number
  clashes: number
  covers: number
}

type BoxShape = Extract<BoardShape, { kind: "rect" | "ellipse" | "diamond" | "file" | "html" | "mermaid" }>

export type DrawingMeasure = {
  ends: (shape: BoardLineShape, byId: ReadonlyMap<string, BoardShape>) => BoardArrowEnds | undefined
  paintedCorners: boolean
}

const PAINTED: DrawingMeasure = { ends: boardArrowEnds, paintedCorners: false }

const SHARED_WITHIN_PX = 3
const SHARED_OVERLAP_PX = 20
const ALIGNED_PX = 1
const THROUGH_INSET_PX = 2
const TEXT_FILL_GLYPH_PX = 6.5

const round1 = (n: number) => Math.round(n * 10) / 10

export const scorecardLayout = (board: BoardRecord): BoardRecord => routeBoard(layoutBoardText(board))

const isBox = (shape: BoardShape): shape is BoxShape => isBoundedShape(shape)

const orient = (p: BoardPoint, q: BoardPoint, r: BoardPoint) => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x)
const EPSILON = 1e-6
const properlyCross = (a: BoardPoint, b: BoardPoint, c: BoardPoint, d: BoardPoint): boolean => {
  const d1 = orient(a, b, c), d2 = orient(a, b, d), d3 = orient(c, d, a), d4 = orient(c, d, b)
  return ((d1 > EPSILON && d2 < -EPSILON) || (d1 < -EPSILON && d2 > EPSILON)) &&
    ((d3 > EPSILON && d4 < -EPSILON) || (d3 < -EPSILON && d4 > EPSILON))
}

const overlapLength = (a0: number, a1: number, b0: number, b1: number) =>
  Math.min(Math.max(a0, a1), Math.max(b0, b1)) - Math.max(Math.min(a0, a1), Math.min(b0, b1))

const offLine = (p: BoardPoint, a: BoardPoint, b: BoardPoint) =>
  Math.abs(orient(a, b, p)) / Math.hypot(b.x - a.x, b.y - a.y)

const distanceToSegment = (p: BoardPoint, a: BoardPoint, b: BoardPoint) => {
  const dx = b.x - a.x, dy = b.y - a.y
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy)))
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy))
}

const runTogether = (a: BoardPoint, b: BoardPoint, c: BoardPoint, d: BoardPoint): boolean => {
  const horizontal = (p: BoardPoint, q: BoardPoint) => Math.abs(p.y - q.y) < ALIGNED_PX
  const vertical = (p: BoardPoint, q: BoardPoint) => Math.abs(p.x - q.x) < ALIGNED_PX
  if (horizontal(a, b) && horizontal(c, d)) return Math.abs(a.y - c.y) < SHARED_WITHIN_PX && overlapLength(a.x, b.x, c.x, d.x) > SHARED_OVERLAP_PX
  if (vertical(a, b) && vertical(c, d)) return Math.abs(a.x - c.x) < SHARED_WITHIN_PX && overlapLength(a.y, b.y, c.y, d.y) > SHARED_OVERLAP_PX
  if (horizontal(a, b) || vertical(a, b) || horizontal(c, d) || vertical(c, d)) return false
  if (offLine(c, a, b) >= SHARED_WITHIN_PX || offLine(d, a, b) >= SHARED_WITHIN_PX) return false
  const length = Math.hypot(b.x - a.x, b.y - a.y)
  const along = (p: BoardPoint) => ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / length
  return overlapLength(0, length, along(c), along(d)) > SHARED_OVERLAP_PX
}

const clipsInside = (halfPlanes: readonly (readonly [number, number])[]): boolean => {
  let enter = 0, leave = 1
  for (const [p, q] of halfPlanes) {
    if (p === 0) { if (q <= 0) return false; continue }
    const t = q / p
    if (p < 0) enter = Math.max(enter, t)
    else leave = Math.min(leave, t)
    if (enter >= leave) return false
  }
  return leave - enter > EPSILON
}

const passesThrough = (a: BoardPoint, b: BoardPoint, box: BoxShape): boolean => {
  const bounds = boardShapeBounds(box)!
  const cx = (bounds.x0 + bounds.x1) / 2, cy = (bounds.y0 + bounds.y1) / 2
  const rx = (bounds.x1 - bounds.x0) / 2 - THROUGH_INSET_PX, ry = (bounds.y1 - bounds.y0) / 2 - THROUGH_INSET_PX
  if (rx <= 0 || ry <= 0) return false
  const dx = b.x - a.x, dy = b.y - a.y
  const ax = a.x - cx, ay = a.y - cy
  if (box.kind === "ellipse") {
    const A = (dx / rx) ** 2 + (dy / ry) ** 2
    const B = 2 * ((ax * dx) / (rx * rx) + (ay * dy) / (ry * ry))
    const C = (ax / rx) ** 2 + (ay / ry) ** 2 - 1
    const disc = B * B - 4 * A * C
    if (A === 0 || disc <= 0) return false
    const root = Math.sqrt(disc)
    return Math.min(1, (-B + root) / (2 * A)) - Math.max(0, (-B - root) / (2 * A)) > EPSILON
  }
  if (box.kind === "diamond") {
    return clipsInside(([[1, 1], [1, -1], [-1, 1], [-1, -1]] as const).map(([sx, sy]) =>
      [sx * dx / rx + sy * dy / ry, 1 - (sx * ax / rx + sy * ay / ry)] as const))
  }
  return clipsInside([[-dx, ax + rx], [dx, rx - ax], [-dy, ay + ry], [dy, ry - ay]])
}

const segmentsOf = (route: readonly BoardPoint[]) =>
  route.slice(1).map((to, index) => [route[index]!, to] as const).filter(([a, b]) => a.x !== b.x || a.y !== b.y)

const countRankDefects = (boxes: readonly BoxShape[], arrows: readonly BoardLineShape[]): { misranks: number; climbs: number } => {
  const ids = new Set(boxes.map((box) => box.id))
  const edges = arrows.flatMap((arrow) =>
    arrow.kind === "arrow" && typeof arrow.from === "string" && typeof arrow.to === "string" &&
    arrow.from !== arrow.to && ids.has(arrow.from) && ids.has(arrow.to) ? [{ from: arrow.from, to: arrow.to }] : [])
  const out = new Map<string, number[]>()
  edges.forEach((edge, index) => out.set(edge.from, [...(out.get(edge.from) ?? []), index]))
  const back = new Set<number>()
  const state = new Map<string, "open" | "done">()
  for (const root of boxes) {
    if (state.has(root.id)) continue
    const stack: { id: string; next: number }[] = [{ id: root.id, next: 0 }]
    state.set(root.id, "open")
    while (stack.length > 0) {
      const top = stack.at(-1)!
      const outgoing = out.get(top.id) ?? []
      if (top.next >= outgoing.length) { state.set(top.id, "done"); stack.pop(); continue }
      const index = outgoing[top.next++]!
      const to = edges[index]!.to
      if (state.get(to) === "open") back.add(index)
      else if (!state.has(to)) { state.set(to, "open"); stack.push({ id: to, next: 0 }) }
    }
  }
  const forward = edges.filter((_, index) => !back.has(index))
  const parent = new Map(boxes.map((box) => [box.id, box.id]))
  const find = (id: string): string => { let at = id; while (parent.get(at) !== at) at = parent.get(at)!; return at }
  for (const edge of edges) parent.set(find(edge.from), find(edge.to))
  const byId = new Map(boxes.map((box) => [box.id, boardShapeBounds(box)!]))
  const centre = (id: string) => { const b = byId.get(id)!; return { x: (b.x0 + b.x1) / 2, y: (b.y0 + b.y1) / 2 } }
  const shareBand = (from: string, to: string) => {
    const a = byId.get(from)!, b = byId.get(to)!
    return (a.x0 < b.x1 && b.x0 < a.x1) || (a.y0 < b.y1 && b.y0 < a.y1)
  }
  const hasIncoming = new Set(forward.map((edge) => edge.to))
  const members = new Map<string, string[]>()
  for (const edge of edges) for (const id of [edge.from, edge.to]) {
    const group = members.get(find(id)) ?? []
    if (!group.includes(id)) group.push(id)
    members.set(find(id), group)
  }
  let misranks = 0, climbs = 0
  for (const group of members.values()) {
    const inGroup = new Set(group)
    const within = forward.filter((edge) => inGroup.has(edge.from))
    const banded = within.filter((edge) => shareBand(edge.from, edge.to))
    const votes = new Map<string, { count: number; advance: number }>()
    for (const edge of banded.length > 0 ? banded : within) {
      const a = centre(edge.from), b = centre(edge.to)
      const dx = b.x - a.x, dy = b.y - a.y
      if (dx === 0 && dy === 0) continue
      const direction = Math.abs(dy) >= Math.abs(dx) ? (dy > 0 ? "+y" : "-y") : (dx > 0 ? "+x" : "-x")
      const vote = votes.get(direction) ?? { count: 0, advance: 0 }
      votes.set(direction, { count: vote.count + 1, advance: vote.advance + Math.max(Math.abs(dx), Math.abs(dy)) })
    }
    const reading = (["+y", "+x", "-y", "-x"] as const).reduce<string | undefined>((best, direction) => {
      const vote = votes.get(direction)
      if (vote === undefined) return best
      const held = best === undefined ? undefined : votes.get(best)!
      return held === undefined || vote.count > held.count || (vote.count === held.count && vote.advance > held.advance) ? direction : best
    }, undefined)
    if (reading === undefined) continue
    const alongY = reading.endsWith("y")
    const sign = reading.startsWith("+") ? 1 : -1
    const span = (id: string): [number, number] => {
      const b = byId.get(id)!
      const [lo, hi] = alongY ? [b.y0, b.y1] : [b.x0, b.x1]
      return sign > 0 ? [lo, hi] : [-hi, -lo]
    }
    const front = group.reduce((best, id) => (span(id)[0] < span(best)[0] ? id : best))
    const firstRankEnds = span(front)[1]
    misranks += group.filter((id) => !hasIncoming.has(id) && span(id)[0] >= firstRankEnds).length
    climbs += within.filter((edge) => span(edge.to)[1] <= span(edge.from)[0]).length
  }
  return { misranks, climbs }
}

const countCovers = (shapes: readonly BoardShape[]): number => {
  const footprints = shapes.flatMap((shape) => {
    if (shape.kind === "arrow" || shape.kind === "line") return []
    const bounds = boardDrawingBounds([shape])
    return bounds === undefined ? [] : [{ shape, bounds }]
  })
  let covers = 0
  footprints.forEach(({ shape, bounds: b }, index) => {
    if (shape.kind === "path") return
    for (const { bounds: e } of footprints.slice(0, index)) {
      const overlaps = b.x < e.x + e.w && e.x < b.x + b.w && b.y < e.y + e.h && e.y < b.y + b.h
      const inside = b.x >= e.x && b.y >= e.y && b.x + b.w <= e.x + e.w && b.y + b.h <= e.y + e.h
      if (overlaps && !inside) covers += 1
    }
  })
  return covers
}

export const scoreDrawing = (board: BoardRecord, measure: DrawingMeasure = PAINTED): DrawingScore => {
  const byId = new Map(board.shapes.map((shape) => [shape.id, shape]))
  const boxes = board.shapes.filter(isBox)
  const lines = board.shapes.filter((shape): shape is BoardLineShape => shape.kind === "arrow" || shape.kind === "line")
  const drawn = lines.flatMap((shape) => {
    const ends = measure.ends(shape, byId)
    if (ends === undefined) return []
    const painted = renderedArrowRoute(shape, ends.from, ends.to)
    const geometry = !measure.paintedCorners && shape.kind === "arrow" && shape.points !== undefined && shape.points.length > 0
      ? [ends.from, ...shape.points, ends.to]
      : painted
    return [{ shape, ends, painted, segments: segmentsOf(geometry) }]
  })
  const nearest = (point: BoardPoint, segments: readonly (readonly [BoardPoint, BoardPoint])[]) =>
    Math.min(Infinity, ...segments.map(([a, b]) => distanceToSegment(point, a, b)))

  let crossings = 0, shared = 0, through = 0, diagonal = 0, segments = 0, leaders = 0, strays = 0, labelOverlaps = 0, clashes = 0
  const labels: BoardBounds[] = []
  drawn.forEach(({ shape, ends, painted, segments: own }, index) => {
    for (const [a, b] of own) {
      segments += 1
      if (Math.abs(b.x - a.x) > ALIGNED_PX && Math.abs(b.y - a.y) > ALIGNED_PX) diagonal += 1
      if (boxes.some((box) => box.id !== shape.from && box.id !== shape.to && passesThrough(a, b, box))) through += 1
    }
    if (typeof shape.to === "string" && drawn.some((other, at) => at !== index && other.shape.from === shape.to &&
      Math.hypot(other.ends.from.x - ends.to.x, other.ends.from.y - ends.to.y) < SHARED_WITHIN_PX)) clashes += 1
    for (const other of drawn.slice(index + 1)) {
      for (const [a, b] of own) for (const [c, d] of other.segments) {
        if (properlyCross(a, b, c, d)) crossings += 1
        if (runTogether(a, b, c, d)) shared += 1
      }
    }
    if (shape.text) {
      const label = boardArrowLabel(shape, routeMidpoint(painted), board.shapes)
      if (label.leader !== undefined) leaders += 1
      const onOwn = nearest(label, own)
      if (drawn.some((other, at) => at !== index && nearest(label, other.segments) <= onOwn + BOARD_LABEL_OWN_MARGIN_PX)) strays += 1
      const bounds = { x0: label.x - label.width / 2, x1: label.x + label.width / 2, y0: label.y - label.height / 2, y1: label.y + label.height / 2 }
      if (labels.some((other) => bounds.x0 < other.x1 && other.x0 < bounds.x1 && bounds.y0 < other.y1 && other.y0 < bounds.y1)) labelOverlaps += 1
      labels.push(bounds)
    }
  })

  const spans = boxes.map((box) => boardShapeBounds(box)!)
  const extent = spans.length === 0 ? { w: 0, h: 0 } : {
    w: Math.max(...spans.map((b) => b.x1)) - Math.min(...spans.map((b) => b.x0)),
    h: Math.max(...spans.map((b) => b.y1)) - Math.min(...spans.map((b) => b.y0)),
  }
  const labelPx = Object.fromEntries((Object.keys(DRAWING_SHEETS) as DrawingSheetName[]).map((sheet) =>
    [sheet, round1(BOARD_TEXT_SIZE_PX.s * boardFitCamera(board.shapes, DRAWING_SHEETS[sheet]).scale)])) as Record<DrawingSheetName, number>

  const lineHeight = BOARD_TEXT_LINE_OF(BOARD_TEXT_SIZE_PX.s)
  const ink = boxes.reduce((sum, box) => box.kind === "file" || box.kind === "html" || box.kind === "mermaid" || !box.text ? sum
    : sum + boxTextLines(box).reduce((width, line) => width + boardTextColumns(line) * TEXT_FILL_GLYPH_PX, 0) * lineHeight, 0)
  const area = boxes.reduce((sum, box) => sum + Math.abs(box.w * box.h), 0)

  return {
    nodes: boxes.length,
    edges: drawn.length,
    crossings,
    shared,
    through,
    diagonalPct: segments === 0 ? 0 : Math.round((100 * diagonal) / segments),
    leaders,
    strays,
    labelOverlaps,
    extent,
    labelPx,
    textFillPct: area === 0 ? 0 : round1((100 * ink) / area),
    ...countRankDefects(boxes, lines),
    clashes,
    covers: countCovers(board.shapes),
  }
}
