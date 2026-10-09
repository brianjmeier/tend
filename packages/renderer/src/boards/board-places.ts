import type { BoardTarget } from "../../../boards/src/board-geometry"

export type PlaceHolder = { readonly session: string } | { readonly station: string }

export type PlaceView = { readonly x: number; readonly y: number; readonly scale: number }

export type BoardPlace = {
  readonly holder: PlaceHolder
  readonly board: string
  readonly page: string | null
  readonly view: PlaceView | null
}

export type PlaceTrail = { readonly entries: readonly BoardPlace[]; readonly at: number }

export const EMPTY_TRAIL: PlaceTrail = { entries: [], at: -1 }

export const TRAIL_CAP = 50

export const sameHolder = (a: PlaceHolder, b: PlaceHolder): boolean =>
  "session" in a ? "session" in b && a.session === b.session : "station" in b && a.station === b.station

const samePlace = (a: BoardPlace, b: BoardPlace): boolean => sameHolder(a.holder, b.holder) && a.board === b.board

export const holderOfTarget = (to: BoardTarget): PlaceHolder =>
  to.session === undefined ? { station: to.station } : { session: to.session }

export const placeOfTarget = (to: BoardTarget): BoardPlace => ({
  holder: holderOfTarget(to),
  board: to.board,
  page: to.shape ?? null,
  view: null,
})

const pushed = (trail: PlaceTrail, place: BoardPlace): PlaceTrail => {
  const entries = [...trail.entries.slice(0, trail.at + 1), place].slice(-TRAIL_CAP)
  return { entries, at: entries.length - 1 }
}

const settled = (trail: PlaceTrail, here: BoardPlace): PlaceTrail => {
  const standing = trail.entries[trail.at]
  if (standing === undefined || !samePlace(standing, here)) return pushed(trail, here)
  return { entries: trail.entries.map((entry, index) => (index === trail.at ? here : entry)), at: trail.at }
}

export const went = (trail: PlaceTrail, here: BoardPlace | null, to: BoardPlace): PlaceTrail =>
  pushed(here === null ? trail : settled(trail, here), to)

export const stepped = (
  trail: PlaceTrail,
  here: BoardPlace | null,
  delta: -1 | 1,
  live: (place: BoardPlace) => boolean,
): { readonly trail: PlaceTrail; readonly place: BoardPlace } | null => {
  const standing = here === null ? trail : settled(trail, here)
  for (let index = standing.at + delta; index >= 0 && index < standing.entries.length; index += delta) {
    const place = standing.entries[index]!
    if (live(place)) return { trail: { entries: standing.entries, at: index }, place }
  }
  return null
}

export const peek = (trail: PlaceTrail, delta: -1 | 1, live: (place: BoardPlace) => boolean): BoardPlace | null => {
  for (let index = trail.at + delta; index >= 0 && index < trail.entries.length; index += delta) {
    const place = trail.entries[index]!
    if (live(place)) return place
  }
  return null
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

const isId = (value: unknown): value is string => typeof value === "string" && value.length > 0

const holderOf = (value: unknown): PlaceHolder | undefined => {
  if (!isRecord(value)) return undefined
  const keys = Object.keys(value)
  if (keys.length !== 1) return undefined
  if (isId(value.session)) return { session: value.session }
  if (isId(value.station)) return { station: value.station }
  return undefined
}

const viewOf = (value: unknown): PlaceView | null | undefined => {
  if (value === null) return null
  if (!isRecord(value)) return undefined
  const { x, y, scale } = value
  return [x, y, scale].every((part) => typeof part === "number" && Number.isFinite(part))
    ? { x: x as number, y: y as number, scale: scale as number }
    : undefined
}

const placeOf = (value: unknown): BoardPlace | undefined => {
  if (!isRecord(value)) return undefined
  const holder = holderOf(value.holder)
  const view = viewOf(value.view)
  if (holder === undefined || view === undefined || !isId(value.board)) return undefined
  if (value.page !== null && !isId(value.page)) return undefined
  return { holder, board: value.board, page: value.page, view }
}

export const parseTrail = (value: unknown): PlaceTrail | undefined => {
  if (!isRecord(value) || !Array.isArray(value.entries)) return undefined
  const entries = value.entries.map(placeOf)
  if (entries.some((entry) => entry === undefined)) return undefined
  const { at } = value
  if (typeof at !== "number" || !Number.isInteger(at) || at < -1 || at >= entries.length) return undefined
  const dropped = Math.max(0, entries.length - TRAIL_CAP)
  return { entries: (entries as BoardPlace[]).slice(dropped), at: Math.max(-1, at - dropped) }
}
