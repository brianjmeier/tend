import { render } from "@testing-library/react"
import type { ReactNode } from "react"

import { manualClock } from "../../../../packages/world/src/fake"
import { TimersContext } from "../../src/kit/timers"
import { Description, type Pressed } from "../../src/descriptions/description"
import { IN_THE_WINDOW, OverlaysIn } from "../../src/descriptions/place"
import { OwnFrame } from "../../src/descriptions/frame-state"

export function Timed({ children }: { readonly children: ReactNode }) {
  return <TimersContext.Provider value={manualClock(0)}>{children}</TimersContext.Provider>
}

const placed = (text: string, onDo: (pressed: Pressed) => void) => (
  <OverlaysIn place={IN_THE_WINDOW}>
    <OwnFrame>
      <Description text={text} onDo={onDo} />
    </OwnFrame>
  </OverlaysIn>
)

export const drawnPressing = (text: string, onDo: (pressed: Pressed) => void) => render(placed(text, onDo), { wrapper: Timed })

export const redrawnPressing = (text: string, onDo: (pressed: Pressed) => void) => {
  const view = drawnPressing(text, onDo)
  return { ...view, redraw: (next: string) => view.rerender(placed(next, onDo)) }
}

export const drawnFrom = (text: string) => drawnPressing(text, () => {})

export const problemsOf = (view: ReturnType<typeof drawnFrom>): readonly string[] =>
  view.queryAllByRole("listitem").filter((item) => item.closest("[data-problems]") !== null).map((item) => item.textContent ?? "")
