import type { BoardTarget } from "../../../boards/src/board-geometry"
import { boardHolderIn, holderOfTarget, sameHolder, type BoardHolder } from "../../../boards/src/board-holder"
import { parseTrail, visited, type Trail } from "../shell/history"

export type PlaceView = { readonly x: number; readonly y: number; readonly scale: number }

export type BoardPlace = {
  readonly holder: BoardHolder
  readonly board: string
  readonly page: string | null
  readonly view: PlaceView | null
}

export type PlaceTrail = Trail<BoardPlace>

const samePlace = (a: BoardPlace, b: BoardPlace): boolean => sameHolder(a.holder, b.holder) && a.board === b.board

export const placeOfTarget = (to: BoardTarget): BoardPlace => ({
  holder: holderOfTarget(to),
  board: to.board,
  page: to.shape ?? null,
  view: null,
})

export const settled = (trail: PlaceTrail, here: BoardPlace | null): PlaceTrail =>
  here === null ? trail : visited(trail, here, samePlace)

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

const isId = (value: unknown): value is string => typeof value === "string" && value.length > 0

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
  const holder = boardHolderIn(value.holder)
  const view = viewOf(value.view)
  if (holder === undefined || view === undefined || !isId(value.board)) return undefined
  if (value.page !== null && !isId(value.page)) return undefined
  return { holder, board: value.board, page: value.page, view }
}

export const parsePlaceTrail = (value: unknown): PlaceTrail | undefined => parseTrail(value, placeOf)
