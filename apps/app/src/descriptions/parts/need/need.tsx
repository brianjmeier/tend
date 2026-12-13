import { Need } from "../../../../../../packages/kit/src/parts/need/need"
import { cx, Icon } from "../../../kit/icons"
import { askIn, neededOfAsk, ownAskIn, Reading, tendyIn, useLive, type Live, type Missing, type Needed } from "../../live"
import { HOME_NAME, listedAt } from "../../../../../../packages/view/src/index"
import { FOCUS_RING } from "../../../kit/primitives"
import { drawn } from "../drawing"
import { PressButton } from "../press/press"
import { OpensWith } from "../../frame-state"

export function AlertMark({ size }: { readonly size: number }) {
  return (
    <span aria-hidden="true" data-alert-mark="" className="inline-flex flex-none items-center justify-center rounded-full bg-waits text-paper" style={{ width: size, height: size }}>
      <svg viewBox="0 0 16 16" width={size} height={size} fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round">
        <path d="M8 3.5v5.5M8 11.8v.4" />
      </svg>
    </span>
  )
}

export function WaitsMark({ words }: { readonly words: string }) {
  return (
    <p data-waits-mark="" className="m-0 flex items-center gap-2 text-meta font-semibold text-waits-text">
      <AlertMark size={15} />
      {words}
    </p>
  )
}

const gardenNameOf = (data: Live["data"], asker: string): string | null => {
  const tendy = tendyIn(data, asker)
  const garden = tendy === null ? null : tendyIn(data, listedAt(data, tendy.id))
  if (garden === null) return null
  return garden.parent === null ? HOME_NAME : garden.name
}

export const noAsk = (live: Live, ask: string): Missing => {
  const known = askIn(live, ask)
  if (known === null) return { words: "That question is no longer there." }
  const named = `The question “${known.title.split("\n")[0]}”`
  const garden = gardenNameOf(live.data, known.who.id)
  return { words: garden === null ? `${named} is not asked in this garden.` : `${named} waits on you in ${garden}.` }
}

export function NeedLine({ need, live }: { readonly need: Needed; readonly live: Live }) {
  const onYou = need.on === "you"
  return (
    <button
      type="button"
      data-stop=""
      data-need={need.on}
      className={cx("relative z-[1] -mx-1.5 flex min-w-0 cursor-pointer items-start gap-2 rounded-row border-0 bg-transparent px-1.5 py-1 text-left text-ui hover:bg-hover touch:min-h-11 touch:items-center", onYou ? "font-medium text-waits-text" : "text-muted", FOCUS_RING)}
      onClick={() => void live.act(need.open)}
    >
      {onYou ? (
        <span className="mt-[2px] flex-none">
          <AlertMark size={15} />
        </span>
      ) : (
        <span className="mt-[3px] flex-none">
          <Icon name="clock" size={13} />
        </span>
      )}
      <span className="min-w-0 [overflow-wrap:anywhere]">{need.line}</span>
    </button>
  )
}

export function NeedBox({ need, own, live }: { readonly need: Needed; readonly own: string | null; readonly live: Live }) {
  const onYou = need.on === "you"
  return (
    <div data-stop="" data-need={need.on} tabIndex={0} className={cx("relative z-[1] flex w-full min-w-0 flex-wrap items-center gap-x-2 gap-y-1.5 rounded-press px-2.5 py-2 text-ui text-ink", onYou ? "bg-waits-wash" : "bg-paper-deep", FOCUS_RING)}>
      {onYou ? (
        <AlertMark size={15} />
      ) : (
        <span className="flex-none text-muted">
          <Icon name="clock" size={13} />
        </span>
      )}
      <span className="min-w-[140px] flex-1 font-semibold [overflow-wrap:anywhere]">{need.asker === own ? need.alone : need.line}</span>
      <OpensWith act={() => void live.act(need.open)}>
        <PressButton look="plain" word="Open" glyph="chevron_r" onPress={() => void live.act(need.open)} />
      </OpensWith>
    </div>
  )
}

export const DrawnNeed = drawn(Need, ({ props }) => (
  <Reading find={(live) => ownAskIn(live, props.ask)} missing={noAsk(useLive(), props.ask)}>
    {(ask, live) => <NeedBox need={neededOfAsk(ask)} own={null} live={live} />}
  </Reading>
))
