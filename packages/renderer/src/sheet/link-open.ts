
import { linkedSession, type BoardShape } from "../../../boards/src/board-geometry"
import type { TendBoardStation } from "../../../protocol/src/client"
import type { SessionOpening } from "../../../kit/src/index"

export const linkOpeningOf = (event: { readonly metaKey?: boolean; readonly ctrlKey?: boolean }): SessionOpening =>
  event.metaKey === true || event.ctrlKey === true ? "tab" : "beside"

export type LinkChip = {
  readonly owner: string
  readonly boardId: string
  readonly board: string
  readonly shape: string
  readonly box: string
  readonly words: string
}

const CHIP_WORDS = 24

const clipWords = (words: string): string =>
  words.length <= CHIP_WORDS ? words : `${words.slice(0, CHIP_WORDS - 1).trimEnd()}…`

const wordsOf = (shape: BoardShape): string | undefined =>
  "text" in shape && typeof shape.text === "string" && shape.text.trim().length > 0
    ? shape.text.trim().split("\n")[0]
    : undefined

export const linkChipOf = (sessionId: string, stations: readonly TendBoardStation[]): LinkChip | undefined => {
  for (const station of stations) {
    for (const session of station.sessions) {
      const boards = session.conversation?.boards
      if (boards === undefined) continue
      for (const [boardId, board] of Object.entries(boards)) {
        const shape = board.shapes.find((candidate) => linkedSession(candidate.link) === sessionId)
        if (shape === undefined) continue
        const words = wordsOf(shape) ?? shape.id
        return { owner: session.id, boardId, board: board.name ?? boardId, shape: shape.id, box: clipWords(words), words }
      }
    }
  }
  return undefined
}
