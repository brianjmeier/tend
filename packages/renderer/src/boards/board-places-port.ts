import { createContext, useContext } from "react"

import type { BoardTarget } from "../../../boards/src/board-geometry"
import type { BoardHolder } from "../../../boards/src/board-holder"
import type { BoardGoHow, BoardStep } from "../../../kit/src/board"
import type { BoardPlace } from "./board-places"

export type PlaceLanding = { readonly place: BoardPlace; readonly nonce: number }

export type PlaceStep = BoardStep

export type FollowHow = BoardGoHow

export type BoardPlacesPort = {
  readonly landing: PlaceLanding | null
  readonly shows: BoardHolder | null
  readonly back: PlaceStep | null
  readonly forward: PlaceStep | null
  readonly landed: (nonce: number) => void
  readonly attach: (here: () => BoardPlace | null) => () => void
  readonly follow: (to: BoardTarget, how: FollowHow) => void
  readonly switched: (from: BoardPlace, to: BoardPlace) => void
}

export const BoardPlaces = createContext<BoardPlacesPort | null>(null)

export const useBoardPlaces = (): BoardPlacesPort | null => useContext(BoardPlaces)
