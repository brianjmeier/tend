import { projectedAnchorShape } from "./board-anchors"
import { isBoundedShape, isBoxKind, type BoardRecord, type BoardShape } from "./board-geometry"

export type BoardCover = { id: string; w: number; h: number }
export type BoardOverlap = { id: string; covers: BoardCover[] }

type Box = { shape: BoardShape; x0: number; y0: number; x1: number; y1: number }

const boxOf = (shape: BoardShape, board: BoardRecord): Box | undefined => {
  const shown = projectedAnchorShape(shape, board)
  if (!isBoundedShape(shown)) return undefined
  return { shape, x0: Math.min(shown.x, shown.x + shown.w), y0: Math.min(shown.y, shown.y + shown.h), x1: Math.max(shown.x, shown.x + shown.w), y1: Math.max(shown.y, shown.y + shown.h) }
}

const holds = (outer: Box, inner: Box): boolean =>
  isBoxKind(outer.shape.kind) &&
  outer.x0 <= inner.x0 && outer.y0 <= inner.y0 && outer.x1 >= inner.x1 && outer.y1 >= inner.y1

const exempt = (a: Box, b: Box): boolean =>
  a.shape.anchor?.page === b.shape.id ||
  b.shape.anchor?.page === a.shape.id ||
  (a.shape.group !== undefined && a.shape.group === b.shape.group) ||
  holds(a, b) ||
  holds(b, a)

export const overlapsOf = (board: BoardRecord, ids: Iterable<string>): BoardOverlap[] => {
  const boxes = board.shapes.flatMap(shape => {
    const box = boxOf(shape, board)
    return box === undefined ? [] : [box]
  })
  const asked = new Set(ids)
  return boxes.flatMap(box => {
    if (!asked.has(box.shape.id)) return []
    const covers = boxes.flatMap(other => {
      if (other === box || exempt(box, other)) return []
      const w = Math.min(box.x1, other.x1) - Math.max(box.x0, other.x0)
      const h = Math.min(box.y1, other.y1) - Math.max(box.y0, other.y0)
      return w > 0 && h > 0 ? [{ id: other.shape.id, w, h }] : []
    })
    return covers.length === 0 ? [] : [{ id: box.shape.id, covers }]
  })
}
