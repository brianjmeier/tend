import { createContext, useContext, type ReactNode } from "react"

import type { TendyId } from "../../../../packages/protocol/src/index"

export type Arranged = "grid" | "list"

export type Surfaces = { readonly conversation: (tendy: TendyId, started: ReactNode) => ReactNode }

export const Arranging = createContext<Arranged | null>(null)

export const FootRoom = createContext<number | null>(null)

export const Surfacing = createContext<Surfaces | null>(null)

const held = <T,>(value: T | null, words: string): T => {
  if (value === null) throw new Error(words)
  return value
}

export const useArranged = (): Arranged => held(useContext(Arranging), "How a board is arranged is handed in where it is drawn.")

export const useFootRoom = (): number => held(useContext(FootRoom), "The room a region's foot takes is handed in where it is drawn.")

export const useSurfaces = (): Surfaces => held(useContext(Surfacing), "What a conversation draws is handed in where it is drawn.")

const NO_CONVERSATION: Surfaces = { conversation: () => null }

export function InADescription({ children }: { readonly children: ReactNode }) {
  return (
    <Surfacing.Provider value={NO_CONVERSATION}>
      <Arranging.Provider value="grid">
        <FootRoom.Provider value={0}>{children}</FootRoom.Provider>
      </Arranging.Provider>
    </Surfacing.Provider>
  )
}
