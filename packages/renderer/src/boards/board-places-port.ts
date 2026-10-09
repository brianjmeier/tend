import { createContext, useContext } from "react"

import type { BoardTarget } from "../../../boards/src/board-geometry"
import type { BoardPlace } from "./board-places"

export type PlaceLanding = { readonly place: BoardPlace; readonly nonce: number }

export type PlaceStep = { readonly label: string; readonly go: () => void }

export type FollowHow = "here" | "window"

export type BoardPlacesPort = {
  readonly landing: PlaceLanding | null
  readonly over: string | null
  readonly back: PlaceStep | null
  readonly forward: PlaceStep | null
  readonly landed: (nonce: number) => void
  readonly attach: (here: () => BoardPlace | null) => () => void
  readonly follow: (to: BoardTarget, how: FollowHow) => string | null
  readonly switched: (from: BoardPlace, to: BoardPlace) => void
}

export const BoardPlaces = createContext<BoardPlacesPort | null>(null)

export const useBoardPlaces = (): BoardPlacesPort | null => useContext(BoardPlaces)
