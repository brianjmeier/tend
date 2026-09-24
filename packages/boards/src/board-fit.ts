/**
 * What a board's Fit shows, as a pure function of its shapes: the drawing's
 * extent and the camera that frames it on a sheet of a given size.
 *
 * The rule is the canvas's own (`fitCamera` in the renderer's BoardCanvas):
 * every shape's footprint, arrows by their painted route between clipped ends
 * and their placed labels, a 40 px margin, never magnified past 1:1 and never
 * zoomed out past a tenth. A case in `BoardCanvas.test.tsx` pins the two to
 * the same camera, so the drawing scorecard reads the size a person reads.
 */
import { renderedArrowRoute, routeMidpoint, type BoardAnchor, type BoardPoint, type BoardShape } from "./board-geometry"
import { boardArrowLabel, boardShapeBounds } from "./board-layout"

export type BoardCamera = { readonly x: number; readonly y: number; readonly scale: number }
export type BoardExtent = { x: number; y: number; w: number; h: number }
export type BoardSheet = { width: number; height: number }

/** The room a fit leaves around the drawing, in screen pixels. */
export const BOARD_FIT_MARGIN_PX = 40
/** A fit never magnifies: a small drawing stays at 1:1. */
export const BOARD_FIT_ZOOM_MAX = 1
/** The canvas's smallest zoom. */
export const BOARD_ZOOM_MIN = 0.1

export type BoardLineShape = Extract<BoardShape, { kind: "arrow" | "line" }>
export type BoardArrowEnds = { from: BoardPoint; to: BoardPoint }
type Place = { center: BoardPoint; box?: { x: number; y: number; w: number; h: number }; kind?: "rect" | "ellipse" | "diamond" | "file" | "html" }

const centroid = (points: readonly BoardPoint[]): BoardPoint => {
  if (points.length === 0) return { x: 0, y: 0 }
  const sum = points.reduce((acc, point) => ({ x: acc.x + point.x, y: acc.y + point.y }), { x: 0, y: 0 })
  return { x: sum.x / points.length, y: sum.y / points.length }
}

const placeOf = (shape: BoardShape, byId: ReadonlyMap<string, BoardShape>): Place | undefined => {
  switch (shape.kind) {
    case "rect":
    case "ellipse":
    case "diamond":
    case "html":
    case "file":
      return {
        center: { x: shape.x + shape.w / 2, y: shape.y + shape.h / 2 },
        box: { x: shape.x, y: shape.y, w: shape.w, h: shape.h },
        kind: shape.kind,
      }
    case "text":
      return { center: { x: shape.x, y: shape.y } }
    case "path":
      return { center: centroid(shape.points) }
    case "arrow":
    case "line": {
      /* A line at a line: its midpoint, one hop only. */
      const from = pointOf(shape.from, byId, shape.id)
      const to = pointOf(shape.to, byId, shape.id)
      if (from === undefined || to === undefined) return undefined
      return { center: routeMidpoint(renderedArrowRoute(shape, from, to)) }
    }
  }
}

const pointOf = (anchor: BoardAnchor, byId: ReadonlyMap<string, BoardShape>, self?: string): BoardPoint | undefined => {
  if (typeof anchor !== "string") return anchor
  if (anchor === self) return undefined
  const shape = byId.get(anchor)
  return shape === undefined ? undefined : placeOf(shape, byId)?.center
}

/** Where the segment from a place's centre toward `toward` leaves it: the
 *  rect's side, the ellipse's rim, the diamond's facet. */
const edgeToward = (place: Place, toward: BoardPoint): BoardPoint => {
  const { center, box } = place
  if (box === undefined || box.w <= 0 || box.h <= 0) return center
  const dx = toward.x - center.x
  const dy = toward.y - center.y
  if (dx === 0 && dy === 0) return center
  const rx = box.w / 2
  const ry = box.h / 2
  if (place.kind === "ellipse") {
    const t = 1 / Math.sqrt((dx * dx) / (rx * rx) + (dy * dy) / (ry * ry))
    return { x: center.x + dx * t, y: center.y + dy * t }
  }
  if (place.kind === "diamond") {
    const t = 1 / (Math.abs(dx) / rx + Math.abs(dy) / ry)
    return { x: center.x + dx * Math.min(t, 1), y: center.y + dy * Math.min(t, 1) }
  }
  const tx = dx === 0 ? Number.POSITIVE_INFINITY : rx / Math.abs(dx)
  const ty = dy === 0 ? Number.POSITIVE_INFINITY : ry / Math.abs(dy)
  const t = Math.min(tx, ty, 1)
  return { x: center.x + dx * t, y: center.y + dy * t }
}

