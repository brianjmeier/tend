/**
 * The one way a test stands the kit's injected time over a tree (REL-02):
 * its timers (`clock.ts`) and its tip delay (`tip.tsx`). Nothing here
 * touches a global; a surface under the tree schedules on what is stood
 * over it, and a test moves that clock by hand.
 *
 *   const { view, advance } = renderOnClock(<Wait busy />)
 *   advance(WAIT_DELAY_MS)          // inside React's act
 *
 *   render(standKit(<Tip …/>, { tipDelay: 0 }))   // the delay alone
 */

import { act, render, type RenderResult } from "../../renderer/test-support/render"
import type { ReactElement, ReactNode } from "react"

import { TimersContext, type KitTimers } from "../src/clock"
import { TipDelayContext } from "../src/tip"
import { manualClock, type ManualClock } from "./manual-timers"

export type KitStanding = {
  /** The timers the tree schedules on; the window's when absent. */
  readonly timers?: KitTimers
  /** How long a tip waits for a resting pointer; the product's when absent. */
  readonly tipDelay?: number
}

/** The element under the kit's providers for what `standing` names, and
 *  under nothing else. */
export const standKit = (element: ReactElement, standing: KitStanding = {}): ReactElement => {
  let tree = element
  if (standing.tipDelay !== undefined) tree = <TipDelayContext.Provider value={standing.tipDelay}>{tree}</TipDelayContext.Provider>
  if (standing.timers !== undefined) tree = <TimersContext.Provider value={standing.timers}>{tree}</TimersContext.Provider>
  return tree
}

export type ClockedView = {
  readonly view: RenderResult
  /** The clock the tree schedules on; moves only through `advance`. */
  readonly clock: ManualClock
  /** Render the next element on the same clock, inside React's act. */
  readonly rerender: (next: ReactElement) => void
  /** Move the clock on inside React's act, so what the tick sets shows. */
  readonly advance: (ms: number) => void
  /** The same, in an async act: what the tick starts (a reload's promise
   *  chain) settles before it returns. */
  readonly advanceSettled: (ms: number) => Promise<void>
}

/** Render `element` on a manual clock of its own. `mount` is how the
 *  wrapped tree is rendered when a suite prepares more than the tree
 *  (remembered preferences, say); `render` unless given. */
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
