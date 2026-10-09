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

const namesSomething = (value: unknown): value is string => typeof value === "string" && value.length > 0

export const boardHolderIn = (value: unknown): BoardHolder | undefined => {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return undefined
  const { session, station } = value as Record<string, unknown>
  if (namesSomething(session) && station === undefined) return { session }
  if (namesSomething(station) && session === undefined) return { station }
  return undefined
}
