import { createContext, useContext } from "react"

export const OutlinedContext = createContext<ReadonlySet<string>>(new Set())

export const useOutlined = (region: string): boolean => useContext(OutlinedContext).has(region)
