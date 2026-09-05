/**
 * Board links, the one place the sheet carries meaning (page 4, A): a box
 * linked to a session. A click or Enter on its card opens the linked
 * session in the pane BESIDE the sheet's pane; ⌘-click makes a tab in the
 * focused pane instead. The card wears an accent ring while that session's
 * pane is open; the opened session's header wears the link chip (board ›
 * box) that jumps back to the shape. Pure: the rules and the lookups.
 */

import type { BoardShape } from "../../../boards/src/board-geometry"
import type { TendBoardContext } from "../../../protocol/src/client"
import type { SessionOpening } from "../../../kit/src/index"

/** Click = beside, ⌘-click (ctrl on other keyboards) = a tab here. */
export const linkOpeningOf = (event: { readonly metaKey?: boolean; readonly ctrlKey?: boolean }): SessionOpening =>
  event.metaKey === true || event.ctrlKey === true ? "tab" : "beside"

/** The header chip on a linked session: which board and box stand for it
 *  (the first found, in the snapshot's order). */
export type LinkChip = {
  /** The session whose board holds the shape. */
  readonly owner: string
  readonly boardId: string
  readonly board: string
  readonly shape: string
  /** The box's own words, clipped for the crumb (ledger 183 a); the shape
   *  id when it has none. */
  readonly box: string
  /** The whole first line, for the chip's title. */
  readonly words: string
}

const CHIP_WORDS = 24

const clipWords = (words: string): string =>
  words.length <= CHIP_WORDS ? words : `${words.slice(0, CHIP_WORDS - 1).trimEnd()}…`

const wordsOf = (shape: BoardShape): string | undefined =>
  "text" in shape && typeof shape.text === "string" && shape.text.trim().length > 0
    ? shape.text.trim().split("\n")[0]
    : undefined

export const linkChipOf = (sessionId: string, contexts: readonly TendBoardContext[]): LinkChip | undefined => {
  for (const context of contexts) {
    for (const session of context.sessions) {
      const boards = session.conversation?.boards
      if (boards === undefined) continue
      for (const [boardId, board] of Object.entries(boards)) {
        const shape = board.shapes.find((candidate) => candidate.link?.session === sessionId)
        if (shape === undefined) continue
        const words = wordsOf(shape) ?? shape.id
        return { owner: session.id, boardId, board: board.name ?? boardId, shape: shape.id, box: clipWords(words), words }
      }
    }
  }
  return undefined
}
