/**
 * The whiteboard's ops applied locally — the renderer's own reading of a
 * patch, used for the optimistic overlay (a shape the hand just drew is on
 * the sheet before the snapshot brings it back) and by the visual harness
 * as its stand-in daemon. The daemon's applier (`src/session-boards.ts`)
 * is the law; this one only has to agree with it for the ops the pen sends.
 */

import type { BoardRecord, BoardShape } from "../../../src/board-geometry"
import type { BoardOp } from "../../../src/tend/index"

/** A board with the ops applied in order; undefined when the board was
 *  dropped. The revision is bumped once, as the daemon does per patch. */
export const applyOpsLocally = (
  board: BoardRecord | undefined,
  ops: readonly BoardOp[],
): BoardRecord | undefined => {
  let held: BoardRecord = board ?? { revision: 0, shapes: [] }
  for (const op of ops) {
    switch (op.op) {
      case "add": {
        const shapes = held.shapes.filter((shape) => shape.id !== op.shape.id)
        const at = op.at === undefined ? shapes.length : Math.min(op.at, shapes.length)
        held = { ...held, shapes: [...shapes.slice(0, at), op.shape, ...shapes.slice(at)] }
        break
      }
      case "replace":
        held = { ...held, shapes: held.shapes.map((shape) => (shape.id === op.shape.id ? op.shape : shape)) }
        break
      case "set":
        held = {
          ...held,
          shapes: held.shapes.map((shape) =>
            shape.id === op.id ? ({ ...shape, ...op.fields } as BoardShape) : shape,
          ),
        }
        break
      case "remove": {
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
        const { selection: _old, ...rest } = held
        held = { ...rest, shapes: [] }
        break
      }
      case "drop":
        return undefined
    }
  }
  return { ...held, revision: held.revision + 1 }
}
