import { render } from "@testing-library/react"

import { TendyId, ToolkitId } from "../../../../packages/protocol/src/index"
import { FIXTURE_NOW } from "../../../../packages/view/src/fake"
import type { Call } from "../../../../packages/client/src/index"
import { fakeClient } from "../../../../packages/client/src/fake"
import { homeOf, type Data } from "../../../../packages/view/src/index"
import { actsOf, type Act, type Acts } from "../../src/descriptions/acts"
import { answersOn } from "../../src/answers"
import { Surface } from "../../src/descriptions/description"
import { GARDEN_IN_VIEW } from "../../src/descriptions/live"
import { portsFor } from "./ports"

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

export const drawnLiveAt = (text: string, data: Data, here: TendyId) => {
  const recorded = recordedActs(UNSCRIPTED)
  const seen: Seen = { acts: recorded.seen, said: [] }
  const view = render(<Surface text={text} ports={portsFor({ data, now: FIXTURE_NOW, here, inView: GARDEN_IN_VIEW, act: recorded.acts }, ({ what }) => void seen.said.push(what))} />)
  return { view, seen }
}

export const drawnLive = (text: string, data: Data) => drawnLiveAt(text, data, homeIn(data))

export const WREN = TendyId.spelled("t-tidal-wren")

export const MOSS_GARDEN = TendyId.spelled("t-moss")

export const wrenHelpsMoss = (data: Data): Data => ({ ...data, tendies: data.tendies.map((one) => (one.id === WREN ? { ...one, helping: ToolkitId.spelled("safety-rules") } : one)) })
