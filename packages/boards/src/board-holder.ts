import type { BoardTarget } from "./board-geometry"

export type BoardHolder = { readonly session: string } | { readonly station: string }

export const sameHolder = (a: BoardHolder, b: BoardHolder): boolean =>
  "session" in a ? "session" in b && a.session === b.session : "station" in b && a.station === b.station

export const holderKey = (holder: BoardHolder): string =>
  "session" in holder ? `session:${holder.session}` : `station:${holder.station}`

export const holderOfTarget = (to: BoardTarget): BoardHolder =>
  to.session === undefined ? { station: to.station } : { session: to.session }

export const targetOn = (holder: BoardHolder, board: string): BoardTarget =>
  "session" in holder ? { session: holder.session, board } : { station: holder.station, board }

export const namesSomething = (value: unknown): value is string => typeof value === "string" && value.length > 0

export const boardHolderIn = (value: unknown): BoardHolder | undefined => {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return undefined
  const { session, station } = value as Record<string, unknown>
  if (namesSomething(session) && station === undefined) return { session }
  if (namesSomething(station) && session === undefined) return { station }
  return undefined
}

export type BoardRef = { readonly holder: BoardHolder; readonly board: string }

export const boardRefOf = (to: BoardTarget): BoardRef => ({ holder: holderOfTarget(to), board: to.board })

export const targetOfRef = (ref: BoardRef): BoardTarget => targetOn(ref.holder, ref.board)

export const boardRefKey = (ref: BoardRef): string => `${holderKey(ref.holder)}/${ref.board}`

export const sameBoardRef = (a: BoardRef, b: BoardRef): boolean => sameHolder(a.holder, b.holder) && a.board === b.board

export const boardRefIn = (value: unknown): BoardRef | undefined => {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return undefined
  const { holder, board } = value as Record<string, unknown>
  const held = boardHolderIn(holder)
  return held !== undefined && namesSomething(board) ? { holder: held, board } : undefined
}
