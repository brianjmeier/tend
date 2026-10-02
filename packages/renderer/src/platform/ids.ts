import { createContext, useContext } from "react"

/** A fresh id for this renderer's own use. `crypto.randomUUID` is only
 *  there in a secure context, and the phone harness on a LAN address is
 *  not one. */
export const mintId = (): string =>
  typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : Math.random().toString(36).slice(2)

/** Where the surfaces under it draw their ids from: the window's own,
 *  unless a test (or a harness) stands a counted source over them. */
export const IdsContext = createContext<() => string>(mintId)

export const useMintId = (): (() => string) => useContext(IdsContext)
