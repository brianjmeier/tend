import { render } from "@testing-library/react"

import { FIXTURE_NOW } from "../../../../../packages/view/src/fake"
import type { Act, Data } from "../../../../../packages/view/src/index"
import { Description } from "../description"
import { LiveData } from "../live"

export type Seen = { readonly acts: Act[]; readonly said: string[] }

export const drawnLive = (text: string, data: Data) => {
  const seen: Seen = { acts: [], said: [] }
  const view = render(
    <LiveData live={{ data, now: FIXTURE_NOW, act: (act) => void seen.acts.push(act) }}>
      <Description text={text} onDo={(what) => void seen.said.push(what)} />
    </LiveData>,
  )
  return { view, seen }
}
