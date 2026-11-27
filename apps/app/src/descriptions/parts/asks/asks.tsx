import { useState } from "react"

import { Asks } from "../../../../../../packages/kit/src/parts/asks/asks"
import type { TendyId } from "../../../../../../packages/protocol/src/index"
import { tendyAsks } from "../../../../../../packages/view/src/asks"
import type { AskView, Data } from "../../../../../../packages/view/src/index"
import { StateDot } from "../../../kit/primitives"
import { neededOfAsk, Reading, tendyIn, type Live } from "../../live"
import { Decided } from "../decision/decision"
import { drawn } from "../drawing"
import { NeedLine } from "../need/need"
import { PressButton } from "../press/press"

type Reach = "own" | "inside"

type Waiting = { readonly own: readonly AskView[]; readonly inside: readonly AskView[] }

const NOT_HERE = { words: "The garden in view is not here.", id: null }

const helpersOf = (data: Data, tendy: TendyId): readonly TendyId[] => data.tendies.filter((one) => one.parent === tendy && one.helping !== null).map((one) => one.id)

const insideOf = (data: Data, tendy: TendyId, skip: ReadonlySet<TendyId>): readonly TendyId[] =>
  data.tendies.filter((one) => one.parent === tendy && !skip.has(one.id)).flatMap((one) => [one.id, ...insideOf(data, one.id, skip)])

const waitingIn = (live: Live, reach: Reach): Waiting | null => {
  const tendy = tendyIn(live.data, live.here)
  if (tendy === null) return null
  const own = [tendy.id, ...helpersOf(live.data, tendy.id)]
  const asksOf = (ids: readonly TendyId[]) => ids.flatMap((id) => tendyAsks(live.data, id, live.now))
  return { own: asksOf(own), inside: reach === "inside" ? asksOf(insideOf(live.data, tendy.id, new Set(own))) : [] }
}

function Closed({ ask, onOpen }: { readonly ask: AskView; readonly onOpen: () => void }) {
  return (
    <div data-asks-line={ask.title} className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5 rounded-card border border-line bg-card px-3 py-2.5">
      <StateDot state="needs" size={8} className="" />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="text-ui font-semibold text-ink [overflow-wrap:anywhere]">{ask.title}</span>
        <span className="text-meta text-muted">{ask.who.name} asks</span>
      </span>
      <PressButton look="plain" glyph="chevron_d" word="Open" onPress={onOpen} />
    </div>
  )
}

function Waits({ waiting, live }: { readonly waiting: Waiting; readonly live: Live }) {
  const [opened, setOpened] = useState<ReadonlySet<string>>(new Set())
  if (waiting.own.length + waiting.inside.length === 0) return null
  const isOpen = (ask: AskView, at: number) => at === 0 || opened.has(ask.key)
  return (
    <section data-asks="" className="flex min-w-0 flex-col gap-3">
      {waiting.own.map((ask, at) => (isOpen(ask, at) ? <Decided key={ask.key} ask={ask.ask} /> : <Closed key={ask.key} ask={ask} onOpen={() => setOpened(new Set([...opened, ask.key]))} />))}
      {waiting.inside.length === 0 ? null : (
        <div className="flex min-w-0 flex-col">
          {waiting.inside.map((ask) => (
            <NeedLine key={ask.key} need={neededOfAsk(ask)} live={live} />
          ))}
        </div>
      )}
    </section>
  )
}

export const DrawnAsks = drawn(Asks, ({ props }) => (
  <Reading find={(live) => waitingIn(live, props.reach)} missing={NOT_HERE}>
    {(waiting, live) => <Waits waiting={waiting} live={live} />}
  </Reading>
))
