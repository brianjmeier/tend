/**
 * The ends of an arrow or a line (BD-58): the one geometry every renderer
 * draws a head from, and the shaft cut short so no stroke runs through a
 * hollow head.
 *
 * Pure and DOM-free — the canvas on the person's screen and the agent's
 * image both ask this module, so what the eye sees and what the model is
 * shown are one drawing. A head is an outline for a tip, a direction and
 * a stroke width: the open arrow boards have always drawn, a hollow
 * triangle and a hollow diamond filled with the paper, and a diamond
 * filled with the stroke's own colour. The dash is a pattern in stroke
 * widths, so it reads the same in the image and on the canvas at 100 %.
 */

import {
  BOARD_HEAD_SIZE,
  BOARD_LINE_HEAD_DEFAULT,
  BOARD_PATH_WIDTH_DEFAULT,
  type BoardLineHead,
  type BoardLineShape,
  type BoardPoint,
} from "./board-geometry"

/** A head that is drawn: every name but "none". */
export type BoardDrawnHead = Exclude<BoardLineHead, "none">

/** What a head is filled with: nothing (an open head), the board's paper
 *  (a hollow head, so the shaft does not show through), or the stroke. */
export type BoardHeadFill = "none" | "paper" | "stroke"

export type BoardHeadOutline = {
  kind: BoardDrawnHead
  /** The outline's corners, the tip among them; an open head is drawn as a
   *  polyline through them, a closed one as a polygon. */
  points: BoardPoint[]
  closed: boolean
  fill: BoardHeadFill
  /** Where the shaft may end: the tip of an open head, the back of a
   *  closed one. */
  base: BoardPoint
}

/** Each head's size, from the geometry every renderer shares. A heavier
 *  stroke wears a head scaled with it. */
const HEAD_SIZE = BOARD_HEAD_SIZE

/** How far a head reaches back from its tip and how wide it stands across
 *  the shaft, for a stroke of `width`: what the router leaves it (BD-58). */
export const boardHeadSpan = (kind: BoardDrawnHead, width: number = BOARD_PATH_WIDTH_DEFAULT): { length: number; width: number } => {
  const scale = width / BOARD_PATH_WIDTH_DEFAULT
  return { length: HEAD_SIZE[kind].length * scale, width: 2 * HEAD_SIZE[kind].wing * scale }
}

/** The dash, in stroke widths: 6 on, 4 off. */
export const BOARD_DASH_PATTERN = Object.freeze([6, 4] as const)

/** The dash in board units for a stroke of `width` — what `stroke-dasharray`
 *  is given, on the canvas and in the image alike. */
export const boardDashArray = (width: number = BOARD_PATH_WIDTH_DEFAULT): number[] =>
  BOARD_DASH_PATTERN.map((units) => units * width)

/** The heads an arrow or a line wears, absent fields read as today's
 *  drawing: an arrow points at `to`, a line points nowhere. */
export const lineHeadsOf = (shape: BoardLineShape): { from: BoardLineHead; to: BoardLineHead } => ({
  from: shape.fromHead ?? "none",
  to: shape.toHead ?? BOARD_LINE_HEAD_DEFAULT[shape.kind],
})

/** The outline of one head at `tip`, pointing along the unit vector
 *  `direction`, for a stroke of `width`. */
export const headOutline = (
  kind: BoardDrawnHead,
  tip: BoardPoint,
  direction: BoardPoint,
  width: number = BOARD_PATH_WIDTH_DEFAULT,
): BoardHeadOutline => {
  const scale = width / BOARD_PATH_WIDTH_DEFAULT
  const length = HEAD_SIZE[kind].length * scale
  const wing = HEAD_SIZE[kind].wing * scale
  const back = (along: number, across: number): BoardPoint => ({
    x: tip.x - direction.x * along - direction.y * across,
    y: tip.y - direction.y * along + direction.x * across,
  })
  const base = back(length, 0)
  switch (kind) {
    case "arrow":
      return { kind, points: [back(length, wing), { x: tip.x, y: tip.y }, back(length, -wing)], closed: false, fill: "none", base: { x: tip.x, y: tip.y } }
    case "triangle":
      return { kind, points: [{ x: tip.x, y: tip.y }, back(length, -wing), back(length, wing)], closed: true, fill: "paper", base }
    case "diamond":
    case "filled-diamond":
      return {
        kind,
        points: [{ x: tip.x, y: tip.y }, back(length / 2, -wing), base, back(length / 2, wing)],
        closed: true,
        fill: kind === "diamond" ? "paper" : "stroke",
        base,
      }
  }
}

