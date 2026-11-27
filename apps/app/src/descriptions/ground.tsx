import { createContext, useContext } from "react"

export type Ground = "paper" | "chrome"

export const GroundIs = createContext<Ground>("paper")

export const useGround = (): Ground => useContext(GroundIs)
