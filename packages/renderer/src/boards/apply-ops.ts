
import { isBoxKind, mergeShapeFields, type BoardLink, type BoardRecord, type BoardShape } from "../../../boards/src/board-geometry"
import { layoutBoardText } from "../../../boards/src/board-layout"
import { routeBoard } from "../../../boards/src/board-route"
import { fitBoxToText } from "../../../boards/src/board-text"
import type { BoardOp } from "../../../tend/src/index"

export const linkOf = (op: Extract<BoardOp, { op: "link" }>): BoardLink =>
  "to" in op ? { to: op.to } : { session: op.session }

export const linkOp = (id: string, link: BoardLink): Extract<BoardOp, { op: "link" }> =>
  link.to === undefined ? { op: "link", id, session: link.session } : { op: "link", id, to: link.to }

type BoxShape = Extract<BoardShape, { kind: "rect" | "ellipse" | "diamond" }>

const settled = (shape: BoardShape): BoardShape => {
  if (isBoxKind(shape.kind)) return fitBoxToText(shape as BoxShape)
  if (
    shape.kind === "arrow" &&
    typeof shape.from === "string" &&
    typeof shape.to === "string" &&
    shape.points === undefined &&
    shape.route === undefined
  ) {
    return { ...shape, route: "auto" }
  }
  return shape
}

export const applyOpsLocally = (
  board: BoardRecord | undefined,
  ops: readonly BoardOp[],
): BoardRecord | undefined => {
  let held: BoardRecord = board ?? { revision: 0, shapes: [] }
  const touched = new Set<string>()
  let geometry = false
  for (const op of ops) {
    switch (op.op) {
      case "add": {
        touched.add(op.shape.id)
        geometry = true
        const shapes = held.shapes.filter((shape) => shape.id !== op.shape.id)
        const at = op.at === undefined ? shapes.length : Math.min(op.at, shapes.length)
        held = { ...held, shapes: [...shapes.slice(0, at), op.shape, ...shapes.slice(at)] }
        break
      }
      case "replace":
        touched.add(op.shape.id)
        geometry = true
        held = { ...held, shapes: held.shapes.map((shape) => (shape.id === op.shape.id ? op.shape : shape)) }
        break
      case "set":
        touched.add(op.id)
        geometry = true
        held = {
          ...held,
          shapes: held.shapes.map((shape) =>
            shape.id === op.id ? ({ ...mergeShapeFields(shape, op.fields),
              ...(shape.kind === "arrow" && Object.hasOwn(op.fields, "points") && !Object.hasOwn(op.fields, "route") ? { route: "hand" } : {}),
            } as BoardShape) : shape,
          ),
        }
        break
      case "remove": {
        geometry = true
        const { selection, ...rest } = held
        const kept = selection?.filter((id) => id !== op.id) ?? []
        held = {
          ...rest,
          shapes: held.shapes.filter((shape) => shape.id !== op.id),
          ...(kept.length === 0 ? {} : { selection: kept }),
        }
        break
      }
      case "select": {
        const { selection: _old, ...rest } = held
        held = op.ids.length === 0 ? rest : { ...rest, selection: [...new Set(op.ids)] }
        break
      }
      case "link":
        held = {
          ...held,
          shapes: held.shapes.map((shape) =>
            shape.id === op.id ? { ...shape, link: linkOf(op) } : shape,
          ),
        }
        break
      case "unlink":
        held = {
          ...held,
          shapes: held.shapes.map((shape) => {
            if (shape.id !== op.id) return shape
            const { link: _gone, ...rest } = shape
            return rest
          }),
        }
        break
      case "rename":
        held = { ...held, name: op.name }
        break
      case "clear": {
        geometry = true
        const { selection: _old, ...rest } = held
        held = { ...rest, shapes: [] }
        break
      }
      case "drop":
        return undefined
    }
  }
  const fitted =
    touched.size === 0
      ? held
      : { ...held, shapes: held.shapes.map((shape) => (touched.has(shape.id) ? settled(shape) : shape)) }
  const routed = geometry ? routeBoard(layoutBoardText(fitted)) : fitted
  return { ...routed, revision: held.revision + 1 }
}

export type PendingPatch = { readonly board: string; readonly revision: number; readonly ops: readonly BoardOp[] }

export const boardPainter = (
  apply: (board: BoardRecord | undefined, ops: readonly BoardOp[]) => BoardRecord | undefined = applyOpsLocally,
): ((stored: BoardRecord | undefined, pending: readonly PendingPatch[], board: string | undefined) => BoardRecord | undefined) => {
  let last:
    | { readonly stored: BoardRecord | undefined; readonly pending: readonly PendingPatch[]; readonly board: string | undefined; readonly painted: BoardRecord | undefined }
    | undefined
  return (stored, pending, board) => {
    if (last !== undefined && last.stored === stored && last.pending === pending && last.board === board) return last.painted
    const painted =
      stored === undefined
        ? undefined
        : (pending
            .filter((entry) => entry.board === board && entry.revision > stored.revision)
            .reduce<BoardRecord | undefined>((held, entry) => apply(held, entry.ops), stored) ?? stored)
    last = { stored, pending, board, painted }
    return painted
  }
}
