import { createContext, useContext } from "react"

/** A fresh id for this renderer's own use. `crypto.randomUUID` is only
 *  there in a secure context, and the phone harness on a LAN address is
 *  not one. */
export const mintId = (): string =>
  typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : Math.random().toString(36).slice(2)

export const IdsContext = createContext<(() => string) | null>(null)

export const useMintId = (): (() => string) => {
  const mint = useContext(IdsContext)
  if (mint === null) throw new Error("IdsContext.Provider is required at the renderer root.")
  return mint
}
