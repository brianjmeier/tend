import { useState } from "react"

import { Plots, PLOTS_AS } from "../../../../../../packages/kit/src/parts/plots/plots"
import { isListed, type Tendy } from "../../../../../../packages/view/src/index"
import { cx } from "../../../kit/icons"
import { Segmented } from "../../../kit/segmented"
import { Reading, type Live } from "../../live"
import { drawn } from "../drawing"
import { grownOf, Grows } from "../plot/plot"

type As = (typeof PLOTS_AS)[number]

const WORDS = { show: "Show gardens as", cards: "Cards", rows: "Rows", none: "Nothing grows here yet.", away: "The garden in view is not here." } as const

export const growingIn = (live: Live, garden: string): readonly Tendy[] => live.data.tendies.filter((tendy) => tendy.parent === garden && isListed(tendy))

function Planted({ name, starts, live }: { readonly name: string; readonly starts: As; readonly live: Live }) {
  const [as, setAs] = useState<As>(starts)
  const grown = growingIn(live, live.here).flatMap((tendy) => grownOf(live, tendy.id) ?? [])
  return (
    <section aria-label={name} className="@container/plots flex min-w-0 flex-col gap-2.5">
      <div data-above-the-bubble="" className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="m-0 text-pane-title font-semibold text-ink">{name}</h3>
        <Segmented label={WORDS.show} value={as} options={PLOTS_AS.map((value) => ({ value, label: WORDS[value] }))} onChange={setAs} />
      </div>
      {grown.length === 0 ? (
        <p className="m-0 text-meta text-muted">{WORDS.none}</p>
      ) : (
        <div data-plots={as} className={cx("grid min-w-0 gap-3", as === "cards" ? "grid-cols-[repeat(auto-fill,minmax(min(var(--container-plot),100%),1fr))] items-start" : "")}>
          {grown.map((one) => (
            <Grows key={one.tendy.id} grown={one} live={live} ties={null} as={as === "cards" ? "card" : "row"} needs="lines" column={null} />
          ))}
        </div>
      )}
    </section>
  )
}

export const DrawnPlots = drawn(Plots, ({ props }) => (
  <Reading find={(live) => live} missing={{ words: WORDS.away, id: null }}>
    {(live) => <Planted name={props.name} starts={props.as} live={live} />}
  </Reading>
))
