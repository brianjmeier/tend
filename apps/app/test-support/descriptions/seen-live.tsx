import { render } from "@testing-library/react"
import type { ReactNode } from "react"

import { TendyId, ToolkitId } from "../../../../packages/protocol/src/index"
import { FIXTURE_NOW } from "../../../../packages/view/src/fake"
import type { Call } from "../../../../packages/client/src/index"
import { fakeClient } from "../../../../packages/client/src/fake"
import { homeOf, type Data } from "../../../../packages/view/src/index"
import { actsOf, type Act, type Acts } from "../../src/descriptions/acts"
import { answersOn } from "../../src/answers"
import { Description } from "../../src/descriptions/description"
import { GARDEN_IN_VIEW, LiveData } from "../../src/descriptions/live"
import { IN_THE_WINDOW, OverlaysIn } from "../../src/descriptions/place"
import { SeatsIn } from "../../src/descriptions/seats"
import { WINDOW_REACH } from "../../src/kit/offered"
import { Reached } from "../reach"
import { Timed } from "./seen"
import { OwnFrame } from "../../src/descriptions/frame-state"

export type Seen = { readonly acts: Act[]; readonly said: string[] }

const HOMELESS = "the fixture has a Home"

const homeIn = (data: Data): TendyId => {
  const home = homeOf(data)
  if (home === null) throw new Error(HOMELESS)
  return home.id
}

export const recordedActs = (call: Call): { readonly acts: Acts; readonly seen: Act[] } => {
  const seen: Act[] = []
  const answered = actsOf(() => undefined, answersOn(call))
  return {
    seen,
    acts: (act) => {
      seen.push(act)
      return answered(act)
    },
  }
}

const UNSCRIPTED = fakeClient({ live: [], reachable: true, stream: [], script: {} }).call

export const talkShownFor = (tendy: TendyId): ReactNode => <p data-talk-seat={tendy}>Talk with {tendy}</p>

export const stopShownFor = (tendy: TendyId): ReactNode => <p data-stop-seat={tendy}>Stop {tendy}</p>

export const drawnLiveAt = (text: string, data: Data, here: TendyId) => {
  const recorded = recordedActs(UNSCRIPTED)
  const seen: Seen = { acts: recorded.seen, said: [] }
  const view = render(
    <Reached reach={WINDOW_REACH}>
      <LiveData live={{ data, now: FIXTURE_NOW, here, inView: GARDEN_IN_VIEW, act: recorded.acts }}>
        <SeatsIn seats={{ talk: talkShownFor, stop: stopShownFor, outlet: () => <p>The page's own</p>, theme: () => <p>The page's theme</p>, toast: () => null }}>
          <OverlaysIn place={IN_THE_WINDOW}>
            <OwnFrame>
              <Description text={text} onDo={({ what }) => void seen.said.push(what)} />
            </OwnFrame>
          </OverlaysIn>
        </SeatsIn>
      </LiveData>
    </Reached>,
    { wrapper: Timed },
  )
  return { view, seen }
}

export const drawnLive = (text: string, data: Data) => drawnLiveAt(text, data, homeIn(data))

export const WREN = TendyId.spelled("t-tidal-wren")

export const MOSS_GARDEN = TendyId.spelled("t-moss")

export const wrenHelpsMoss = (data: Data): Data => ({ ...data, tendies: data.tendies.map((one) => (one.id === WREN ? { ...one, helping: ToolkitId.spelled("safety-rules") } : one)) })
