/**
 * Undo and redo for the hand's own patches, as pure logic.
 *
 * Every patch the hand sends is recorded with its inverse, computed at
 * dispatch time from the board as rendered: an add is undone by a remove;
 * a set or a replace by a replace with the prior shape whole; a remove by
 * an add back at its prior index (so the z-order returns); link and unlink
 * by each other; a clear by adding every prior shape back in order. A
 * select or a rename is not history — the board's focus and its name are
 * not strokes.
 *
 * An undo is one patch of the inverse ops, and the entry moves to the redo
 * stack whole; a redo sends its forward ops and moves it back. Another
 * hand may have touched the same
 * shapes since: an entry whose inverse no longer applies to the board as
 * it stands (a shape it would remove is gone, one it would add is back)
 * is dropped on its own, never retried, and the next press moves on.
 */

import type { BoardRecord, BoardShape } from "../../../boards/src/board-geometry"
import type { BoardOp } from "../../../tend/src/index"
import { applyOpsLocally } from "./apply-ops"

/** How many strokes back the hand can go on one board. */
export const HISTORY_DEPTH = 100

export type HistoryEntry = {
  readonly forward: readonly BoardOp[]
  readonly inverse: readonly BoardOp[]
}

export type History = {
  readonly undo: readonly HistoryEntry[]
  readonly redo: readonly HistoryEntry[]
}

export const EMPTY_HISTORY: History = { undo: [], redo: [] }

const sameLink = (a: BoardShape["link"], b: BoardShape["link"]): boolean =>
  (a === undefined && b === undefined) || (a !== undefined && b !== undefined && a.session === b.session)

/** A removed legacy block cannot be re-added by undo: new opaque Mermaid
 *  shapes are refused by the board writer. Inspect the ordered patch against
 *  the rendered board so a mixed stroke is treated as one action. */
export const deletesLegacyMermaid = (board: BoardRecord, ops: readonly BoardOp[]): boolean => {
  let held = board
  for (const op of ops) {
    if (op.op === "remove" && held.shapes.some((shape) => shape.id === op.id && shape.kind === "mermaid")) return true
    if (op.op === "clear" && held.shapes.some((shape) => shape.kind === "mermaid")) return true
    held = applyOpsLocally(held, [op]) ?? held
  }
  return false
}

/** The ops that undo `ops` applied to `board`, in the order to apply them.
 *  Empty when nothing in the patch is a stroke. */
export const inverseOf = (board: BoardRecord, ops: readonly BoardOp[]): BoardOp[] => {
  if (deletesLegacyMermaid(board, ops)) return []
  let held: BoardRecord = board
  const inverses: BoardOp[] = []
  for (const op of ops) {
    const shapeAt = (id: string) => {
      const index = held.shapes.findIndex((shape) => shape.id === id)
      return index < 0 ? undefined : { index, shape: held.shapes[index]! }
    }
    switch (op.op) {
      case "add":
        inverses.push({ op: "remove", id: op.shape.id })
        break
      case "set":
      case "replace": {
        const prior = shapeAt(op.op === "set" ? op.id : op.shape.id)
        if (prior !== undefined) inverses.push({ op: "replace", shape: prior.shape })
        break
      }
      case "remove": {
        const prior = shapeAt(op.id)
        if (prior !== undefined) inverses.push({ op: "add", shape: prior.shape, at: prior.index })
        break
      }
      case "link": {
        const prior = shapeAt(op.id)
        if (prior === undefined) break
        inverses.push(
          prior.shape.link === undefined
            ? { op: "unlink", id: op.id }
            : { op: "link", id: op.id, session: prior.shape.link.session },
        )
        break
      }
      case "unlink": {
        const prior = shapeAt(op.id)
        if (prior?.shape.link !== undefined) inverses.push({ op: "link", id: op.id, session: prior.shape.link.session })
        break
      }
      case "clear":
        held.shapes.forEach((shape, index) => inverses.push({ op: "add", shape, at: index }))
        break
      case "select":
      case "rename":
      case "drop":
        break
    }
    held = applyOpsLocally(held, [op]) ?? held
  }
  return inverses.reverse()
}

/** Whether a patch still makes sense on the board as it stands: what it
 *  removes or rewrites must be there, what it adds must not. A link it
 *  restores must find the shape. */
export const applies = (board: BoardRecord, ops: readonly BoardOp[]): boolean => {
  let held: BoardRecord = board
  for (const op of ops) {
    const has = (id: string) => held.shapes.some((shape) => shape.id === id)
    switch (op.op) {
      case "add":
        if (has(op.shape.id)) return false
        break
      case "replace":
        if (!has(op.shape.id)) return false
        {
          const standing = held.shapes.find((shape) => shape.id === op.shape.id)!
          if (!sameLink(standing.link, op.shape.link)) return false
        }
        break
      case "set":
      case "remove":
      case "link":
      case "unlink":
        if (!has(op.id)) return false
        break
      case "select":
      case "rename":
      case "clear":
      case "drop":
        break
    }
    held = applyOpsLocally(held, [op]) ?? held
  }
  return true
}

/** A patch the hand sent, recorded. A stroke with nothing to invert (a
 *  select, a rename) leaves the history as it was; a new stroke empties
 *  the redo stack, as every editor does. */
export const record = (history: History, board: BoardRecord, forward: readonly BoardOp[]): History => {
  if (deletesLegacyMermaid(board, forward)) return EMPTY_HISTORY
  const inverse = inverseOf(board, forward)
  if (inverse.length === 0) return history
  const undo = [...history.undo, { forward, inverse }].slice(-HISTORY_DEPTH)
  return { undo, redo: [] }
}

/** The next undo: the ops to send and the history after, or nothing to
 *  send when the stack is empty or its top no longer applies (that entry
 *  is dropped so the next press reaches the one beneath). */
export const takeUndo = (
  history: History,
  board: BoardRecord,
): { history: History; ops?: readonly BoardOp[]; entry?: HistoryEntry; dropped?: HistoryEntry } => {
  const entry = history.undo[history.undo.length - 1]
  if (entry === undefined) return { history }
  const undo = history.undo.slice(0, -1)
  if (!applies(board, entry.inverse)) return { history: { ...history, undo }, dropped: entry }
  return { history: { undo, redo: [...history.redo, entry] }, ops: entry.inverse, entry }
}

/** The next redo, the same way around. */
export const takeRedo = (
  history: History,
  board: BoardRecord,
): { history: History; ops?: readonly BoardOp[]; entry?: HistoryEntry; dropped?: HistoryEntry } => {
  const entry = history.redo[history.redo.length - 1]
  if (entry === undefined) return { history }
  const redo = history.redo.slice(0, -1)
  if (!applies(board, entry.forward)) return { history: { ...history, redo }, dropped: entry }
  return { history: { undo: [...history.undo, entry], redo }, ops: entry.forward, entry }
}

/** A refused undo or redo: the entry that failed is gone, the stacks are
 *  otherwise as they were before the press. */
export const dropRefused = (history: History, refused: HistoryEntry): History => ({
  undo: history.undo.filter((entry) => entry !== refused),
  redo: history.redo.filter((entry) => entry !== refused),
})
