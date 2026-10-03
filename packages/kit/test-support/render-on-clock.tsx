
import { act, render, type RenderResult } from "../../renderer/test-support/render"
import type { ReactElement, ReactNode } from "react"

import { TimersContext, type KitTimers } from "../src/clock"
import { TipDelayContext } from "../src/tip"
import { manualClock, type ManualClock } from "./manual-timers"

export type KitStanding = {
  readonly timers?: KitTimers
  readonly tipDelay?: number
}

export const standKit = (element: ReactElement, standing: KitStanding = {}): ReactElement => {
  let tree = element
  if (standing.tipDelay !== undefined) tree = <TipDelayContext.Provider value={standing.tipDelay}>{tree}</TipDelayContext.Provider>
  if (standing.timers !== undefined) tree = <TimersContext.Provider value={standing.timers}>{tree}</TimersContext.Provider>
  return tree
}

export type ClockedView = {
  readonly view: RenderResult
  readonly clock: ManualClock
  readonly rerender: (next: ReactElement) => void
  readonly advance: (ms: number) => void
  readonly advanceSettled: (ms: number) => Promise<void>
}

export const renderOnClock = (
  element: ReactElement,
  options: { readonly tipDelay?: number; readonly mount?: (tree: ReactElement) => RenderResult } = {},
): ClockedView => {
  const clock = manualClock()
  const stand = (next: ReactNode) => standKit(<>{next}</>, { timers: clock.timers, tipDelay: options.tipDelay })
  const view = (options.mount ?? render)(stand(element))
  const rerender = (next: ReactNode) => { act(() => view.rerender(stand(next))) }
  return {
    view: { ...view, rerender },
    clock,
    rerender,
    advance: (ms) => { act(() => clock.advance(ms)) },
    advanceSettled: (ms) => act(async () => clock.advance(ms)),
  }
}