/** The unit vector into a route's last point from the last point distinct
 *  from it — coincident terminal waypoints are skipped — or nothing when
 *  the route has no length at all. */
const directionInto = (route: readonly BoardPoint[]): BoardPoint | undefined => {
  const tip = route.at(-1)
  if (tip === undefined) return undefined
  for (let index = route.length - 2; index >= 0; index -= 1) {
    const before = route[index]!
    const length = Math.hypot(tip.x - before.x, tip.y - before.y)
    if (length < 1e-6) continue
    return { x: (tip.x - before.x) / length, y: (tip.y - before.y) / length }
  }
  return undefined
}

/** The route with its last `length` of arc removed. The head's base is a
 *  straight offset from its tip, so on a short terminal bend the arc cut
 *  and the base differ. Join the remaining shaft to the base rather than
 *  leave a gap. A route shorter than the head keeps only its start. */
const cutBack = (route: readonly BoardPoint[], length: number, base: BoardPoint): BoardPoint[] => {
  let remaining = length
  const kept = [...route]
  while (kept.length >= 2) {
    const tip = kept[kept.length - 1]!
    const before = kept[kept.length - 2]!
    const leg = Math.hypot(tip.x - before.x, tip.y - before.y)
    if (leg > remaining) {
      kept[kept.length - 1] = base
      return kept
    }
    remaining -= leg
    kept.pop()
  }
  return kept
}

/** The open arrow head at a route's end: the head boards have always
 *  drawn, unchanged, from the same drawer as every other. Empty when the
 *  route has no direction to follow. */
export const arrowHeadPoints = (route: readonly BoardPoint[]): BoardPoint[] => {
  const direction = directionInto(route)
  return direction === undefined ? [] : headOutline("arrow", route.at(-1)!, direction).points
}

export type BoardLineDrawing = {
  /** The shaft to stroke: the route, cut back from each closed head. */
  shaft: BoardPoint[]
  /** The head at `from`, when the shape wears one. */
  from?: BoardHeadOutline
  /** The head at `to`, when the shape wears one. */
  to?: BoardHeadOutline
  /** `stroke-dasharray` in board units, when the stroke is dashed. */
  dash?: number[]
}

/** How an arrow or a line is drawn along its painted `route`: the heads at
 *  each end in the shape's own colour, and the shaft stopping at the base
 *  of every closed head. The one function the canvas and the image draw
 *  from. */
export const boardLineDrawing = (
  shape: BoardLineShape,
  route: readonly BoardPoint[],
  width: number = BOARD_PATH_WIDTH_DEFAULT,
): BoardLineDrawing => {
  const heads = lineHeadsOf(shape)
  const toward = directionInto(route)
  const reversed = [...route].reverse()
  const backward = directionInto(reversed)
  const to = heads.to === "none" || toward === undefined ? undefined : headOutline(heads.to, route.at(-1)!, toward, width)
  const from = heads.from === "none" || backward === undefined ? undefined : headOutline(heads.from, route[0]!, backward, width)
  let shaft = [...route]
  if (to?.closed === true) shaft = cutBack(shaft, Math.hypot(to.base.x - route.at(-1)!.x, to.base.y - route.at(-1)!.y), to.base)
  if (from?.closed === true) shaft = cutBack([...shaft].reverse(), Math.hypot(from.base.x - route[0]!.x, from.base.y - route[0]!.y), from.base).reverse()
  return {
    shaft,
    ...(from === undefined ? {} : { from }),
    ...(to === undefined ? {} : { to }),
    ...(shape.dash === true ? { dash: boardDashArray(width) } : {}),
  }
}
