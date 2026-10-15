import { boardBoxShape, boardLineShape } from "../../../boards/src/board-geometry"

import {
  BOARD_MAX_PATH_POINTS,
  isBoxKind,
  isLineKind,
  renderedArrowRoute,
  routeMidpoint,
  smoothBoardPoints,
  type BoardAnchor,
  type BoardPoint,
  type BoardShape,
} from "../../../boards/src/board-geometry"
import { boardArrowLabel, boardShapeBounds, type BoardBounds } from "../../../boards/src/board-layout"
import type { BoardOp } from "../../../tend/src/index"
import { idWithPrefix } from "./board-commands"
import { withGroups } from "./groups"
import { screenToBoard } from "./screen-pixels"
import { snapBounds, snapPoint, type SnapGuide, type SnapTarget } from "./snap"
export { screenToBoard } from "./screen-pixels"

export type Tool =
  | "select"
  | "hand"
  | "rect"
  | "diamond"
  | "ellipse"
  | "arrow"
  | "line"
  | "path"
  | "smart"
  | "text"
  | "eraser"
  | "comment"

export const TOOLS: readonly Tool[] = [
  "select",
  "hand",
  "smart",
  "rect",
  "diamond",
  "ellipse",
  "arrow",
  "line",
  "path",
  "text",
  "eraser",
  "comment",
]

export const TOOL_KEYS: Record<Tool, readonly string[]> = {
  select: ["v", "1"],
  hand: ["h"],
  rect: ["r", "2"],
  diamond: ["d", "3"],
  ellipse: ["o", "4"],
  arrow: ["a", "5"],
  line: ["l", "6"],
  path: ["p", "7"],
  smart: ["s", "9"],
  text: ["t", "8"],
  eraser: ["e"],
  comment: ["n"],
}

export const DEFAULT_BOX = { w: 160, h: 60 } as const
export const CLICK_SLOP = 3
export const PATH_MIN_STEP = 2
export type Pointer = "mouse" | "touch" | "pen"
export const pointerOf = (type: string | undefined): Pointer => (type === "pen" ? "pen" : type === "touch" ? "touch" : "mouse")
export const REACH_PX: Readonly<Record<Pointer, number>> = { mouse: 6, touch: 12, pen: 12 }
export const slopAt = (scale: number): number => screenToBoard(CLICK_SLOP, scale)
export const END_SLOP_PX: Readonly<Record<Pointer, number>> = { mouse: CLICK_SLOP, touch: 10, pen: 10 }
export const reachFor = (pointer: Pointer, scale: number): number => screenToBoard(REACH_PX[pointer], scale)
export const DUPLICATE_OFFSET = { x: 10, y: 10 } as const
export type Corner = "nw" | "ne" | "sw" | "se"

export type Box = { x: number; y: number; w: number; h: number }
type BoxShape = Extract<BoardShape, { kind: "rect" | "ellipse" | "diamond" }>
type FramedShape = BoxShape | Extract<BoardShape, { kind: "html" | "mermaid" }>
type LineShape = Extract<BoardShape, { kind: "arrow" | "line" }>
export type Ends = { from: BoardPoint; to: BoardPoint }

export const isBox = (shape: BoardShape): shape is BoxShape => isBoxKind(shape.kind)
export const isResizable = (shape: BoardShape): shape is FramedShape => isBox(shape) || shape.kind === "html" || shape.kind === "mermaid"
export const isFramed = isResizable
export const isLine = (shape: BoardShape): shape is LineShape => isLineKind(shape.kind)

export const newShapeId = (mint: () => string): string => idWithPrefix("s", mint)


export const normalizeBox = (from: BoardPoint, to: BoardPoint): Box => ({
  x: Math.min(from.x, to.x),
  y: Math.min(from.y, to.y),
  w: Math.abs(to.x - from.x),
  h: Math.abs(to.y - from.y),
})

export const squareBox = (from: BoardPoint, to: BoardPoint): Box => {
  const side = Math.max(Math.abs(to.x - from.x), Math.abs(to.y - from.y))
  const x = to.x >= from.x ? from.x : from.x - side
  const y = to.y >= from.y ? from.y : from.y - side
  return { x, y, w: side, h: side }
}

export const snapAngle = (from: BoardPoint, to: BoardPoint): BoardPoint => {
  const dx = to.x - from.x
  const dy = to.y - from.y
  const length = Math.hypot(dx, dy)
  if (length === 0) return to
  const angle = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4)
  return { x: from.x + Math.cos(angle) * length, y: from.y + Math.sin(angle) * length }
}

const distance = (a: BoardPoint, b: BoardPoint): number => Math.hypot(a.x - b.x, a.y - b.y)

const distanceToSegment = (p: BoardPoint, a: BoardPoint, b: BoardPoint): number => {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const length = dx * dx + dy * dy
  if (length === 0) return distance(p, a)
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / length))
  return distance(p, { x: a.x + t * dx, y: a.y + t * dy })
}

export const insideBox = (shape: BoxShape, point: BoardPoint): boolean => {
  const rx = shape.w / 2
  const ry = shape.h / 2
  if (shape.kind === "rect") {
    return point.x >= shape.x && point.x <= shape.x + shape.w && point.y >= shape.y && point.y <= shape.y + shape.h
  }
  if (rx <= 0 || ry <= 0) return false
  const nx = (point.x - (shape.x + rx)) / rx
  const ny = (point.y - (shape.y + ry)) / ry
  return shape.kind === "ellipse" ? nx * nx + ny * ny <= 1 : Math.abs(nx) + Math.abs(ny) <= 1
}

const insideBounds = (bounds: BoardBounds, point: BoardPoint, margin: number): boolean =>
  point.x >= bounds.x0 - margin && point.x <= bounds.x1 + margin &&
  point.y >= bounds.y0 - margin && point.y <= bounds.y1 + margin

const connectorLabelBounds = (shape: LineShape, route: readonly BoardPoint[], shapes: readonly BoardShape[]): BoardBounds | undefined => {
  if (!shape.text?.trim()) return undefined
  const label = boardArrowLabel(shape, routeMidpoint(route), shapes)
  return { x0: label.x - label.width / 2, y0: label.y - label.height / 2, x1: label.x + label.width / 2, y1: label.y + label.height / 2 }
}

