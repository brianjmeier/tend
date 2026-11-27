import { render } from "@testing-library/react"

import { FIXTURE_NOW } from "../../../../packages/view/src/fake"
import { manualClock } from "../../../../packages/world/src/fake"
import type { Act, Data } from "../../../../packages/view/src/index"
import { TimersContext } from "../../src/kit/timers"
import { Description } from "../../src/descriptions/description"
import { LiveData } from "../../src/descriptions/live"
import { IN_THE_WINDOW, OverlaysIn } from "../../src/descriptions/place"

export type Seen = { readonly acts: Act[]; readonly said: string[] }

export const drawnLive = (text: string, data: Data) => {
  const seen: Seen = { acts: [], said: [] }
  const view = render(
    <TimersContext.Provider value={manualClock(0)}>
      <LiveData live={{ data, now: FIXTURE_NOW, act: (act) => void seen.acts.push(act) }}>
        <OverlaysIn place={IN_THE_WINDOW}>
          <Description text={text} onDo={({ what }) => void seen.said.push(what)} />
        </OverlaysIn>
      </LiveData>
    </TimersContext.Provider>,
  )
  return { view, seen }
}
