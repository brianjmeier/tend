import type { ReactNode } from "react"

import { InBox } from "./parts/overlay/covering"

export type Place = { readonly at: "window" | "box" }

export const IN_THE_WINDOW: Place = { at: "window" }

export function OverlaysIn({ place, children }: { readonly place: Place; readonly children: ReactNode }) {
  return <InBox value={place.at === "box"}>{children}</InBox>
}
