import { render } from "@testing-library/react"
import type { ReactNode } from "react"

import { fakeClient } from "../../../../packages/client/src/fake"
import { FIXTURE_NOW, fixture } from "../../../../packages/view/src/fake"
import { homeOf } from "../../../../packages/view/src/index"
import { manualClock } from "../../../../packages/world/src/fake"
import { TimersContext } from "../../src/kit/timers"
import { actsOf } from "../../src/descriptions/acts"
import { answersOn } from "../../src/answers"
import { Surface, type Ports, type Pressed } from "../../src/descriptions/description"
import { GARDEN_IN_VIEW } from "../../src/descriptions/live"
import { portsFor } from "./ports"

export function Timed({ children }: { readonly children: ReactNode }) {
  return <TimersContext.Provider value={manualClock(0)}>{children}</TimersContext.Provider>
}

const FIXTURE = fixture()

const FIXTURE_HOME = homeOf(FIXTURE)

const ANSWERED = actsOf(() => undefined, answersOn(fakeClient({ live: [], reachable: true, stream: [], script: {} }).call))

export const pressingPorts = (onDo: (pressed: Pressed) => void): Ports => {
  if (FIXTURE_HOME === null) throw new Error("the fixture has a Home")
  return portsFor({ data: FIXTURE, now: FIXTURE_NOW, here: FIXTURE_HOME.id, inView: GARDEN_IN_VIEW, act: ANSWERED }, onDo)
}

export const drawnPressing = (text: string, onDo: (pressed: Pressed) => void) => render(<Surface text={text} ports={pressingPorts(onDo)} />)

export const redrawnPressing = (text: string, onDo: (pressed: Pressed) => void) => {
  const ports = pressingPorts(onDo)
  const view = render(<Surface text={text} ports={ports} />)
  return { ...view, redraw: (next: string) => view.rerender(<Surface text={next} ports={ports} />) }
}

export const drawnFrom = (text: string) => drawnPressing(text, () => {})

export const problemsOf = (view: ReturnType<typeof drawnFrom>): readonly string[] =>
  view.queryAllByRole("listitem").filter((item) => item.closest("[data-problems]") !== null).map((item) => item.textContent ?? "")
