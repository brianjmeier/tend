import { decodedOr, moveBook, NO_MOVES, type Json, type MoveBook } from "../../../../packages/protocol/src/index"
import { partKey } from "../runtime/stores"
import type { PartKey, Writer } from "../state/index"

const MOVES = partKey(["moves"])

export const movesKept = (writer: Writer): { readonly read: () => MoveBook; readonly write: (book: MoveBook) => Promise<void> } => ({
  read: () => decodedOr(moveBook, writer.doc().part(MOVES), NO_MOVES),
  write: async (book) => {
    await writer.commit(() => new Map<PartKey, Json | null>([[MOVES, book]]))
  },
})
