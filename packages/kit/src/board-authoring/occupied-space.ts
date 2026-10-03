import type { BoardShape } from "../../../boards/src/board-geometry"
import { BOARD_PATH_WIDTH_DEFAULT } from "../../../boards/src/board-geometry"
import { boardArrowRoute } from "../../../boards/src/board-fit"
import { boardShapeBounds } from "../../../boards/src/board-layout"


export type Rect = { x: number; y: number; w: number; h: number }
type Point = { x: number; y: number }
export type Obstacle = Rect & { leg?: readonly [Point, Point] }

const TOUCH = 1e-6

const rectOf = (x0: number, y0: number, x1: number, y1: number): Rect => ({ x: x0, y: y0, w: x1 - x0, h: y1 - y0 })

export function occupiedBy(shapes: readonly BoardShape[], board: readonly BoardShape[] = shapes): Obstacle[] {
  const byId = new Map(board.map(shape => [shape.id, shape]))
  return shapes.flatMap((shape): Obstacle[] => {
    if (shape.kind === "arrow" || shape.kind === "line") {
      const route = boardArrowRoute(shape, byId) ?? []
      return route.slice(1).map((to, index) => {
        const from = route[index]!
        return { ...rectOf(Math.min(from.x, to.x), Math.min(from.y, to.y), Math.max(from.x, to.x), Math.max(from.y, to.y)), leg: [from, to] as const }
      })
    }
    if (shape.kind === "path") {
      if (shape.points.length === 0) return []
      const half = (shape.width ?? BOARD_PATH_WIDTH_DEFAULT) / 2
      const xs = shape.points.map(point => point.x)
      const ys = shape.points.map(point => point.y)
      return [rectOf(Math.min(...xs) - half, Math.min(...ys) - half, Math.max(...xs) + half, Math.max(...ys) + half)]
    }
    const bounds = boardShapeBounds(shape)
    return bounds === undefined ? [] : [rectOf(bounds.x0, bounds.y0, bounds.x1, bounds.y1)]
  })
}

const legEnters = ([a, b]: readonly [Point, Point], rect: Rect): boolean => {
  const dx = b.x - a.x, dy = b.y - a.y
  let enter = 0, leave = 1
  for (const [p, q] of [[-dx, a.x - rect.x], [dx, rect.x + rect.w - a.x], [-dy, a.y - rect.y], [dy, rect.y + rect.h - a.y]] as const) {
    if (p === 0) { if (q <= TOUCH) return false; continue }
    const t = q / p
    if (p < 0) enter = Math.max(enter, t)
    else leave = Math.min(leave, t)
  }
  return leave - enter > TOUCH
}

export function blocking(rect: Rect, occupied: readonly Obstacle[], clearance = 0): Obstacle[] {
  const grown = { x: rect.x - clearance, y: rect.y - clearance, w: rect.w + 2 * clearance, h: rect.h + 2 * clearance }
  return occupied.filter(other => other.leg !== undefined
    ? legEnters(other.leg, grown)
    : grown.x < other.x + other.w - TOUCH && other.x < grown.x + grown.w - TOUCH &&
      grown.y < other.y + other.h - TOUCH && other.y < grown.y + grown.h - TOUCH)
}
