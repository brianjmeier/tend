import { render } from "@testing-library/react"

import { manualClock } from "../../../../../packages/world/src/fake"
import { TimersContext } from "../../kit/timers"
import { Description, type Done } from "../description"
import { IN_THE_WINDOW, OverlaysIn } from "../place"

export const drawnPressing = (text: string, onDo: (what: string, done: Done) => void) =>
  render(
    <TimersContext.Provider value={manualClock(0)}>
      <OverlaysIn place={IN_THE_WINDOW}>
        <Description text={text} onDo={onDo} />
      </OverlaysIn>
    </TimersContext.Provider>,
  )

export const drawnFrom = (text: string) => drawnPressing(text, () => {})

export const problemsOf = (view: ReturnType<typeof drawnFrom>): readonly string[] =>
  view.queryAllByRole("listitem").filter((item) => item.closest("[data-problems]") !== null).map((item) => item.textContent ?? "")