export const hitShape = (
  shapes: readonly BoardShape[],
  point: BoardPoint,
  ends: (line: LineShape) => Ends | undefined,
  reach = REACH_PX.mouse,
): BoardShape | undefined => {
  const textReach = reach / 2
  for (let index = shapes.length - 1; index >= 0; index -= 1) {
    const shape = shapes[index]!
    switch (shape.kind) {
      case "rect":
      case "ellipse":
      case "diamond":
        if (insideBox(shape, point)) return shape
        break
      case "html":
      case "file":
      case "mermaid":
        if (point.x >= shape.x && point.x <= shape.x + shape.w && point.y >= shape.y && point.y <= shape.y + shape.h) return shape
        break
      case "text": {
        const bounds = boardShapeBounds(shape)
        if (bounds !== undefined && insideBounds(bounds, point, textReach)) return shape
        break
      }
      case "arrow":
      case "line": {
        const line = ends(shape)
        if (line === undefined) break
        const route = renderedArrowRoute(shape, line.from, line.to)
        const label = connectorLabelBounds(shape, route, shapes)
        if (label !== undefined && insideBounds(label, point, textReach)) return shape
        for (let at = 1; at < route.length; at += 1) {
          if (distanceToSegment(point, route[at - 1]!, route[at]!) <= reach) return shape
        }
        break
      }
      case "path":
        for (let at = 1; at < shape.points.length; at += 1) {
          if (distanceToSegment(point, shape.points[at - 1]!, shape.points[at]!) <= reach) return shape
        }
        if (shape.points.length === 1 && distance(point, shape.points[0]!) <= reach) return shape
        break
    }
  }
  return undefined
}

export const simplifyPath = (points: readonly BoardPoint[]): BoardPoint[] => {
  const kept: BoardPoint[] = []
  for (const point of points) {
    const last = kept[kept.length - 1]
    if (last === undefined || distance(last, point) >= PATH_MIN_STEP) kept.push(point)
  }
  if (kept.length <= BOARD_MAX_PATH_POINTS) return kept
  const step = (kept.length - 1) / (BOARD_MAX_PATH_POINTS - 1)
  return Array.from({ length: BOARD_MAX_PATH_POINTS }, (_, index) => kept[Math.round(index * step)]!)
}

const arrowStroke = (points: readonly BoardPoint[], id: string): LineShape | undefined => {
  if (points.length < 5) return undefined
  const from = points[0]!
  for (let tipIndex = 1; tipIndex <= points.length - 4; tipIndex += 1) {
    const to = points[tipIndex]!
    const shaftPoints = points.slice(0, tipIndex + 1)
    const traveled = shaftPoints.slice(1).reduce(
      (total, point, index) => total + distance(shaftPoints[index]!, point),
      0,
    )
    const direct = distance(from, to)
    if (traveled < 30 || direct < 20) continue
    const reach = Math.max(4, Math.min(12, traveled * 0.06))
    const tangentSpan = Math.max(12, Math.min(40, traveled * 0.2))
    let tangentIndex = tipIndex - 1
    while (tangentIndex > 0 && distance(shaftPoints[tangentIndex]!, to) < tangentSpan) tangentIndex -= 1
    const tangentFrom = shaftPoints[tangentIndex]!
    const tangent = distance(tangentFrom, to)
    if (tangent === 0) continue
    const ux = (to.x - tangentFrom.x) / tangent
    const uy = (to.y - tangentFrom.y) / tangent
    const minWing = Math.max(8, Math.min(20, traveled * 0.08))
    const maxWing = traveled * 0.45
    let firstSide = 0
    let returned = false
    let oppositeWing = false
    for (const point of points.slice(tipIndex + 1)) {
      const dx = point.x - to.x
      const dy = point.y - to.y
      const length = Math.hypot(dx, dy)
      if (length <= reach && firstSide !== 0) {
        returned = true
        continue
      }
      const behind = -(dx * ux + dy * uy)
      const across = ux * dy - uy * dx
      if (length < minWing || length > maxWing || behind <= reach || Math.abs(across) <= reach) continue
      const side = Math.sign(across)
      if (firstSide === 0) firstSide = side
      else if (returned && side !== firstSide) oppositeWing = true
    }
    if (oppositeWing) {
      const straightReach = Math.max(4, direct * 0.06)
      const straight = traveled <= direct * 1.15
        && shaftPoints.every((point) => distanceToSegment(point, from, to) <= straightReach)
      return {
        id,
        kind: "arrow",
        from,
        to,
        ...(straight ? {} : { points: shaftPoints.slice(1, -1) }),
      }
    }
  }
  return undefined
}

const bendCount = (points: readonly BoardPoint[]): number => {
  let bends = 0
  for (let index = 1; index < points.length - 1; index += 1) {
    const before = points[index - 1]!
    const at = points[index]!
    const after = points[index + 1]!
    const into = { x: at.x - before.x, y: at.y - before.y }
    const out = { x: after.x - at.x, y: after.y - at.y }
    const scale = Math.hypot(into.x, into.y) * Math.hypot(out.x, out.y)
    if (scale === 0) continue
    const cosine = Math.max(-1, Math.min(1, (into.x * out.x + into.y * out.y) / scale))
    if (Math.acos(cosine) >= Math.PI / 6) bends += 1
  }
  return bends
}

const smoothCurve = (points: readonly BoardPoint[]): BoardPoint[] | undefined => {
  if (points.length < 6 || bendCount(points) < 3) return undefined
  const traveled = points.slice(1).reduce((total, point, index) => total + distance(points[index]!, point), 0)
  const from = points[0]!
  const to = points[points.length - 1]!
  if (traveled < 40 || distance(from, to) <= Math.max(12, traveled * 0.1)) return undefined
  return smoothBoardPoints(points)
}

const straightStroke = (points: readonly BoardPoint[], id: string): LineShape | undefined => {
  const from = points[0]
  const to = points[points.length - 1]
  if (from === undefined || to === undefined) return undefined
  const direct = distance(from, to)
  if (direct < 20) return undefined
  const traveled = points.slice(1).reduce((total, point, index) => total + distance(points[index]!, point), 0)
  const reach = Math.max(4, direct * 0.06)
  if (traveled > direct * 1.12 || points.some((point) => distanceToSegment(point, from, to) > reach)) return undefined
  return { id, kind: "line", from, to }
}

const closedStrokeBox = (points: readonly BoardPoint[]): Box | undefined => {
  const from = points[0]
  const to = points[points.length - 1]
  if (from === undefined || to === undefined || points.length < 6) return undefined
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const point of points) {
    minX = Math.min(minX, point.x)
    minY = Math.min(minY, point.y)
    maxX = Math.max(maxX, point.x)
    maxY = Math.max(maxY, point.y)
  }
  const box = { x: minX, y: minY, w: maxX - minX, h: maxY - minY }
  const diagonal = Math.hypot(box.w, box.h)
  if (box.w < 20 || box.h < 20 || distance(from, to) > Math.max(12, diagonal * 0.2)) return undefined
  return box
}

const ellipseError = (points: readonly BoardPoint[], box: Box): number => {
  const rx = box.w / 2
  const ry = box.h / 2
  const cx = box.x + rx
  const cy = box.y + ry
  return (
    points.reduce(
      (sum, point) => sum + Math.abs(Math.hypot((point.x - cx) / rx, (point.y - cy) / ry) - 1),
      0,
    ) / points.length
  )
}

const rectangleError = (points: readonly BoardPoint[], box: Box): number =>
  points.reduce((sum, point) => {
    const x = (point.x - box.x) / box.w
    const y = (point.y - box.y) / box.h
    return sum + Math.min(x, 1 - x, y, 1 - y)
  }, 0) / points.length

