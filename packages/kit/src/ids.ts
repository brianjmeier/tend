import { createContext, useContext } from "react"

export const IdsContext = createContext<(() => string) | null>(null)

export const useMintId = (): (() => string) => {
  const mint = useContext(IdsContext)
  if (mint === null) throw new Error("IdsContext.Provider is required at the renderer root.")
  return mint
}
