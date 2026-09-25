/** A bind target's stroke outline, separated from the board's ink by a
 * screen-sized gap. Both sides of a line or ink path wear the halo; its
 * cutout follows the same route and rounded joins as the painted shape. */
import { type BoardPoint, type BoardShape } from "../../../boards/src/board-geometry"
import { boardLineDrawing } from "../../../boards/src/board-line-ends"

type StrokeShape = Extract<BoardShape, { kind: "arrow" | "line" | "path" }>
type MaskBox = { x: number; y: number; w: number; h: number }
export type StrokeHalo = { parts: string[]; cutWidth: number; ringWidth: number; mask: MaskBox }

const INK_WIDTH = 1.5 // the canvas's default stroke-[1.5]
const GAP_PX = 3
const HALO_PX = 2
const pointList = (points: readonly BoardPoint[]) => points.map((point) => `${point.x},${point.y}`).join(" ")

export const strokeHaloOf = (shape: StrokeShape, route: readonly BoardPoint[] | undefined, scale: number): StrokeHalo | undefined => {
  if (!(scale > 0) || !Number.isFinite(scale)) return undefined
  const drawing = shape.kind === "path" || route === undefined || route.length === 0 ? undefined : boardLineDrawing(shape, route)
  const outline = (head: NonNullable<typeof drawing>["from"]): BoardPoint[] =>
    head === undefined ? [] : head.closed ? [...head.points, head.points[0]!] : head.points
  const paths = shape.kind === "path"
    ? [shape.points]
    : drawing === undefined
      ? []
      : [drawing.shaft, outline(drawing.from), outline(drawing.to)]
  const drawn = paths.filter((points) => points.length > 0)
  const points = drawn.flat()
  if (points.length === 0 || points.some((point) => !Number.isFinite(point.x) || !Number.isFinite(point.y))) return undefined
  const ink = shape.kind === "path" ? shape.width ?? INK_WIDTH : INK_WIDTH
  const cutWidth = ink + 2 * GAP_PX / scale
  const ringWidth = cutWidth + 2 * HALO_PX / scale
  const pad = ringWidth / 2 + 1 / scale
  const xs = points.map((point) => point.x)
  const ys = points.map((point) => point.y)
  const x0 = Math.min(...xs), y0 = Math.min(...ys), x1 = Math.max(...xs), y1 = Math.max(...ys)
  return {
    parts: drawn.map(pointList),
    cutWidth,
    ringWidth,
    mask: { x: x0 - pad, y: y0 - pad, w: x1 - x0 + pad * 2, h: y1 - y0 + pad * 2 },
  }
}