const diamondError = (points: readonly BoardPoint[], box: Box): number => {
  const rx = box.w / 2
  const ry = box.h / 2
  const cx = box.x + rx
  const cy = box.y + ry
  return (
    points.reduce(
      (sum, point) =>
        sum + Math.abs(Math.abs((point.x - cx) / rx) + Math.abs((point.y - cy) / ry) - 1),
      0,
    ) / points.length
  )
}

const closedShape = (
  points: readonly BoardPoint[],
  box: Box,
  id: string,
): Extract<BoardShape, { kind: "rect" | "ellipse" | "diamond" }> | undefined => {
  const candidates = [
    { kind: "rect" as const, error: rectangleError(points, box), limit: 0.12 },
    { kind: "ellipse" as const, error: ellipseError(points, box), limit: 0.18 },
    { kind: "diamond" as const, error: diamondError(points, box), limit: 0.18 },
  ].filter((candidate) => candidate.error <= candidate.limit)
  const best = candidates.sort((a, b) => a.error - b.error)[0]
  return best === undefined ? undefined : boardBoxShape({ id, kind: best.kind, ...box })
}

export const recognizeSmartStroke = (points: readonly BoardPoint[], id: string): BoardShape => {
  const arrow = arrowStroke(points, id)
  if (arrow !== undefined) return arrow
  const line = straightStroke(points, id)
  if (line !== undefined) return line
  const box = closedStrokeBox(points)
  const shape = box === undefined ? undefined : closedShape(points, box, id)
  if (shape !== undefined) return shape
  const curve = smoothCurve(points)
  return { id, kind: "path", points: curve ?? [...points] }
}

export const cornersOf = (box: Box): Record<Corner, BoardPoint> => ({
  nw: { x: box.x, y: box.y },
  ne: { x: box.x + box.w, y: box.y },
  sw: { x: box.x, y: box.y + box.h },
  se: { x: box.x + box.w, y: box.y + box.h },
})

const OPPOSITE: Readonly<Record<Corner, Corner>> = { nw: "se", ne: "sw", sw: "ne", se: "nw" }

const GROWS: Readonly<Record<Corner, BoardPoint>> = { nw: { x: -1, y: -1 }, ne: { x: 1, y: -1 }, sw: { x: -1, y: 1 }, se: { x: 1, y: 1 } }

export const resizeBox = (box: Box, corner: Corner, to: BoardPoint): Box => {
  const corners = cornersOf(box)
  return normalizeBox(corners[OPPOSITE[corner]], to)
}

export const keepAspect = (box: Box, corner: Corner, to: BoardPoint): Box => {
  const anchor = cornersOf(box)[OPPOSITE[corner]]
  if (box.w === 0 || box.h === 0) return normalizeBox(anchor, to)
  const dx = to.x - anchor.x
  const dy = to.y - anchor.y
  const ratio = box.w / box.h
  const byX = Math.abs(Math.abs(dx) - box.w) / box.w >= Math.abs(Math.abs(dy) - box.h) / box.h
  const w = byX ? Math.abs(dx) : Math.abs(dy) * ratio
  const h = byX ? Math.abs(dx) / ratio : Math.abs(dy)
  const sx = dx === 0 ? GROWS[corner].x : Math.sign(dx)
  const sy = dy === 0 ? GROWS[corner].y : Math.sign(dy)
  return { x: sx > 0 ? anchor.x : anchor.x - w, y: sy > 0 ? anchor.y : anchor.y - h, w, h }
}

const ownPoints = (
  shape: Extract<BoardShape, { kind: "arrow" }>,
): readonly BoardPoint[] | undefined => (shape.route === "auto" ? undefined : shape.points)

export const moveOp = (shape: BoardShape, dx: number, dy: number): BoardOp | undefined => {
  if (dx === 0 && dy === 0) return undefined
  const shift = (anchor: BoardAnchor): BoardAnchor =>
    typeof anchor === "string" ? anchor : { x: anchor.x + dx, y: anchor.y + dy }
  switch (shape.kind) {
    case "rect":
    case "ellipse":
    case "diamond":
    case "text":
    case "html":
    case "file":
    case "mermaid":
      return { op: "set", id: shape.id, fields: { x: shape.x + dx, y: shape.y + dy } }
    case "path":
      return {
        op: "set",
        id: shape.id,
        fields: { points: shape.points.map((point) => ({ x: point.x + dx, y: point.y + dy })) },
      }
    case "arrow": {
      if (typeof shape.from === "string" && typeof shape.to === "string" && ownPoints(shape) === undefined) return undefined
      return {
        op: "set",
        id: shape.id,
        fields: {
          from: shift(shape.from),
          to: shift(shape.to),
          ...(shape.points === undefined
            ? {}
            : { points: shape.points.map((point) => ({ x: point.x + dx, y: point.y + dy })) }),
        },
      }
    }
    case "line": {
      if (typeof shape.from === "string" && typeof shape.to === "string") return undefined
      return { op: "set", id: shape.id, fields: { from: shift(shape.from), to: shift(shape.to) } }
    }
  }
}

export const movedShape = (shape: BoardShape, dx: number, dy: number): BoardShape => {
  const op = moveOp(shape, dx, dy)
  return op === undefined || op.op !== "set" ? shape : ({ ...shape, ...op.fields } as BoardShape)
}

const followsMovedBox = (shape: BoardShape, ids: ReadonlySet<string>): boolean =>
  shape.kind === "arrow" && shape.route === "hand" && shape.points !== undefined &&
  typeof shape.from === "string" && shape.from === shape.to && ids.has(shape.from)

export const nudgeOps = (shapes: readonly BoardShape[], ids: ReadonlySet<string>, dx: number, dy: number): BoardOp[] =>
  shapes.flatMap((shape) => {
    if (!ids.has(shape.id) && !followsMovedBox(shape, ids)) return []
    const op = moveOp(shape, dx, dy)
    return op === undefined ? [] : [op]
  })

