import { createContext } from "react"

export type RunningOn = { readonly program: string; readonly kind: string | null }

export const RunningOnContext = createContext<RunningOn | null>(null)
