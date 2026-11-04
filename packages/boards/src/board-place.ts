import type { Refuse } from "../../protocol/src/decode"
import type { BoardRecord, BoardShape } from "./board-geometry"

export type BoardPlace = { below: string; right?: never; gap: number } | { right: string; below?: never; gap: number }

export const BOARD_PLACE_GAP_DEFAULT = 40
export const BOARD_PLACE_GAP_MAX = 400

const PLACED_KINDS: ReadonlySet<string> = new Set(["rect", "ellipse", "diamond", "file", "html", "mermaid"])

type Placeable = Extract<BoardShape, { kind: "rect" | "ellipse" | "diamond" | "file" | "html" | "mermaid" }>

const isPlaceable = (shape: BoardShape): shape is Placeable => PLACED_KINDS.has(shape.kind)

export const placeReference = (place: BoardPlace): string => place.below ?? place.right

export const decodeBoardPlace = (value: unknown, where: string, refuse: Refuse): BoardPlace => {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return refuse(`${where} must be an object`)
  const held = value as Record<string, unknown>
  for (const key of Object.keys(held)) {
    if (key !== "below" && key !== "right" && key !== "gap") refuse(`${where} does not take "${key}"`)
  }
  const sides = (["below", "right"] as const).filter(side => Object.hasOwn(held, side))
  if (sides.length !== 1) refuse(`${where} takes one of below or right, naming the shape it sits against`)
  const side = sides[0]!
  const reference = held[side]
  if (typeof reference !== "string" || reference.length === 0) refuse(`${where}.${side} must name a shape id`)
  const gap = Object.hasOwn(held, "gap") ? held.gap : BOARD_PLACE_GAP_DEFAULT
  if (typeof gap !== "number" || !Number.isFinite(gap) || gap < 0 || gap > BOARD_PLACE_GAP_MAX) {
    refuse(`${where}.gap must be a number from 0 to ${BOARD_PLACE_GAP_MAX}`)
  }
  return side === "below" ? { below: reference as string, gap: gap as number } : { right: reference as string, gap: gap as number }
}

export const boardPlaceProblem = (board: BoardRecord): string | undefined => {
  const byId = new Map(board.shapes.map(shape => [shape.id, shape]))
  for (const shape of board.shapes) {
    if (!isPlaceable(shape) || shape.place === undefined) continue
    const reference = placeReference(shape.place)
    if (reference === shape.id) return `Shape ${shape.id} is placed against itself`
    const held = byId.get(reference)
    if (held === undefined) return `Shape ${shape.id} is placed against ${reference}, which the board does not hold`
    if (!isPlaceable(held)) return `Shape ${shape.id} is placed against ${reference}, a ${held.kind}; place names a box, page, card or diagram`
    if (shape.anchor !== undefined || held.anchor !== undefined) return `Shape ${shape.id} carries place and an anchor through ${shape.anchor === undefined ? reference : shape.id}; a shape sits on a page or beside a shape, not both`
    const seen = new Set([shape.id])
    let next: BoardShape | undefined = held
    while (next !== undefined && isPlaceable(next) && next.place !== undefined) {
      if (seen.has(next.id)) return `Shape ${shape.id}'s place forms a cycle through ${next.id}`
      seen.add(next.id)
      next = byId.get(placeReference(next.place))
    }
  }
  return undefined
}

const sameGeometry = (a: BoardShape, b: BoardShape): boolean => {
  if (!isPlaceable(a) || !isPlaceable(b)) return true
  return a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h && JSON.stringify(a.place) === JSON.stringify(b.place)
}

export const geometryChanges = (before: BoardRecord | undefined, after: BoardRecord): ReadonlySet<string> => {
  const held = new Map((before?.shapes ?? []).map(shape => [shape.id, shape]))
  const changed = new Set<string>()
  for (const shape of after.shapes) {
    const standing = held.get(shape.id)
    if (standing === undefined || standing !== shape && !sameGeometry(standing, shape)) changed.add(shape.id)
  }
  return changed
}

export const settlePlaced = (board: BoardRecord, changedIds: Iterable<string>): BoardRecord => {
  const byId = new Map(board.shapes.map(shape => [shape.id, shape]))
  const dependents = new Map<string, string[]>()
  for (const shape of board.shapes) {
    if (!isPlaceable(shape) || shape.place === undefined) continue
    const reference = placeReference(shape.place)
    dependents.set(reference, [...(dependents.get(reference) ?? []), shape.id])
  }
  const moving = new Set<string>()
  const queue = [...changedIds].flatMap(id => {
    const shape = byId.get(id)
    return [...(shape !== undefined && isPlaceable(shape) && shape.place !== undefined ? [id] : []), ...(dependents.get(id) ?? [])]
  })
  while (queue.length > 0) {
    const id = queue.shift()!
    if (moving.has(id)) continue
    moving.add(id)
    queue.push(...(dependents.get(id) ?? []))
  }
  if (moving.size === 0) return board
  const settled = new Set<string>()
  const settle = (id: string): void => {
    if (settled.has(id)) return
    settled.add(id)
    const shape = byId.get(id)
    if (shape === undefined || !isPlaceable(shape) || shape.place === undefined || shape.anchor !== undefined) return
    const referenceId = placeReference(shape.place)
    if (moving.has(referenceId)) settle(referenceId)
    const reference = byId.get(referenceId)
    if (reference === undefined || !isPlaceable(reference) || reference.anchor !== undefined) return
    const next = shape.place.below === undefined
      ? { ...shape, x: reference.x + reference.w + shape.place.gap }
      : { ...shape, y: reference.y + reference.h + shape.place.gap }
    if (Number.isFinite(next.x) && Number.isFinite(next.y) && (next.x !== shape.x || next.y !== shape.y)) byId.set(id, next)
  }
  for (const id of moving) settle(id)
  const shapes = board.shapes.map(shape => byId.get(shape.id)!)
  return shapes.some((shape, index) => shape !== board.shapes[index]) ? { ...board, shapes } : board
}

export const withoutDraggedPlace = (standing: BoardShape, fields: Readonly<Record<string, unknown>>): Readonly<Record<string, unknown>> => {
  const placed = isPlaceable(standing) && standing.place !== undefined
  const moved = Object.hasOwn(fields, "x") || Object.hasOwn(fields, "y")
  return placed && moved && !Object.hasOwn(fields, "place") ? { ...fields, place: null } : fields
}