export const duplicateOps = (
  shapes: readonly BoardShape[],
  ids: ReadonlySet<string>,
  id: () => string,
): { ops: BoardOp[]; ids: string[] } => {
  if (shapes.some((shape) => ids.has(shape.id) && shape.kind === "mermaid")) {
    throw new Error("Older Mermaid blocks cannot be duplicated as editable shapes.")
  }
  const copies = new Map<string, string>()
  for (const shape of shapes) if (ids.has(shape.id)) copies.set(shape.id, id())
  const copiedPerGroup = new Map<string, number>()
  for (const shape of shapes) {
    if (copies.has(shape.id) && shape.group !== undefined) copiedPerGroup.set(shape.group, (copiedPerGroup.get(shape.group) ?? 0) + 1)
  }
  const regrouped = new Map([...copiedPerGroup].filter(([, copied]) => copied > 1).map(([group]) => [group, id()]))
  const anchor = (held: BoardAnchor): BoardAnchor =>
    typeof held === "string"
      ? (copies.get(held) ?? held)
      : { x: held.x + DUPLICATE_OFFSET.x, y: held.y + DUPLICATE_OFFSET.y }
  const ops: BoardOp[] = shapes.flatMap((shape) => {
    const copy = copies.get(shape.id)
    if (copy === undefined) return []
    const { link: _link, drawnBy: _drawnBy, group, ...bare } = shape
    let made: BoardShape
    switch (bare.kind) {
      case "rect":
      case "ellipse":
      case "diamond":
      case "text":
      case "html":
      case "file":
      case "mermaid":
        made = { ...bare, id: copy, x: bare.x + DUPLICATE_OFFSET.x, y: bare.y + DUPLICATE_OFFSET.y }
        break
      case "path":
        made = {
          ...bare,
          id: copy,
          points: bare.points.map((point) => ({ x: point.x + DUPLICATE_OFFSET.x, y: point.y + DUPLICATE_OFFSET.y })),
        }
        break
      case "arrow":
        made = {
          ...bare,
          id: copy,
          from: anchor(bare.from),
          to: anchor(bare.to),
          ...(bare.points === undefined
            ? {}
            : {
                points: bare.points.map((point) => ({
                  x: point.x + DUPLICATE_OFFSET.x,
                  y: point.y + DUPLICATE_OFFSET.y,
                })),
              }),
        }
        break
      case "line":
        made = { ...bare, id: copy, from: anchor(bare.from), to: anchor(bare.to) }
        break
    }
    const fresh = group === undefined ? undefined : regrouped.get(group)
    return [{ op: "add", shape: fresh === undefined ? made : { ...made, group: fresh } }]
  })
  return { ops, ids: [...copies.values()] }
}

export const extentOf = (world: PenWorld, ids: ReadonlySet<string>): Box | undefined => {
  let minX = Number.POSITIVE_INFINITY
  let minY = Number.POSITIVE_INFINITY
  let maxX = Number.NEGATIVE_INFINITY
  let maxY = Number.NEGATIVE_INFINITY
  const take = (x: number, y: number) => {
    minX = Math.min(minX, x)
    minY = Math.min(minY, y)
    maxX = Math.max(maxX, x)
    maxY = Math.max(maxY, y)
  }
  for (const shape of world.shapes) {
    if (!ids.has(shape.id)) continue
    switch (shape.kind) {
      case "rect":
      case "ellipse":
      case "diamond":
      case "html":
      case "file":
      case "mermaid":
        take(shape.x, shape.y)
        take(shape.x + shape.w, shape.y + shape.h)
        break
      case "text": {
        const bounds = boardShapeBounds(shape)
        if (bounds !== undefined) {
          take(bounds.x0, bounds.y0)
          take(bounds.x1, bounds.y1)
        }
        break
      }
      case "path":
        for (const point of shape.points) take(point.x, point.y)
        break
      case "arrow":
      case "line": {
        const ends = world.ends(shape)
        if (ends === undefined) break
        const route = renderedArrowRoute(shape, ends.from, ends.to)
        for (const point of route) take(point.x, point.y)
        const label = connectorLabelBounds(shape, route, world.shapes)
        if (label !== undefined) {
          take(label.x0, label.y0)
          take(label.x1, label.y1)
        }
        break
      }
    }
  }
  if (!Number.isFinite(minX) || !Number.isFinite(minY)) return undefined
  return { x: minX, y: minY, w: Math.max(0, maxX - minX), h: Math.max(0, maxY - minY) }
}

const overlaps = (a: Box, b: Box): boolean =>
  a.x <= b.x + b.w && a.x + a.w >= b.x && a.y <= b.y + b.h && a.y + a.h >= b.y

export const marqueeHits = (world: PenWorld, band: Box): string[] =>
  world.shapes
    .filter((shape) => {
      const extent = extentOf(world, new Set([shape.id]))
      return extent !== undefined && overlaps(extent, band)
    })
    .map((shape) => shape.id)

export const scaleOps = (world: PenWorld, ids: ReadonlySet<string>, from: Box, to: Box): BoardOp[] => {
  const sx = from.w === 0 ? 1 : to.w / from.w
  const sy = from.h === 0 ? 1 : to.h / from.h
  const map = (point: BoardPoint): BoardPoint => ({ x: to.x + (point.x - from.x) * sx, y: to.y + (point.y - from.y) * sy })
  const anchor = (held: BoardAnchor): BoardAnchor => (typeof held === "string" ? held : map(held))
  return world.shapes.flatMap((shape): BoardOp[] => {
    if (!ids.has(shape.id)) return []
    switch (shape.kind) {
      case "rect":
      case "ellipse":
      case "diamond":
      case "html":
      case "file": {
        const origin = map({ x: shape.x, y: shape.y })
        return [{ op: "set", id: shape.id, fields: { x: origin.x, y: origin.y, w: shape.w * sx, h: shape.h * sy } }]
      }
      case "mermaid": {
        const a = map({ x: shape.x, y: shape.y })
        const b = map({ x: shape.x + shape.w, y: shape.y + shape.h })
        return [{ op: "set", id: shape.id, fields: { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.max(1, Math.abs(b.x - a.x)), h: Math.max(1, Math.abs(b.y - a.y)) } }]
      }
      case "text": {
        const origin = map({ x: shape.x, y: shape.y })
        return [{ op: "set", id: shape.id, fields: { x: origin.x, y: origin.y } }]
      }
      case "path":
        return [{ op: "set", id: shape.id, fields: { points: shape.points.map(map) } }]
      case "arrow":
        if (typeof shape.from === "string" && typeof shape.to === "string" && ownPoints(shape) === undefined) return []
        return [
          {
            op: "set",
            id: shape.id,
            fields: {
              from: anchor(shape.from),
              to: anchor(shape.to),
              ...(shape.points === undefined ? {} : { points: shape.points.map(map) }),
            },
          },
        ]
      case "line":
        if (typeof shape.from === "string" && typeof shape.to === "string") return []
        return [{ op: "set", id: shape.id, fields: { from: anchor(shape.from), to: anchor(shape.to) } }]
    }
  })
}


export type Gesture = (
  | { kind: "idle" }
  | { kind: "pan"; from: BoardPoint }
  | { kind: "box"; tool: "rect" | "ellipse" | "diamond"; from: BoardPoint; to: BoardPoint; shift: boolean }
  | {
      kind: "line"
      tool: "arrow" | "line"
      from: BoardPoint
      fromShape?: string
      to: BoardPoint
      toShape?: string
      shift: boolean
    }
  | { kind: "stroke"; points: BoardPoint[]; pen: boolean }
  | { kind: "text"; from: BoardPoint }
  | { kind: "erase"; ids: string[] }
  | { kind: "move"; ids: readonly string[]; pressed: string; from: BoardPoint; to: BoardPoint; additive: boolean }
  | { kind: "resize"; id: string; corner: Corner; box: Box; from: BoardPoint; to: BoardPoint; grab: BoardPoint; shift: boolean }
  | { kind: "waypoint"; id: string; index: number; points: readonly BoardPoint[]; from: BoardPoint; to: BoardPoint; grab: BoardPoint }
  | { kind: "marquee"; from: BoardPoint; to: BoardPoint }
  | { kind: "selection-box"; ids: readonly string[]; corner: Corner; box: Box; from: BoardPoint; to: BoardPoint; grab: BoardPoint; shift: boolean }
  | {
      kind: "endpoint"
      id: string
      end: End
      from: BoardPoint
      to: BoardPoint
      grab: BoardPoint
      slop: number
      detached: boolean
      target?: string
      refused?: true
    }
) & { snap?: { from?: BoardPoint; to: BoardPoint; guides: readonly SnapGuide[]; bypass: boolean } }

