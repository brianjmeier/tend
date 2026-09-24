/** The board's alignment ruler. Candidate geometry is captured once per board
 * revision; each pointer frame compares only six numbers per other shape. */
import type { BoardPoint, BoardShape } from "../../../boards/src/board-geometry"
import { boardShapeBounds } from "../../../boards/src/board-layout"
import { screenToBoard } from "./screen-pixels"

export const SNAP_PX = 6

export type SnapBox = { x: number; y: number; w: number; h: number }
export type SnapTarget = SnapBox & { id: string }
export type SnapGuide = { axis: "x" | "y"; at: number; from: number; to: number }
export type SnapResult = { delta: BoardPoint; guides: SnapGuide[] }

const lines = (start: number, length: number): readonly number[] => [start, start + length / 2, start + length]
const boxOf = (points: readonly BoardPoint[]): SnapBox | undefined => {
  if (points.length === 0) return undefined
  const xs = points.map((point) => point.x)
  const ys = points.map((point) => point.y)
  const x = Math.min(...xs), y = Math.min(...ys)
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y }
}

/** Shapes with geometric bounds are rulers. Connected arrows without authored
 * points take their geometry from their boxes, so they add no separate ruler. */
export const snapTargets = (shapes: readonly BoardShape[]): SnapTarget[] =>
  shapes.flatMap((shape) => {
    const bounds = boardShapeBounds(shape)
    const box = bounds === undefined
      ? shape.kind === "path"
        ? boxOf(shape.points)
        : shape.kind === "line" || shape.kind === "arrow"
          ? boxOf([shape.from, shape.to, ...(shape.kind === "arrow" ? shape.points ?? [] : [])].filter((point): point is BoardPoint => typeof point !== "string"))
          : undefined
      : { x: bounds.x0, y: bounds.y0, w: bounds.x1 - bounds.x0, h: bounds.y1 - bounds.y0 }
    return box === undefined || ![box.x, box.y, box.w, box.h].every(Number.isFinite) ? [] : [{ id: shape.id, ...box }]
  })

type Match = { delta: number; at: number; target: SnapTarget }
const nearest = (
  movingLines: readonly number[],
  targets: readonly SnapTarget[],
  scale: number,
  excluded: ReadonlySet<string>,
  axis: "x" | "y",
): Match | undefined => {
  const threshold = screenToBoard(SNAP_PX, scale)
  if (!(threshold >= 0) || !Number.isFinite(threshold)) return undefined
  let best: Match | undefined
  for (const target of targets) {
    if (excluded.has(target.id)) continue
    for (const source of movingLines) {
      for (const at of lines(target[axis], axis === "x" ? target.w : target.h)) {
        const delta = at - source
        if (Math.abs(delta) <= threshold && (best === undefined || Math.abs(delta) < Math.abs(best.delta))) {
          best = { delta, at, target }
        }
      }
    }
  }
  return best
}

const result = (moving: SnapBox, x: Match | undefined, y: Match | undefined): SnapResult => {
  const dx = x?.delta ?? 0, dy = y?.delta ?? 0
  return {
    delta: { x: dx, y: dy },
    guides: [
      ...(x === undefined ? [] : [{ axis: "x" as const, at: x.at, from: Math.min(moving.y + dy, x.target.y), to: Math.max(moving.y + moving.h + dy, x.target.y + x.target.h) }]),
      ...(y === undefined ? [] : [{ axis: "y" as const, at: y.at, from: Math.min(moving.x + dx, y.target.x), to: Math.max(moving.x + moving.w + dx, y.target.x + y.target.w) }]),
    ],
  }
}

/** Move a whole selection to the nearest edge/centre line on each axis. */
export const snapBounds = (
  moving: SnapBox,
  targets: readonly SnapTarget[],
  scale: number,
  excluded: ReadonlySet<string> = new Set(),
  bypass = false,
): SnapResult => bypass
  ? { delta: { x: 0, y: 0 }, guides: [] }
  : result(moving, nearest(lines(moving.x, moving.w), targets, scale, excluded, "x"), nearest(lines(moving.y, moving.h), targets, scale, excluded, "y"))

/** A new or resized box holds its opposite corner; only the moving corner
 * shifts to a nearby line. The caller owns aspect constraints. */
export const snapPoint = (
  point: BoardPoint,
  moving: SnapBox,
  targets: readonly SnapTarget[],
  scale: number,
  excluded: ReadonlySet<string> = new Set(),
  bypass = false,
): SnapResult => bypass
  ? { delta: { x: 0, y: 0 }, guides: [] }
  : result(moving, nearest([point.x], targets, scale, excluded, "x"), nearest([point.y], targets, scale, excluded, "y"))
