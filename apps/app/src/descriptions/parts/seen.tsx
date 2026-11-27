import { render } from "@testing-library/react"

import { manualClock } from "../../../../../packages/world/src/fake"
import { TimersContext } from "../../kit/timers"
import { Description, type Done } from "../description"

export const drawnPressing = (text: string, onDo: (what: string, done: Done) => void) =>
  render(
    <TimersContext.Provider value={manualClock(0)}>
      <Description text={text} onDo={onDo} />
    </TimersContext.Provider>,
  )

export const drawnFrom = (text: string) => drawnPressing(text, () => {})

export const problemsOf = (view: ReturnType<typeof drawnFrom>): readonly string[] =>
  view.queryAllByRole("listitem").filter((item) => item.closest("[data-problems]") !== null).map((item) => item.textContent ?? "")
