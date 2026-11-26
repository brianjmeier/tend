import { Need } from "../../../../../../packages/kit/src/parts/need/need"
import type { AskView } from "../../../../../../packages/view/src/index"
import { cx, Icon } from "../../../kit/icons"
import { askIn, Reading, WAITS_ON_YOU, type Live } from "../../live"
import { FOCUS_RING, StateDot } from "../../../kit/primitives"
import { drawn } from "../drawing"

const firstLine = (ask: AskView): string => ask.title.split("\n")[0] ?? ""

export const noAsk = (ask: string): string => `No question called "${ask}" waits on you.`

export function NeedLine({ ask, live }: { readonly ask: AskView; readonly live: Live }) {
  return (
    <button
      type="button"
      className={cx("relative z-[1] -mx-1.5 flex min-w-0 cursor-pointer items-start gap-2 rounded-row border-0 bg-transparent px-1.5 py-1 text-left text-ui font-medium hover:bg-hover", WAITS_ON_YOU.ink, FOCUS_RING)}
      onClick={() => void live.act(ask.open)}
    >
      <StateDot state="needs" size={8} className="mt-[6px]" />
      <span className="min-w-0">
        {ask.who.name} asks: {firstLine(ask)}
      </span>
    </button>
  )
}

export function NeedBox({ ask, live }: { readonly ask: AskView; readonly live: Live }) {
  return (
    <button
      type="button"
      className={cx("flex w-full min-w-0 cursor-pointer flex-wrap items-start gap-x-2 gap-y-1 rounded-press border-0 px-2.5 py-2 text-left text-ui text-ink", WAITS_ON_YOU.wash, FOCUS_RING)}
      onClick={() => void live.act(ask.open)}
    >
      <StateDot state="needs" size={8} className="mt-[6px]" />
      <span className="flex min-w-[140px] flex-1 flex-col">
        <span className="font-semibold">{firstLine(ask)}</span>
        <span className="text-meta text-muted">{ask.who.name} asks</span>
      </span>
      <span className={cx("ml-auto inline-flex items-center gap-1 text-meta font-semibold", WAITS_ON_YOU.ink)}>
        <Icon name="chevron_r" size={14} />
        Open
      </span>
    </button>
  )
}

export const DrawnNeed = drawn(Need, ({ props }) => (
  <Reading find={(live) => askIn(live, props.ask)} missing={noAsk(props.ask)}>
    {(ask, live) => <NeedBox ask={ask} live={live} />}
  </Reading>
))
