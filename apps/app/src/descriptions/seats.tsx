import { createContext, useContext, type ReactNode } from "react"

import type { TendyId } from "../../../../packages/protocol/src/index"

export type Seat = (tendy: TendyId) => ReactNode

export type Beside = { readonly talk: Seat | null; readonly shown: (tendy: TendyId) => boolean; readonly drawn: (tendy: TendyId, focus: () => void) => () => void }

export const NOTHING_BESIDE: Beside = { talk: null, shown: () => false, drawn: () => () => {} }

export type Seats = { readonly talk: Seat | null; readonly beside: Beside; readonly stop: Seat | null; readonly outlet: () => ReactNode; readonly theme: () => ReactNode; readonly toast: () => ReactNode }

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
