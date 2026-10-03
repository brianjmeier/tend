
import {
  BOARD_HEAD_SIZE,
  BOARD_LINE_HEAD_DEFAULT,
  BOARD_PATH_WIDTH_DEFAULT,
  type BoardLineHead,
  type BoardLineShape,
  type BoardPoint,
} from "./board-geometry"

export type BoardDrawnHead = Exclude<BoardLineHead, "none">

export type BoardHeadFill = "none" | "paper" | "stroke"

export type BoardHeadOutline = {
  kind: BoardDrawnHead
  points: BoardPoint[]
  closed: boolean
  fill: BoardHeadFill
  base: BoardPoint
}

const HEAD_SIZE = BOARD_HEAD_SIZE

export const boardHeadSpan = (kind: BoardDrawnHead, width: number = BOARD_PATH_WIDTH_DEFAULT): { length: number; width: number } => {
  const scale = width / BOARD_PATH_WIDTH_DEFAULT
  return { length: HEAD_SIZE[kind].length * scale, width: 2 * HEAD_SIZE[kind].wing * scale }
}

export const BOARD_DASH_PATTERN = Object.freeze([6, 4] as const)

export const boardDashArray = (width: number = BOARD_PATH_WIDTH_DEFAULT): number[] =>
  BOARD_DASH_PATTERN.map((units) => units * width)

export const lineHeadsOf = (shape: BoardLineShape): { from: BoardLineHead; to: BoardLineHead } => ({
  from: shape.fromHead ?? "none",
  to: shape.toHead ?? BOARD_LINE_HEAD_DEFAULT[shape.kind],
})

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

export const arrowHeadPoints = (route: readonly BoardPoint[]): BoardPoint[] => {
  const direction = directionInto(route)
  return direction === undefined ? [] : headOutline("arrow", route.at(-1)!, direction).points
}

export type BoardLineDrawing = {
  shaft: BoardPoint[]
  from?: BoardHeadOutline
  to?: BoardHeadOutline
  dash?: number[]
}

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