export const IDLE: Gesture = { kind: "idle" }

export type PenEffect =
  | { kind: "patch"; ops: BoardOp[]; select?: string[] }
  | { kind: "select"; ids: string[] }
  | { kind: "edit"; at: BoardPoint }
  | { kind: "none" }

export type PenWorld = {
  readonly shapes: readonly BoardShape[]
  readonly selection: ReadonlySet<string>
  readonly ends: (line: LineShape) => Ends | undefined
  readonly reach?: number
  readonly slop?: number
  readonly snap?: { readonly targets: readonly SnapTarget[]; readonly scale: number }
} & ({ readonly pick?: never } | { readonly pick: (shapes: readonly BoardShape[], at: BoardPoint, reach: number) => BoardShape | undefined })

const snapExtent = (targets: readonly SnapTarget[], ids: readonly string[]): Box | undefined => {
  const selected = new Set(ids)
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
  for (const target of targets) {
    if (!selected.has(target.id)) continue
    x0 = Math.min(x0, target.x)
    y0 = Math.min(y0, target.y)
    x1 = Math.max(x1, target.x + target.w)
    y1 = Math.max(y1, target.y + target.h)
  }
  return Number.isFinite(x0) ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : undefined
}

const snapped = (at: BoardPoint, delta: BoardPoint, guides: readonly SnapGuide[], bypass: boolean) => ({
  to: { x: at.x + delta.x, y: at.y + delta.y }, guides, bypass,
})

const constrainedSnap = (
  anchor: BoardPoint,
  point: BoardPoint,
  box: Box,
  ratio: number,
  targets: readonly SnapTarget[],
  scale: number,
  excluded: ReadonlySet<string>,
  bypass: boolean,
) => {
  if (!(ratio > 0) || !Number.isFinite(ratio)) return undefined
  const sx = point.x < anchor.x ? -1 : 1
  const sy = point.y < anchor.y ? -1 : 1
  const corner = { x: anchor.x + sx * box.w, y: anchor.y + sy * box.h }
  const match = snapPoint(corner, box, targets, scale, excluded, bypass)
  const x = match.guides.find((guide) => guide.axis === "x")
  const y = match.guides.find((guide) => guide.axis === "y")
  const axis = x !== undefined && (y === undefined || Math.abs(match.delta.x) <= Math.abs(match.delta.y)) ? "x" : y === undefined ? undefined : "y"
  if (axis === undefined) return { to: point, guides: [], bypass }
  const width = axis === "x" ? Math.abs(corner.x + match.delta.x - anchor.x) : Math.abs(corner.y + match.delta.y - anchor.y) * ratio
  const height = width / ratio
  return { to: { x: anchor.x + sx * width, y: anchor.y + sy * height }, guides: axis === "x" ? [x!] : [y!], bypass }
}

export const hitIn = (world: PenWorld, at: BoardPoint): BoardShape | undefined => world.pick === undefined ? hitShape(world.shapes, at, world.ends, world.reach) : world.pick(world.shapes, at, world.reach ?? REACH_PX.mouse)

type PickedUnit = { readonly shape: BoardShape; readonly ids: readonly string[] }

const unitsOf = (world: PenWorld, ids: Iterable<string>): string[] => withGroups(world.shapes, ids)
const unitOf = (world: PenWorld, shape: BoardShape): PickedUnit => ({ shape, ids: unitsOf(world, [shape.id]) })
const unitAt = (world: PenWorld, at: BoardPoint): PickedUnit | undefined => {
  const shape = hitIn(world, at)
  return shape === undefined ? undefined : unitOf(world, shape)
}
const unitById = (world: PenWorld, id: string): PickedUnit | undefined => {
  const shape = world.shapes.find((candidate) => candidate.id === id)
  return shape === undefined ? undefined : unitOf(world, shape)
}

const erasedAt = (ids: readonly string[], world: PenWorld, at: BoardPoint): string[] => {
  const unit = unitAt(world, at)
  return unit === undefined ? [...ids] : [...new Set([...ids, ...unit.ids])]
}

export type Press = {
  readonly at: BoardPoint
  readonly shift: boolean
  readonly pointerType?: Pointer
  readonly handle?: { id: string; corner: Corner }
  readonly group?: Corner
  readonly waypoint?: { id: string; index: number }
  readonly endpoint?: { id: string; end: End }
  readonly edge?: string
}

export type End = "from" | "to"
const OTHER_END: Readonly<Record<End, End>> = { from: "to", to: "from" }

export const endpointLineOf = (shapes: readonly BoardShape[], selection: ReadonlySet<string>): LineShape | undefined => {
  const only = onlySelected(shapes, selection)
  return only !== undefined && isLine(only) ? only : undefined
}

const onlySelected = (shapes: readonly BoardShape[], selection: ReadonlySet<string>): BoardShape | undefined =>
  selection.size === 1 ? shapes.find((shape) => selection.has(shape.id)) : undefined

const boundTo = (shapes: readonly BoardShape[], line: string): ReadonlySet<string> => {
  const bound = new Set([line])
  for (let grew = true; grew; ) {
    grew = false
    for (const shape of shapes) {
      if (bound.has(shape.id) || !isLine(shape)) continue
      if ([shape.from, shape.to].some((anchor) => typeof anchor === "string" && bound.has(anchor))) {
        bound.add(shape.id)
        grew = true
      }
    }
  }
  return bound
}

export type BindAt = { readonly kind: "shape"; readonly id: string } | { readonly kind: "sheet" } | { readonly kind: "refused" }
export const bindAt = (world: PenWorld, at: BoardPoint, line: string | undefined, other: BoardAnchor | undefined): BindAt => {
  const loops = line === undefined ? undefined : boundTo(world.shapes, line)
  const under = hitIn(loops === undefined ? world : { ...world, shapes: world.shapes.filter((shape) => !loops.has(shape.id)) }, at)
  if (under === undefined) return { kind: "sheet" }
  return typeof other === "string" && other === under.id ? { kind: "refused" } : { kind: "shape", id: under.id }
}

export const waypointArrowOf = (
  shapes: readonly BoardShape[],
  selection: ReadonlySet<string>,
): Extract<BoardShape, { kind: "arrow" }> | undefined => {
  const only = onlySelected(shapes, selection)
  return only?.kind === "arrow" && only.points !== undefined && only.points.length > 0 ? only : undefined
}

const movedWaypoints = (
  gesture: Extract<Gesture, { kind: "waypoint" }>,
  to: BoardPoint,
): BoardPoint[] => gesture.points.map((point, index) => (index === gesture.index ? to : point))

