import type { ReactNode } from "react"

import { Plot } from "../../../../../../packages/kit/src/parts/plot/plot"
import { standingOf, stateWordsOf } from "../../../../../../packages/view/src/fill"
import { type AskWho, type Pose, type Tendy } from "../../../../../../packages/view/src/index"
import { faceIn } from "../../../../../../packages/view/src/calls"
import { heardWords } from "../../../../../../packages/view/src/machines"
import { Sprite } from "../../../face/sprite"
import { cx } from "../../../kit/icons"
import { useMachineWords } from "../../../kit/offered"
import { FOCUS_RING } from "../../../kit/primitives"
import { openGarden } from "../../../transcript/tendy-refs"
import { needsUnder, Reading, tendyIn, whoIn, type Live, type Needed } from "../../live"
import { CardFace } from "../card/card"
import { drawn } from "../drawing"
import { NeedBox, NeedLine } from "../need/need"
import { NO_GARDEN } from "../garden/garden"
import { OpensWith } from "../../frame-state"
import { SayTo } from "../../region-kinds/say"

const SHOWN_NEEDS = 2

export type Grown = { readonly tendy: Tendy; readonly who: AskWho; readonly pose: Pose; readonly standing: string; readonly word: string; readonly since: readonly string[]; readonly needs: readonly Needed[] }

const whereWords = (live: Live, tendy: Tendy, placeOf: (machine: string) => string): readonly string[] => [placeOf(tendy.machine), heardWords(live.data, tendy.machine, live.now)].flatMap((words) => (words === null ? [] : [words]))

const questionsWords = (count: number): string => (count === 1 ? "1 question" : `${count} questions`)

const sinceOf = (asked: number, age: readonly string[]): readonly string[] => (asked === 0 ? age : [questionsWords(asked), ...age])

export const grownOf = (live: Live, id: string): Grown | null => {
  const tendy = tendyIn(live.data, id)
  const who = whoIn(live.data, id)
  if (tendy === null || who === null) return null
  const said = stateWordsOf(live.data, tendy, live.now)
  const needs = needsUnder(live, tendy.id)
  const asked = needs.filter((need) => need.on === "you").length
  return { tendy, who, pose: faceIn(live.data, tendy).pose, standing: standingOf(tendy.standing, live.now), word: said.word, since: sinceOf(asked, tendy.standing.kind === "set" ? [] : said.age), needs }
}

const statusOf = (grown: Grown, column: string | null, live: Live, placeOf: (machine: string) => string): string =>
  [...(grown.word === column ? [] : [grown.word]), ...grown.since, ...whereWords(live, grown.tendy, placeOf)].join(" · ")

export type GrownAs = "card" | "row"

function OpenPress({ grown, live }: { readonly grown: Grown; readonly live: Live }) {
  return <button type="button" tabIndex={-1} aria-label={grown.who.name} className="absolute inset-0 cursor-pointer rounded-card border-0 bg-transparent p-0" onClick={() => void openGarden(live.act, grown.tendy.id)} />
}

function Face({ as, children }: { readonly as: GrownAs; readonly children: ReactNode }) {
  if (as === "card") return <CardFace stop>{children}</CardFace>
  return (
    <article data-stop="" tabIndex={0} className={cx("relative flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1.5 rounded-card border border-line bg-card px-3.5 py-2 hover:bg-hover", FOCUS_RING)}>
      {children}
    </article>
  )
}

export type NeedsAs = "lines" | "boxes"

export function Grows({ grown, live, ties, as, needs, column }: { readonly grown: Grown; readonly live: Live; readonly ties: ReactNode; readonly as: GrownAs; readonly needs: NeedsAs; readonly column: string | null }) {
  const placeOf = useMachineWords()(live.data)
  const more = grown.needs.length - SHOWN_NEEDS
  const lower = grown.needs.length > 0 || ties !== null
  const boxed = needs === "boxes" && grown.needs.length > 0
  return (
    <Face as={as}>
      <div className={cx("flex min-w-0 items-center gap-2.5", as === "card" ? "self-stretch" : "")}>
        <Sprite palette={grown.who.palette} size="garden" pose={grown.pose} ahead={null} />
        <div className="flex min-w-0 flex-1 flex-col items-start gap-1">
          <h3 className="m-0 min-w-0 max-w-full break-words text-pane-title font-semibold text-ink">{grown.who.name}</h3>
          <span data-plot-who="" className="min-w-0 text-meta font-medium text-muted [overflow-wrap:anywhere]">{grown.who.role}</span>
        </div>
      </div>
      {grown.standing === "" ? null : <p className={cx("m-0 min-w-0 max-w-full text-meta text-ink [overflow-wrap:anywhere]", as === "row" ? "flex-1" : "")}>{grown.standing}</p>}
      <p className={cx("m-0 text-meta text-muted", as === "row" ? "min-w-0 flex-1" : "")}>{statusOf(grown, column, live, placeOf)}</p>
      {lower ? (
        <div className={cx("flex min-w-0 flex-col items-start gap-0.5", as === "card" ? "self-stretch border-t border-line pt-2" : "")}>
          {grown.needs.slice(0, SHOWN_NEEDS).map((need) => (
            needs === "boxes" ? <NeedBox key={need.key} need={need} own={grown.tendy.id} live={live} /> : <NeedLine key={need.key} need={need} live={live} />
          ))}
          {more > 0 ? (
            <button type="button" className="relative z-[1] m-0 cursor-pointer rounded-press border-0 bg-transparent px-0 py-1 text-left text-meta text-muted hover:text-ink touch:min-h-11 focus-visible:outline-2 focus-visible:outline-focus" onClick={() => void openGarden(live.act, grown.tendy.id)}>
              and {more} more inside
            </button>
          ) : null}
          {ties}
        </div>
      ) : null}
      <SayTo tendy={grown.tendy.id} name={grown.who.name} />
      {boxed ? (
        <OpenPress grown={grown} live={live} />
      ) : (
        <OpensWith act={() => void openGarden(live.act, grown.tendy.id)}>
          <OpenPress grown={grown} live={live} />
        </OpensWith>
      )}
    </Face>
  )
}

export const DrawnPlot = drawn(Plot, ({ props, held }) => (
  <Reading find={(live) => grownOf(live, props.tendy)} missing={NO_GARDEN}>
    {(grown, live) => <Grows grown={grown} live={live} ties={held(props.children)} as="card" needs="lines" column={null} />}
  </Reading>
))
