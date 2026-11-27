import { render } from "@testing-library/react"
import type { ReactNode } from "react"

import { manualClock } from "../../../../packages/world/src/fake"
import { TimersContext } from "../../src/kit/timers"
import { Description, type Pressed } from "../../src/descriptions/description"
import { IN_THE_WINDOW, OverlaysIn } from "../../src/descriptions/place"

export function Timed({ children }: { readonly children: ReactNode }) {
  return <TimersContext.Provider value={manualClock(0)}>{children}</TimersContext.Provider>
}

export const drawnPressing = (text: string, onDo: (pressed: Pressed) => void) =>
  render(
    <OverlaysIn place={IN_THE_WINDOW}>
      <Description text={text} onDo={onDo} />
    </OverlaysIn>,
    { wrapper: Timed },
  )

export const drawnFrom = (text: string) => drawnPressing(text, () => {})

export const problemsOf = (view: ReturnType<typeof drawnFrom>): readonly string[] =>
  view.queryAllByRole("listitem").filter((item) => item.closest("[data-problems]") !== null).map((item) => item.textContent ?? "")