const grabbed = (gesture: { readonly grab: BoardPoint }, at: BoardPoint): BoardPoint => ({ x: at.x + gesture.grab.x, y: at.y + gesture.grab.y })
const offset = (handle: BoardPoint, at: BoardPoint): BoardPoint => ({ x: handle.x - at.x, y: handle.y - at.y })

type HandleGesture = Extract<Gesture, { kind: "resize" | "waypoint" | "selection-box" }>
type EndGesture = Extract<Gesture, { kind: "endpoint" }>

const endMoved = (gesture: EndGesture, world: PenWorld, at: BoardPoint): EndGesture => {
  const detached = gesture.detached || distance(gesture.from, at) >= gesture.slop
  if (!detached) return gesture
  const to = grabbed(gesture, at)
  const line = world.shapes.find((shape) => shape.id === gesture.id)
  const bind = bindAt(world, to, gesture.id, line !== undefined && isLine(line) ? line[OTHER_END[gesture.end]] : undefined)
  const { target: _target, refused: _refused, ...rest } = gesture
  const over = bind.kind === "shape" ? { target: bind.id } : bind.kind === "refused" ? { refused: true as const } : {}
  return { ...rest, to, detached, ...over }
}

const endRepointed = (line: LineShape, gesture: EndGesture): LineShape => {
  const moved = { ...line, [gesture.end]: gesture.target ?? gesture.to } as LineShape
  if (moved.kind !== "arrow") return moved
  if (moved.route === "auto") {
    const { points: _route, ...rest } = moved
    return rest
  }
  const routed = moved.route === undefined && moved.points === undefined && typeof moved.from === "string" && typeof moved.to === "string"
  return routed ? { ...moved, route: "auto" } : moved
}
const cornerDragged = (gesture: Extract<Gesture, { kind: "resize" | "selection-box" }>, to: BoardPoint): Box =>
  gesture.shift ? keepAspect(gesture.box, gesture.corner, to) : resizeBox(gesture.box, gesture.corner, to)
const handleStill = (gesture: HandleGesture, world: PenWorld, at: BoardPoint): boolean =>
  distance(gesture.from, at) < (world.slop ?? CLICK_SLOP)
const previewHandle = (gesture: HandleGesture, world: PenWorld): BoardPoint => {
  const pointer = { x: gesture.to.x - gesture.grab.x, y: gesture.to.y - gesture.grab.y }
  return handleStill(gesture, world, pointer) ? grabbed(gesture, gesture.from) : gesture.snap?.to ?? gesture.to
}

export const traveled = (from: BoardPoint, to: BoardPoint): boolean => distance(from, to) >= CLICK_SLOP

const boxOf = (gesture: Extract<Gesture, { kind: "box" }>, to: BoardPoint): Box =>
  gesture.shift ? squareBox(gesture.snap?.from ?? gesture.from, to) : normalizeBox(gesture.snap?.from ?? gesture.from, to)

const lineEnd = (gesture: Extract<Gesture, { kind: "line" }>, to: BoardPoint): BoardPoint =>
  gesture.shift && gesture.fromShape === undefined ? snapAngle(gesture.from, to) : to

export const penDown = (tool: Tool, world: PenWorld, press: Press): Gesture => {
  const { at } = press
  switch (tool) {
    case "hand":
    case "comment":
      return { kind: "pan", from: at }
    case "rect":
    case "ellipse":
    case "diamond":
      return { kind: "box", tool, from: at, to: at, shift: press.shift }
    case "arrow":
    case "line": {
      const under = hitIn(world, at)
      return {
        kind: "line",
        tool,
        from: at,
        to: at,
        shift: press.shift,
        ...(under === undefined ? {} : { fromShape: under.id }),
      }
    }
    case "path":
    case "smart":
      return { kind: "stroke", points: [at], pen: press.pointerType === "pen" }
    case "eraser":
      return { kind: "erase", ids: erasedAt([], world, at) }
    case "text":
      return { kind: "text", from: at }
    case "select": {
      if (press.group !== undefined && world.selection.size > 1) {
        const box = extentOf(world, world.selection)
        if (box !== undefined) {
          const corner = cornersOf(box)[press.group]
          return { kind: "selection-box", ids: [...world.selection], corner: press.group, box, from: at, to: corner, grab: offset(corner, at), shift: press.shift }
        }
      }
      if (press.endpoint !== undefined) {
        const line = endpointLineOf(world.shapes, world.selection)
        const ends = line === undefined || line.id !== press.endpoint.id ? undefined : world.ends(line)
        if (line !== undefined && ends !== undefined) {
          const point = ends[press.endpoint.end]
          const slop = ((world.slop ?? CLICK_SLOP) * END_SLOP_PX[press.pointerType ?? "mouse"]) / CLICK_SLOP
          return { kind: "endpoint", id: line.id, end: press.endpoint.end, from: at, to: point, grab: offset(point, at), slop, detached: false }
        }
      }
      if (press.waypoint !== undefined) {
        const arrow = waypointArrowOf(world.shapes, world.selection)
        const points = arrow?.points
        if (arrow !== undefined && points !== undefined && press.waypoint.index < points.length) {
          const point = points[press.waypoint.index]!
          return { kind: "waypoint", id: arrow.id, index: press.waypoint.index, points, from: at, to: point, grab: offset(point, at) }
        }
      }
      if (press.handle !== undefined) {
        const shape = world.shapes.find((candidate) => candidate.id === press.handle!.id)
        if (shape !== undefined && isResizable(shape)) {
          const box = { x: shape.x, y: shape.y, w: shape.w, h: shape.h }
          const corner = cornersOf(box)[press.handle.corner]
          return {
            kind: "resize",
            id: shape.id,
            corner: press.handle.corner,
            box,
            from: at,
            to: corner,
            grab: offset(corner, at),
            shift: press.shift,
          }
        }
      }
      const unit = press.edge === undefined ? unitAt(world, at) : unitById(world, press.edge)
      if (unit === undefined) return { kind: "marquee", from: at, to: at }
      const ids = world.selection.has(unit.shape.id) && !press.shift ? [...world.selection] : unit.ids
      return { kind: "move", ids, pressed: unit.shape.id, from: at, to: at, additive: press.shift }
    }
  }
}

