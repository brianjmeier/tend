import type { BoardAddress, TendClientPort } from "../../../protocol/src/client"

export const idWithPrefix = (prefix: string, mint: () => string): string =>
  `${prefix}-${mint()}`

/** A fresh board id. */
export const newBoardId = (mint: () => string): string => idWithPrefix("b", mint)

/** The name a new board takes (h4): 'Board 1' on the first open, 'Board N'
 *  from the + — the first N no board of the session wears. */
export const nextBoardName = (taken: readonly (string | undefined)[]): string => {
  const names = new Set(taken)
  let n = 1
  while (names.has(`Board ${n}`)) n += 1
  return `Board ${n}`
}

/** The patch that starts a board: `create` makes starting deliberate (an
 *  unknown id without it refuses), `clear` on a fresh board is the empty
 *  stroke, and the rename gives it its drawn name. */
export const startBoard = (
  client: TendClientPort,
  address: BoardAddress | string,
  mint: () => string,
  name = "Board 1",
): { id: string; done: Promise<void> } => {
  const id = newBoardId(mint)
  return {
    id,
    done: client.patchBoard({ ...selectorOf(address), board: id, create: true, ops: [{ op: "clear" }, { op: "rename", name }] }),
  }
}

/** The owner field `board.patch` takes for an address — a bare id is a
 *  session's, the way every caller before the desk spoke. */
export const selectorOf = (
  address: BoardAddress | string,
): { session: string } | { station: string } =>
  typeof address === "string"
    ? { session: address }
    : "session" in address
      ? { session: address.session }
      : { station: address.station }
