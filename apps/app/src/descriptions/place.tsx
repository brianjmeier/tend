import { createContext, useContext, type ComponentType, type ReactNode } from "react"

import { WindowMenu, type Listed } from "./parts/menu/listed"
import { WindowCover, type Covering } from "./parts/overlay/covering"

export type Place = {
  readonly Cover: ComponentType<Covering>
  readonly Menu: ComponentType<Listed>
  readonly toast: { readonly at: string; readonly placed: string }
}

export const IN_THE_WINDOW: Place = {
  Cover: WindowCover,
  Menu: WindowMenu,
  toast: { at: "window", placed: "fixed left-1/2 top-14 z-[var(--z-dialog)] w-max max-w-[calc(100%-24px)] -translate-x-1/2" },
}

const Placed = createContext<Place | null>(null)

export const NO_PLACE = "Where a description's overlays mount is handed in where the description is drawn."

export function OverlaysIn({ place, children }: { readonly place: Place; readonly children: ReactNode }) {
  return <Placed.Provider value={place}>{children}</Placed.Provider>
}

export const usePlace = (): Place => {
  const place = useContext(Placed)
  if (place === null) throw new Error(NO_PLACE)
  return place
}

export function Cover(covering: Covering) {
  const { Cover: Placed } = usePlace()
  return <Placed {...covering} />
}
