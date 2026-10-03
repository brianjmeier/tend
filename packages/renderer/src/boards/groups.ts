
import type { BoardShape } from "../../../boards/src/board-geometry"
import type { BoardOp } from "../../../tend/src/index"
import { idWithPrefix } from "./board-commands"

export const newGroupId = (mint: () => string): string => idWithPrefix("g", mint)

export const withGroups = (shapes: readonly BoardShape[], ids: Iterable<string>): string[] => {
  const picked = new Set(ids)
  const groups = new Set(shapes.flatMap((shape) => (picked.has(shape.id) && shape.group !== undefined ? [shape.group] : [])))
  return shapes
    .filter((shape) => picked.has(shape.id) || (shape.group !== undefined && groups.has(shape.group)))
    .map((shape) => shape.id)
}

export const isOneGroup = (shapes: readonly BoardShape[]): boolean =>
  shapes.length > 0 && shapes[0]!.group !== undefined && shapes.every((shape) => shape.group === shapes[0]!.group)

export const groupOps = (shapes: readonly BoardShape[], ids: ReadonlySet<string>, id: () => string): BoardOp[] => {
  const members = shapes.filter((shape) => ids.has(shape.id))
  if (members.length < 2 || isOneGroup(members)) return []
  const group = id()
  return members.map((shape) => ({ op: "set", id: shape.id, fields: { group } }))
}

export const ungroupOps = (shapes: readonly BoardShape[], ids: ReadonlySet<string>): BoardOp[] => {
  const members = new Set(withGroups(shapes, ids))
  return shapes
    .filter((shape) => members.has(shape.id) && shape.group !== undefined)
    .map((shape) => ({ op: "set", id: shape.id, fields: { group: null } }))
}