/** A line's two ends where the canvas paints them, or nothing when an end
 *  names a shape the board no longer holds. */
export const boardArrowEnds = (shape: BoardLineShape, byId: ReadonlyMap<string, BoardShape>): BoardArrowEnds | undefined => {
  const resolve = (anchor: BoardAnchor): Place | undefined => {
    if (typeof anchor !== "string") return { center: anchor }
    if (anchor === shape.id) return undefined
    const target = byId.get(anchor)
    return target === undefined ? undefined : placeOf(target, byId)
  }
  const from = resolve(shape.from)
  const to = resolve(shape.to)
  if (from === undefined || to === undefined) return undefined
  const route = shape.kind === "arrow" ? (shape.points ?? []) : []
  return { from: edgeToward(from, route[0] ?? to.center), to: edgeToward(to, route.at(-1) ?? from.center) }
}

/** The painted route: clipped ends, then the arrow's own waypoints. */
export const boardArrowRoute = (shape: BoardLineShape, byId: ReadonlyMap<string, BoardShape>): BoardPoint[] | undefined => {
  const ends = boardArrowEnds(shape, byId)
  return ends === undefined ? undefined : renderedArrowRoute(shape, ends.from, ends.to)
}

/** The drawing's extent: every shape's box, lines by their painted route and
 *  label, paths by their points, text by its wrapped footprint. */
export const boardDrawingBounds = (shapes: readonly BoardShape[]): BoardExtent | undefined => {
  const byId = new Map(shapes.map((shape) => [shape.id, shape]))
  let minX = Number.POSITIVE_INFINITY, minY = Number.POSITIVE_INFINITY
  let maxX = Number.NEGATIVE_INFINITY, maxY = Number.NEGATIVE_INFINITY
  const take = (x: number, y: number) => {
    minX = Math.min(minX, x); minY = Math.min(minY, y)
    maxX = Math.max(maxX, x); maxY = Math.max(maxY, y)
  }
  for (const shape of shapes) {
    switch (shape.kind) {
      case "rect":
      case "ellipse":
      case "diamond":
      case "html":
      case "file":
        take(shape.x, shape.y)
        take(shape.x + shape.w, shape.y + shape.h)
        break
      case "text": {
        const bounds = boardShapeBounds(shape)
        if (bounds !== undefined) { take(bounds.x0, bounds.y0); take(bounds.x1, bounds.y1) }
        break
      }
      case "path":
        for (const point of shape.points) take(point.x, point.y)
        break
      case "arrow":
      case "line": {
        const route = boardArrowRoute(shape, byId)
        if (route === undefined) break
        for (const point of route) take(point.x, point.y)
        if (shape.text) {
          const label = boardArrowLabel(shape, routeMidpoint(route), shapes)
          take(label.x - label.width / 2, label.y - label.height / 2)
          take(label.x + label.width / 2, label.y + label.height / 2)
        }
        break
      }
    }
  }
  if (!Number.isFinite(minX) || !Number.isFinite(minY)) return undefined
  return { x: minX, y: minY, w: Math.max(0, maxX - minX), h: Math.max(0, maxY - minY) }
}

/** The camera that shows the whole drawing on `sheet` with a margin,
 *  centred, zoom clamped to [BOARD_ZOOM_MIN, BOARD_FIT_ZOOM_MAX]. */
export const boardFitCamera = (shapes: readonly BoardShape[], sheet: BoardSheet): BoardCamera => {
  const box = boardDrawingBounds(shapes)
  if (box === undefined) return { x: 0, y: 0, scale: 1 }
  const room = {
    width: Math.max(1, sheet.width - BOARD_FIT_MARGIN_PX * 2),
    height: Math.max(1, sheet.height - BOARD_FIT_MARGIN_PX * 2),
  }
  const fit = Math.min(
    box.w > 0 ? room.width / box.w : BOARD_FIT_ZOOM_MAX,
    box.h > 0 ? room.height / box.h : BOARD_FIT_ZOOM_MAX,
  )
  const scale = Math.min(BOARD_FIT_ZOOM_MAX, Math.max(BOARD_ZOOM_MIN, fit))
  return {
    scale,
    x: (sheet.width - box.w * scale) / 2 - box.x * scale,
    y: (sheet.height - box.h * scale) / 2 - box.y * scale,
  }
}
