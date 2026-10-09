
import { boardTargetWords, type BoardLink, type BoardRecord, type BoardShape } from "../../../boards/src/board-geometry"

export type SheetSelection = {
  readonly boardId: string
  readonly board: string
  readonly shapes: readonly BoardShape[]
}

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
  const link = shape.link === undefined ? "" : linkLine(shape.link)
  return `- ${shape.id} ${shape.kind}${words}${link}`
}

const linkLine = (link: BoardLink): string => {
  if (link.to === undefined) return ` → ${link.session}`
  return ` → ${boardTargetWords(link.to)}`
}

export const selectionBlockOf = (selection: SheetSelection | undefined): string | null =>
  selection === undefined || selection.shapes.length === 0
    ? null
    : ["[tend selection]", `board: ${selection.board}`, ...selection.shapes.map(lineOf)].join("\n")
