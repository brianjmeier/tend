
import type { BoardRecord, BoardShape } from "../../../boards/src/board-geometry"
import type { BoardOp } from "../../../tend/src/index"
import { applyOpsLocally } from "./apply-ops"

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

export const deletesLegacyMermaid = (board: BoardRecord, ops: readonly BoardOp[]): boolean => {
  let held = board
  for (const op of ops) {
    if (op.op === "remove" && held.shapes.some((shape) => shape.id === op.id && shape.kind === "mermaid")) return true
    if (op.op === "clear" && held.shapes.some((shape) => shape.kind === "mermaid")) return true
    held = applyOpsLocally(held, [op]) ?? held
  }
  return false
}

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

export const record = (history: History, board: BoardRecord, forward: readonly BoardOp[]): History => {
  if (deletesLegacyMermaid(board, forward)) return EMPTY_HISTORY
  const inverse = inverseOf(board, forward)
  if (inverse.length === 0) return history
  const undo = [...history.undo, { forward, inverse }].slice(-HISTORY_DEPTH)
  return { undo, redo: [] }
}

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

export const dropRefused = (history: History, refused: HistoryEntry): History => ({
  undo: history.undo.filter((entry) => entry !== refused),
  redo: history.redo.filter((entry) => entry !== refused),
})
