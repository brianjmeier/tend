/**
 * The sheet's selection as the agent hears it (h3, ledger 67): the chip
 * above the composer prints 'board · N selected'; the prompt carries a
 * `[tend selection]` block naming the board and each selected shape — its
 * id, kind and words — so the agent can act on 'these'. Pure.
 */

import type { BoardRecord, BoardShape } from "../../../boards/src/board-geometry"

export type SheetSelection = {
  readonly boardId: string
  readonly board: string
  readonly shapes: readonly BoardShape[]
}

/** The one board with a selection, if any. */
export const sheetSelectionOf = (boards: Readonly<Record<string, BoardRecord>> | undefined): SheetSelection | undefined => {
  if (boards === undefined) return undefined
  for (const [boardId, board] of Object.entries(boards)) {
    const selected = new Set(board.selection ?? [])
    if (selected.size === 0) continue
    return { boardId, board: board.name ?? boardId, shapes: board.shapes.filter((shape) => selected.has(shape.id)) }
  }
  return undefined
}

const lineOf = (shape: BoardShape): string => {
  const words = "text" in shape && typeof shape.text === "string" && shape.text.length > 0 ? ` "${shape.text.replace(/\s+/g, " ").trim()}"` : ""
  const link = shape.link === undefined ? "" : ` → ${shape.link.session}`
  return `- ${shape.id} ${shape.kind}${words}${link}`
}

/** The block, or null with nothing selected. */
export const selectionBlockOf = (selection: SheetSelection | undefined): string | null =>
  selection === undefined || selection.shapes.length === 0
    ? null
    : ["[tend selection]", `board: ${selection.board}`, ...selection.shapes.map(lineOf)].join("\n")
