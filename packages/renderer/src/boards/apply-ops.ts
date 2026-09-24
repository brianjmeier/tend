/**
 * The whiteboard's ops applied locally — the renderer's own reading of a
 * patch, used for the optimistic overlay (a shape the hand just drew is on
 * the sheet before the snapshot brings it back) and by the visual harness
 * as its stand-in daemon. The daemon's applier (`apps/daemon/src/sessions/session-boards.ts`)
 * is the law; this one only has to agree with it for the ops the pen sends.
 *
 * The law after the ops is the daemon's own, run through the same pure
 * helpers: a box the patch touched GROWS to fit its text, an arrow the
 * patch touched between two shapes with no points of its own is stamped
 * `route: "auto"`, and every auto arrow is then routed around the boxes.
 * Without it the shape the hand just drew would jump when the snapshot
 * returns it fitted and routed.
 */

import { isBoxKind, mergeShapeFields, type BoardRecord, type BoardShape } from "../../../boards/src/board-geometry"
import { layoutBoardText } from "../../../boards/src/board-layout"
import { routeBoard } from "../../../boards/src/board-route"
import { fitBoxToText } from "../../../boards/src/board-text"
import type { BoardOp } from "../../../tend/src/index"

type BoxShape = Extract<BoardShape, { kind: "rect" | "ellipse" | "diamond" }>

/** The shape as the daemon will hold it once this patch touched it: a box
 *  grown to its text, an id-anchored arrow without points made auto. */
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

/** A board with the ops applied in order; undefined when the board was
 *  dropped. The revision is bumped once, as the daemon does per patch. */
export const applyOpsLocally = (
  board: BoardRecord | undefined,
  ops: readonly BoardOp[],
): BoardRecord | undefined => {
  let held: BoardRecord = board ?? { revision: 0, shapes: [] }
  /* Which shapes the patch added, replaced or set — the ones the fit and
     the stamp are allowed to touch — and whether it touched the geometry
     at all, which is what re-routes the auto arrows. */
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
            shape.id === op.id ? { ...shape, link: { session: op.session } } : shape,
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

/** A patch the hand sent and the snapshot has not answered: painted from
 *  its ops until the board's revision reaches the one it will carry. */
export type PendingPatch = { readonly board: string; readonly revision: number; readonly ops: readonly BoardOp[] }

/** The board as painted: the stored one with every unanswered patch on it
 *  applied in order (answered ones — the store's revision caught up —
 *  fall away on their own). Derived once per (stored, pending) pair: asked
 *  again with the same two, the painter answers the very same object and
 *  applies nothing, so a pointermove's render never fits or routes a
 *  board that did not change (BD-05). `apply` is the applier, for a test
 *  that counts. */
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
