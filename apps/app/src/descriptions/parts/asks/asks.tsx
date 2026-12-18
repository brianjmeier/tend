import { useLayoutEffect, useState, useSyncExternalStore } from "react"

import { Asks } from "../../../../../../packages/kit/src/parts/asks/asks"
import { CALL_REGIONS, TendyId } from "../../../../../../packages/protocol/src/index"
import { askerWords, tendyAsks } from "../../../../../../packages/view/src/asks"
import { toolkitCardsOf } from "../../../../../../packages/view/src/fill"
import type { Act, AskView, Data, DrawingView } from "../../../../../../packages/view/src/index"
import { callsReach } from "../../../../../../packages/view/src/snooze"
import { useClearAll, useClearOne } from "../../../asks/clear-all"
import { helpersOf, neededOfAsk, Reading, tendyIn, type Live } from "../../live"
import { Decided } from "../decision/decision"
import { useWindowPorts } from "../../window"
import { drawn } from "../drawing"
import { AlertMark, NeedLine } from "../need/need"
import { PressButton } from "../press/press"
import { Card, useCard } from "../../card"
import { DrawingCard, RegionHeading } from "../../region-kinds/regions"
import { COUNTED_AS, LookCard } from "../../../asks/call-card"
import { showAsk, useDrawnHere } from "../../asked-about"

type Reach = "own" | "inside"

type Waiting = { readonly cards: readonly DrawingView[]; readonly own: readonly AskView[]; readonly looks: readonly AskView[]; readonly inside: readonly AskView[] }

const LOOKS = CALL_REGIONS.look

const isApart = (ask: AskView): boolean => ask.wants.kind === "look" && LOOKS.kind === "own"

const NOT_HERE = { words: "The garden in view is not here." }

export const insideOf = (data: Data, tendy: TendyId, skip: ReadonlySet<TendyId>): readonly TendyId[] =>
  data.tendies.filter((one) => one.parent === tendy && !skip.has(one.id)).flatMap((one) => [one.id, ...insideOf(data, one.id, skip)])

const waitingIn = (live: Live, reach: Reach): Waiting | null => {
  const tendy = tendyIn(live.data, live.here)
  if (tendy === null) return null
  const own = [tendy.id, ...helpersOf(live.data, tendy.id)]
  const asksOf = (ids: readonly TendyId[]) => ids.flatMap((id) => tendyAsks(live.data, id, live.now))
  const inside = reach === "inside" ? asksOf(insideOf(live.data, tendy.id, new Set(own)).filter((id) => callsReach(live.data, live.here, id))) : []
  const mine = asksOf(own)
  return { cards: toolkitCardsOf(live.data, tendy.id, live.now), own: mine.filter((ask) => !isApart(ask)), looks: mine.filter(isApart), inside: [...inside.filter((ask) => ask.wentAheadOn === null), ...inside.filter((ask) => ask.wentAheadOn !== null)] }
}

function Closed({ ask, own, onOpen, onAct }: { readonly ask: AskView; readonly own: boolean; readonly onOpen: () => void; readonly onAct: (act: Act) => Promise<void> | void }) {
  const card = useCard()
  const open = () => {
    card.pick(null)
    onOpen()
  }
  const clearing = useClearAll(ask.clearAll, "press", onAct)
  const clearingOne = useClearOne(ask.clear, () => void onAct(ask.clear.act))
  return (
    <div data-asks-line={ask.title} className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5 rounded-card border border-line bg-card px-3 py-2.5">
      <AlertMark size={15} />
      <span className="flex min-w-0 flex-1 basis-[16rem] flex-col">
        <span className="text-ui font-semibold text-ink [overflow-wrap:anywhere]">{ask.title}</span>
        {own ? null : <span className="text-meta text-muted">{askerWords(ask.who.name)}</span>}
      </span>
      <PressButton look="plain" glyph="x" word="Clear" title={ask.clear.says} aria-label={ask.clear.says} onPress={clearingOne.press} />
      {ask.clearAll === null ? null : <PressButton look="plain" glyph="close_all" word={ask.clearAll.press} onPress={clearing.ask} />}
      <PressButton look="plain" glyph="chevron_d" word="Open" data-stop="" data-need="" onPress={open} />
      {clearing.confirm}
      {clearingOne.confirm}
    </div>
  )
}

function ShowWhereAsked({ ask }: { readonly ask: string }) {
  if (!useDrawnHere(ask)) return null
  return <PressButton look="plain" glyph="file" tells={{ word: "Show where it is asked", sentence: "Bring the question into view where it is drawn on the board, beside what it is about", act: () => showAsk(ask) }} />
}

function Waits({ waiting, live }: { readonly waiting: Waiting; readonly live: Live }) {
  const [opened, setOpened] = useState<ReadonlySet<string>>(new Set())
  const { shows } = useWindowPorts()
  const requested = useSyncExternalStore(shows.watch, () => shows.wanted(live.here))
  const target = requested?.kind === "question" ? waiting.own.find((one) => one.ask === requested.ask) : null
  useLayoutEffect(() => {
    if (target) setOpened((was) => was.has(target.key) ? was : new Set([...was, target.key]))
  }, [target?.key])
  if (waiting.cards.length + waiting.own.length + waiting.looks.length + waiting.inside.length === 0) return null
  const isOpen = (ask: AskView, at: number) => at === 0 || opened.has(ask.key)
  return (
    <section data-asks="" className="flex min-w-0 flex-col gap-3">
      {waiting.cards.map((card) => (
        <DrawingCard key={card.drawing.kind === "view" ? card.drawing.on.region : card.maker ?? ""} title={null} view={card} />
      ))}
      {waiting.own.map((ask, at) => (
        <Card key={ask.key} tendy={TendyId.spelled(ask.who.id)} about={{ kind: "ask", ask: ask.ask }} name={ask.title} proposals={[]} erases={null} as="div" look="flex min-w-0 flex-col rounded-card" marks={{}}>
          {ask.wants.kind === "look" ? <LookCard ask={ask} onAct={live.act} opens={ask.who.id !== live.here} rows={null} /> : isOpen(ask, at) ? <Decided ask={ask.ask} /> : <Closed ask={ask} own={ask.who.id === live.here} onOpen={() => setOpened(new Set([...opened, ask.key]))} onAct={live.act} />}
          <ShowWhereAsked ask={ask.ask} />
        </Card>
      ))}
      {waiting.looks.length === 0 || LOOKS.kind !== "own" ? null : (
        <section data-looks="" className="flex min-w-0 flex-col">
          <RegionHeading title={LOOKS.title} count={waiting.looks.length} said={`${waiting.looks.length} ${COUNTED_AS.look}`} voice="loud" end={null} />
          <div className="divide-y divide-line">
            {waiting.looks.map((ask) => (
              <Card key={ask.key} tendy={TendyId.spelled(ask.who.id)} about={{ kind: "ask", ask: ask.ask }} name={ask.title} proposals={[]} erases={null} as="div" look="flex min-w-0 flex-col rounded-card" marks={{}}>
                <LookCard ask={ask} onAct={live.act} opens={ask.who.id !== live.here} rows={null} />
              </Card>
            ))}
          </div>
        </section>
      )}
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
