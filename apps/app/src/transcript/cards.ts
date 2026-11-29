import { createContext, useContext } from "react"

export type CardsBeside = {
  readonly nameOf: (region: string) => string | null
  readonly light: (region: string | null) => void
  readonly go: (region: string) => void
}

export const CardsContext = createContext<CardsBeside | null>(null)

export const useCardsBeside = (): CardsBeside | null => useContext(CardsContext)
