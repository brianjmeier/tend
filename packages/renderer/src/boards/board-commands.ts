import type { BoardAddress, TendClientPort } from "../../../protocol/src/client"

export const idWithPrefix = (prefix: string, mint: () => string): string =>
  `${prefix}-${mint()}`

export const newBoardId = (mint: () => string): string => idWithPrefix("b", mint)

export const nextBoardName = (taken: readonly (string | undefined)[]): string => {
  const names = new Set(taken)
  let n = 1
  while (names.has(`Board ${n}`)) n += 1
  return `Board ${n}`
}

export const startBoard = (
  client: TendClientPort,
  address: BoardAddress | string,
  mint: () => string,
  name: string,
): { id: string; done: Promise<void> } => {
  const id = newBoardId(mint)
  return {
    id,
    done: client.patchBoard({ ...selectorOf(address), board: id, create: true, ops: [{ op: "clear" }, { op: "rename", name }] }),
  }
}

export const selectorOf = (
  address: BoardAddress | string,
): { session: string } | { station: string } => {
  if (typeof address === "string") return { session: address }
  if ("session" in address) return { session: address.session }
  return { station: address.station }
}