export const penMove = (gesture: Gesture, world: PenWorld, at: BoardPoint, shift?: boolean, bypass = false): Gesture => {
  switch (gesture.kind) {
    case "idle":
    case "pan":
    case "text":
      return gesture
    case "box": {
      const constrained = shift ?? gesture.shift
      const start = world.snap === undefined ? undefined : snapPoint(gesture.from, { ...gesture.from, w: 0, h: 0 }, world.snap.targets, world.snap.scale, new Set(), bypass)
      const anchor = start === undefined ? gesture.from : { x: gesture.from.x + start.delta.x, y: gesture.from.y + start.delta.y }
      const box = constrained ? squareBox(anchor, at) : normalizeBox(anchor, at)
      const match = world.snap === undefined || constrained ? undefined : snapPoint(at, box, world.snap.targets, world.snap.scale, new Set(), bypass)
      const snap = constrained && world.snap !== undefined
        ? constrainedSnap(anchor, at, box, 1, world.snap.targets, world.snap.scale, new Set(), bypass)
        : match === undefined ? undefined : snapped(at, match.delta, match.guides, bypass)
      const guides = ["x", "y"].flatMap((axis) => {
        const guide = snap?.guides.find((candidate) => candidate.axis === axis) ?? start?.guides.find((candidate) => candidate.axis === axis)
        return guide === undefined ? [] : [guide]
      })
      return { ...gesture, to: at, ...(shift === undefined ? {} : { shift }), ...(snap === undefined ? {} : { snap: { ...snap, from: anchor, guides } }) }
    }
    case "line": {
      const bind = bindAt(world, at, undefined, gesture.fromShape)
      const { toShape: _old, ...rest } = gesture
      return {
        ...rest,
        to: at,
        ...(shift === undefined ? {} : { shift }),
        ...(bind.kind === "shape" ? { toShape: bind.id } : {}),
      }
    }
    case "endpoint":
      return endMoved(gesture, world, at)
    case "stroke":
      return { ...gesture, points: [...gesture.points, at] }
    case "erase": {
      const ids = erasedAt(gesture.ids, world, at)
      return ids.length === gesture.ids.length ? gesture : { ...gesture, ids }
    }
    case "move": {
      const origin = world.snap === undefined ? undefined : snapExtent(world.snap.targets, gesture.ids)
      const dx = at.x - gesture.from.x, dy = at.y - gesture.from.y
      const match = origin === undefined || world.snap === undefined ? undefined : snapBounds(
        { ...origin, x: origin.x + dx, y: origin.y + dy }, world.snap.targets, world.snap.scale, new Set(gesture.ids), bypass,
      )
      return { ...gesture, to: at, ...(match === undefined ? {} : { snap: snapped(at, match.delta, match.guides, bypass) }) }
    }
    case "waypoint":
      return { ...gesture, to: grabbed(gesture, at) }
    case "resize":
    case "selection-box": {
      const point = grabbed(gesture, at)
      const held = { ...gesture, to: point, ...(shift === undefined ? {} : { shift }) }
      const box = cornerDragged(held, point)
      const match = world.snap === undefined || held.shift ? undefined : snapPoint(
        point, box, world.snap.targets, world.snap.scale, new Set(gesture.kind === "resize" ? [gesture.id] : gesture.ids), bypass,
      )
      const excluded = new Set(gesture.kind === "resize" ? [gesture.id] : gesture.ids)
      const snap = held.shift && world.snap !== undefined
        ? constrainedSnap(cornersOf(gesture.box)[OPPOSITE[gesture.corner]], point, box, gesture.box.w / gesture.box.h, world.snap.targets, world.snap.scale, excluded, bypass)
        : match === undefined ? undefined : snapped(point, match.delta, match.guides, bypass)
      return { ...held, ...(snap === undefined ? {} : { snap }) }
    }
    case "marquee":
      return { ...gesture, to: at }
  }
}

export const penResnap = (gesture: Gesture, world: PenWorld, bypass: boolean): Gesture => {
  switch (gesture.kind) {
    case "box":
      return penMove(gesture, world, gesture.to, gesture.shift, bypass)
    case "move":
      return penMove(gesture, world, gesture.to, undefined, bypass)
    case "resize":
    case "selection-box":
      return penMove(gesture, world, { x: gesture.to.x - gesture.grab.x, y: gesture.to.y - gesture.grab.y }, gesture.shift, bypass)
    default:
      return gesture
  }
}

const pickOf = (tool: Tool, world: PenWorld, unit: PickedUnit): PenEffect => {
  const isPicked =
    (world.selection.size === 1 && world.selection.has(unit.shape.id)) ||
    (world.selection.size === unit.ids.length && unit.ids.every((member) => world.selection.has(member)))
  return tool === "select" && isPicked ? { kind: "none" } : { kind: "select", ids: [...unit.ids] }
}

export const doublePressOf = (world: PenWorld, shape: BoardShape): "select" | "edit" =>
  shape.group !== undefined && !(world.selection.size === 1 && world.selection.has(shape.id)) ? "select" : "edit"

const stillStroke = (points: readonly BoardPoint[], at: BoardPoint): boolean => {
  const first = points[0]
  return first !== undefined && !traveled(first, at) && points.every((point) => !traveled(first, point))
}

export const stillPressedShape = (gesture: Gesture, world: PenWorld, at: BoardPoint): BoardShape | undefined => {
  switch (gesture.kind) {
    case "move":
      return gesture.additive || traveled(gesture.from, at) ? undefined : world.shapes.find((shape) => shape.id === gesture.pressed)
    case "stroke":
      return gesture.pen || !stillStroke(gesture.points, at) ? undefined : hitIn(world, gesture.points[0]!)
    default:
      return undefined
  }
}

