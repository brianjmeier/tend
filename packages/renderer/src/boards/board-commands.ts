import type { BoardAddress, TendClientPort } from "../../../protocol/src/client"

/** A fresh board id, client-side: short, unique enough for one session's
 *  handful of boards, and speakable in the strip until it is named. */
export const newBoardId = (): string =>
  `b-${Math.random().toString(36).slice(2, 8).padEnd(6, "0")}`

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
  name = "Board 1",
): { id: string; done: Promise<void> } => {
  const id = newBoardId()
  return {
    id,
    done: client.patchBoard({ ...selectorOf(address), board: id, create: true, ops: [{ op: "clear" }, { op: "rename", name }] }),
  }
}

/** The owner field `board.patch` takes for an address — a bare id is a
 *  session's, the way every caller before the desk spoke. */
export const selectorOf = (
  address: BoardAddress | string,
): { session: string } | { context: string } =>
  typeof address === "string"
    ? { session: address }
    : "session" in address
      ? { session: address.session }
      : { context: address.context }
