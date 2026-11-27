import { createContext, useContext } from "react"

import type { Acts } from "../descriptions/acts"

export const Acting = createContext<Acts | null>(null)

export const useActs = (): Acts => {
  const acts = useContext(Acting)
  if (acts === null) throw new Error("A region acts through the acts handed in where it is drawn.")
  return acts
}
