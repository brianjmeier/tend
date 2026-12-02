import { createContext, useContext } from "react"

export type Holds = "a card" | "no card"

export const HoldsContext = createContext<Holds>("no card")

export const useHolds = (): Holds => useContext(HoldsContext)

export const NAMED_CARDS = "[data-card], [data-card-rest]"

export const CARDS = "[data-ask], [data-drawing-card], [data-kit-card], [data-tendies]"

export const heldOn = (world: HTMLElement): readonly HTMLElement[] => [...world.querySelectorAll<HTMLElement>(`${NAMED_CARDS}, ${CARDS}`)]
