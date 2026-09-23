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
import { boardArrowRoute, routeMidpoint, type BoardShape } from "./board-geometry"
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

export { boardArrowEnds, boardArrowRoute, type BoardArrowEnds, type BoardLineShape } from "./board-geometry"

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
      case "mermaid":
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
