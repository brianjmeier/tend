import type { ReactElement, ReactNode } from "react"
import { render, type RenderResult } from "@testing-library/react"

import { ReachContext, WINDOW_REACH, type GardenReach } from "../src/kit/offered"

export function Reached({ reach, children }: { readonly reach: GardenReach; readonly children: ReactNode }) {
  return <ReachContext.Provider value={reach}>{children}</ReachContext.Provider>
}

export function OnTheMac({ children }: { readonly children: ReactNode }) {
  return <Reached reach={WINDOW_REACH}>{children}</Reached>
}

export const renderOnTheMac = (ui: ReactElement): RenderResult => render(ui, { wrapper: OnTheMac })
