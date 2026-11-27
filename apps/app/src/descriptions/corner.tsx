import { createContext, useContext, useState, type ReactNode } from "react"

export type Corner = { readonly at: HTMLElement | null; readonly place: (at: HTMLElement | null) => void }

const CornerContext = createContext<Corner | null>(null)

export function HeadCorner({ children }: { readonly children: ReactNode }) {
  const [at, place] = useState<HTMLElement | null>(null)
  return <CornerContext.Provider value={{ at, place }}>{children}</CornerContext.Provider>
}

export const useCorner = (): Corner | null => useContext(CornerContext)
