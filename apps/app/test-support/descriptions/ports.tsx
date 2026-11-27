import { render } from "@testing-library/react"
import type { ReactNode } from "react"

import type { TendyId } from "../../../../packages/protocol/src/index"
import { manualClock } from "../../../../packages/world/src/fake"
import { NOTHING_COVERED } from "../../src/descriptions/covered"
import { Surface, type Ports, type Pressed } from "../../src/descriptions/description"
import type { Call } from "../../../../packages/client/src/index"
import { fakeClient } from "../../../../packages/client/src/fake"
import { answersOn } from "../../src/answers"
import { pressesOf, type Presses, type Send } from "../../src/descriptions/acts"
import type { Moment } from "../../src/descriptions/live"
import { IN_THE_WINDOW } from "../../src/descriptions/place"
import type { Seats } from "../../src/descriptions/seats"
import { WINDOW_REACH } from "../../src/kit/offered"

export const talkShownFor = (tendy: TendyId): ReactNode => <p data-talk-seat={tendy}>Talk with {tendy}</p>

export const stopShownFor = (tendy: TendyId): ReactNode => <p data-stop-seat={tendy}>Stop {tendy}</p>

export const SEEN_SEATS: Seats = { talk: talkShownFor, stop: stopShownFor, outlet: () => <p>The page's own</p>, theme: () => <p>The page's theme</p>, toast: () => null }

export const UNSCRIPTED: Call = fakeClient({ live: [], reachable: true, stream: [], script: {} }).call

export const pressPort = ({ sent, answers }: { readonly sent: Send; readonly answers: Call }): Presses => pressesOf(sent, answersOn(answers))

export const portsFor = (live: Moment, presses: Presses, told: (pressed: Pressed) => void): Ports => ({
  live,
  presses,
  told,
  seats: SEEN_SEATS,
  place: IN_THE_WINDOW,
  covered: NOTHING_COVERED,
  frame: { kind: "own" },
  offers: { folders: null, routes: null },
  surfaces: { conversation: () => null },
  arranged: "grid",
  footRoom: 0,
  reach: WINDOW_REACH,
  timers: manualClock(0),
  renaming: null,
})

export const drawnWith = (text: string, ports: Ports) => {
  const view = render(<Surface text={text} ports={ports} />)
  return { ...view, redraw: (next: string, again: Ports) => view.rerender(<Surface text={next} ports={again} />) }
}