export const penUp = (
  tool: Tool,
  gesture: Gesture,
  world: PenWorld,
  at: BoardPoint,
  id: () => string,
): PenEffect => {
  switch (gesture.kind) {
    case "idle":
    case "pan":
      return { kind: "none" }
    case "text": {
      const unit = traveled(gesture.from, at) ? undefined : unitAt(world, gesture.from)
      return unit === undefined ? { kind: "edit", at } : pickOf(tool, world, unit)
    }
    case "box": {
      const still = !traveled(gesture.from, at)
      const unit = still ? unitAt(world, gesture.from) : undefined
      if (unit !== undefined) return pickOf(tool, world, unit)
      const raw = still ? { x: gesture.from.x, y: gesture.from.y, ...DEFAULT_BOX } : boxOf(gesture, gesture.snap?.to ?? at)
      const match = still && world.snap !== undefined ? snapBounds(raw, world.snap.targets, world.snap.scale, new Set(), gesture.snap?.bypass ?? false) : undefined
      const box = match === undefined ? raw : { ...raw, x: raw.x + match.delta.x, y: raw.y + match.delta.y }
      const made = id()
      return { kind: "patch", ops: [{ op: "add", shape: boardBoxShape({ id: made, kind: gesture.tool, ...box }) }], select: [made] }
    }
    case "line": {
      if (!traveled(gesture.from, at)) {
        const unit = gesture.fromShape === undefined ? undefined : unitById(world, gesture.fromShape)
        return unit === undefined ? { kind: "none" } : pickOf(tool, world, unit)
      }
      const under = hitIn(world, at)
      const from: BoardAnchor = gesture.fromShape ?? gesture.from
      const to: BoardAnchor = under?.id ?? lineEnd(gesture, at)
      if (typeof from === "string" && from === to) return { kind: "none" }
      const made = id()
      return { kind: "patch", ops: [{ op: "add", shape: boardLineShape({ id: made, kind: gesture.tool, from, to }) }], select: [made] }
    }
    case "stroke": {
      if (stillStroke(gesture.points, at)) {
        const first = gesture.points[0]!
        if (gesture.pen) return { kind: "patch", ops: [{ op: "add", shape: { id: id(), kind: "path", points: [first, at] } }] }
        const under = stillPressedShape(gesture, world, at)
        return under === undefined ? { kind: "none" } : pickOf(tool, world, unitOf(world, under))
      }
      const points = simplifyPath([...gesture.points, at])
      if (points.length < 2) return { kind: "none" }
      const made = id()
      return {
        kind: "patch",
        ops: [{ op: "add", shape: tool === "smart" ? recognizeSmartStroke(points, made) : { id: made, kind: "path", points } }],
      }
    }
    case "erase": {
      const ids = erasedAt(gesture.ids, world, at)
      return ids.length === 0 ? { kind: "none" } : { kind: "patch", ops: ids.map((erased) => ({ op: "remove", id: erased })) }
    }
    case "move": {
      if (!traveled(gesture.from, at)) {
        const unit = unitById(world, gesture.pressed)
        if (unit === undefined) return { kind: "none" }
        if (!gesture.additive) return pickOf(tool, world, unit)
        const ids = world.selection.has(unit.shape.id)
          ? [...world.selection].filter((id) => !unit.ids.includes(id))
          : [...new Set([...world.selection, ...unit.ids])]
        return { kind: "select", ids }
      }
      const end = gesture.snap?.to ?? at
      const dx = end.x - gesture.from.x
      const dy = end.y - gesture.from.y
      const ops = nudgeOps(world.shapes, new Set(gesture.ids), dx, dy)
      return ops.length === 0 ? { kind: "none" } : { kind: "patch", ops }
    }
    case "resize": {
      if (handleStill(gesture, world, at)) return { kind: "none" }
      const fields = cornerDragged(gesture, gesture.snap?.to ?? grabbed(gesture, at))
      const shape = world.shapes.find((candidate) => candidate.id === gesture.id)
      return { kind: "patch", ops: [{ op: "set", id: gesture.id, fields: shape?.kind === "mermaid" ? roomed(fields) : fields }] }
    }
    case "waypoint": {
      if (handleStill(gesture, world, at)) return { kind: "none" }
      return {
        kind: "patch",
        ops: [{ op: "set", id: gesture.id, fields: { points: movedWaypoints(gesture, grabbed(gesture, at)), route: "hand" } }],
      }
    }
    case "endpoint": {
      const standing = endMoved(gesture, world, at)
      if (!standing.detached || standing.refused) return { kind: "none" }
      const line = world.shapes.find((shape) => shape.id === gesture.id)
      if (line === undefined || !isLine(line)) return { kind: "none" }
      const anchor: BoardAnchor = standing.target ?? standing.to
      if (typeof anchor === "string" && anchor === line[gesture.end]) return { kind: "none" }
      return { kind: "patch", ops: [{ op: "set", id: line.id, fields: { [gesture.end]: anchor } }] }
    }
    case "marquee": {
      if (!traveled(gesture.from, at)) return world.selection.size === 0 ? { kind: "none" } : { kind: "select", ids: [] }
      return { kind: "select", ids: unitsOf(world, marqueeHits(world, normalizeBox(gesture.from, at))) }
    }
    case "selection-box": {
      if (handleStill(gesture, world, at)) return { kind: "none" }
      const to = cornerDragged(gesture, gesture.snap?.to ?? grabbed(gesture, at))
      const ops = scaleOps(world, new Set(gesture.ids), gesture.box, to)
      return ops.length === 0 ? { kind: "none" } : { kind: "patch", ops }
    }
  }
}

export const isLiveEdit = (gesture: Gesture): gesture is Extract<Gesture, { kind: "move" | "resize" | "selection-box" | "waypoint" | "endpoint" }> =>
  gesture.kind === "move" || gesture.kind === "resize" || gesture.kind === "selection-box" || gesture.kind === "waypoint" || gesture.kind === "endpoint"

const roomed = (box: Box): Box => ({ ...box, w: Math.max(1, box.w), h: Math.max(1, box.h) })

const squareResizeBox = (box: Box, corner: Corner, to: BoardPoint): Box => {
  const corners = cornersOf(box)
  const opposite: Record<Corner, Corner> = { nw: "se", ne: "sw", sw: "ne", se: "nw" }
  return squareBox(corners[opposite[corner]], to)
}

export const bindTargetOf = (gesture: Gesture): string | undefined =>
  gesture.kind === "endpoint" ? gesture.target : gesture.kind === "line" ? gesture.toShape : undefined

export const penCancel = (_gesture: Gesture): Gesture => IDLE

export const previewOf = (gesture: Gesture, world: PenWorld): BoardShape[] => {
  switch (gesture.kind) {
    case "box":
      return [boardBoxShape({ id: "preview", kind: gesture.tool, ...boxOf(gesture, gesture.snap?.to ?? gesture.to) })]
    case "line":
      return [
        boardLineShape({
          id: "preview", kind: gesture.tool,
          from: gesture.fromShape ?? gesture.from,
          to: gesture.toShape ?? lineEnd(gesture, gesture.to),
        }),
      ]
    case "stroke":
      return [{ id: "preview", kind: "path", points: gesture.points }]
    case "move": {
      if (!traveled(gesture.from, gesture.to)) return []
      const end = gesture.snap?.to ?? gesture.to
      const dx = end.x - gesture.from.x
      const dy = end.y - gesture.from.y
      const selected = new Set(gesture.ids)
      const moving = [...gesture.ids, ...world.shapes.filter(shape => !selected.has(shape.id) && followsMovedBox(shape, selected)).map(shape => shape.id)]
      return moving.flatMap((moved) => {
        const shape = world.shapes.find((candidate) => candidate.id === moved)
        if (shape === undefined || moveOp(shape, dx, dy) === undefined) return []
        return [movedShape(shape, dx, dy)]
      })
    }
    case "waypoint": {
      const shape = world.shapes.find((candidate) => candidate.id === gesture.id)
      if (shape === undefined || shape.kind !== "arrow") return []
      return [{ ...shape, points: movedWaypoints(gesture, previewHandle(gesture, world)), route: "hand" }]
    }
    case "endpoint": {
      const shape = world.shapes.find((candidate) => candidate.id === gesture.id)
      if (shape === undefined || !isLine(shape)) return []
      return [gesture.detached && gesture.refused === undefined ? endRepointed(shape, gesture) : shape]
    }
    case "resize": {
      const shape = world.shapes.find((candidate) => candidate.id === gesture.id)
      if (shape === undefined || !isResizable(shape)) return []
      const box = cornerDragged(gesture, previewHandle(gesture, world))
      return [{ ...shape, ...(shape.kind === "mermaid" ? roomed(box) : box) }]
    }
    case "selection-box": {
      const to = cornerDragged(gesture, previewHandle(gesture, world))
      const ops = scaleOps(world, new Set(gesture.ids), gesture.box, to)
      return ops.flatMap((op) => {
        const shape = world.shapes.find((candidate) => op.op === "set" && candidate.id === op.id)
        return shape === undefined || op.op !== "set" ? [] : [{ ...shape, ...op.fields } as BoardShape]
      })
    }
    default:
      return []
  }
}

export const erasingOf = (gesture: Gesture): ReadonlySet<string> =>
  new Set(gesture.kind === "erase" ? gesture.ids : [])

export { isBoxKind, isLineKind }
