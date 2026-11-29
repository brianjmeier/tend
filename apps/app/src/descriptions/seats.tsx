import { createContext, useContext, type ReactNode } from "react"

import type { TendyId } from "../../../../packages/protocol/src/index"
import type { Stored } from "../stored/stored"

export type Seat = (tendy: TendyId) => ReactNode

export type Talking = { readonly open: () => void; readonly fold: (() => void) | null }

export type Asked = "shown" | "left to the garden"

export type Beside = { readonly talk: ((tendy: TendyId, asked: Asked) => ReactNode) | null; readonly drawn: (tendy: TendyId, talking: Talking) => () => void; readonly stored: Stored }

const NOT_KEPT = "Nothing is kept for this view outside the window it is drawn in."

export const UNSTORED: Stored = {
  read: async () => ({ kind: "refused", why: NOT_KEPT }),
  write: async () => NOT_KEPT,
  follow: (_key, heard) => {
    heard({ kind: "refused", why: NOT_KEPT })
    return () => {}
  },
}

export const NOTHING_BESIDE: Beside = { talk: null, drawn: () => () => {}, stored: UNSTORED }

export type Seats = { readonly beside: Beside; readonly outlet: () => ReactNode; readonly theme: () => ReactNode; readonly toast: () => ReactNode }

const Seated = createContext<Seats | null>(null)

export const NO_SEATS = "What a description's talk seat holds is handed in where the description is drawn."

export function SeatsIn({ seats, children }: { readonly seats: Seats; readonly children: ReactNode }) {
  return <Seated.Provider value={seats}>{children}</Seated.Provider>
}

export const useSeats = (): Seats => {
  const seats = useContext(Seated)
  if (seats === null) throw new Error(NO_SEATS)
  return seats
}
