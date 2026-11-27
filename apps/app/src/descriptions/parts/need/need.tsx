import { Need } from "../../../../../../packages/kit/src/parts/need/need"
import type { AskView } from "../../../../../../packages/view/src/index"
import { cx } from "../../../kit/icons"
import { askIn, Reading, type Live, type Missing } from "../../live"
import { FOCUS_RING, StateDot } from "../../../kit/primitives"
import { drawn } from "../drawing"
import { PressButton } from "../press/press"

const firstLine = (ask: AskView): string => ask.title.split("\n")[0] ?? ""

export function WaitsMark({ words }: { readonly words: string }) {
  return (
    <p data-waits-mark="" className="m-0 flex items-center gap-2 text-meta font-semibold text-waits-text">
      <StateDot state="needs" size={8} className="" />
      {words}
    </p>
  )
}

export const noAsk = (ask: string): Missing => ({ words: "That question is not waiting on you.", id: ask })

const needOf = (live: Live, ask: AskView): string => {
  const field = live.data.asks.find((one) => one.id === ask.ask)?.field
  if (field === undefined) return "asks you something"
  if (field.kind === "secret") return "needs a secret from you"
  if (field.kind === "signIn") return "needs you to sign in"
  return ask.questions.some((question) => question.options.length > 0) ? "needs a decision from you" : "has a question for you"
}

export function NeedLine({ ask, live }: { readonly ask: AskView; readonly live: Live }) {
  return (
    <button
      type="button"
      data-stop=""
      data-need=""
      className={cx("relative z-[1] -mx-1.5 flex min-w-0 cursor-pointer items-start gap-2 rounded-row border-0 bg-transparent px-1.5 py-1 text-left text-ui font-medium hover:bg-hover text-waits-text", FOCUS_RING)}
      onClick={() => void live.act(ask.open)}
    >
      <StateDot state="needs" size={8} className="mt-[6px]" />
      <span className="min-w-0">
        {ask.who.name} {needOf(live, ask)}
      </span>
    </button>
  )
}

export function NeedBox({ ask, live }: { readonly ask: AskView; readonly live: Live }) {
  return (
    <div data-stop="" data-need="" tabIndex={0} className={cx("flex w-full min-w-0 flex-wrap items-center gap-x-2 gap-y-1.5 rounded-press bg-waits-wash px-2.5 py-2 text-ui text-ink", FOCUS_RING)}>
      <StateDot state="needs" size={8} className="" />
      <span className="flex min-w-[140px] flex-1 flex-col">
        <span className="font-semibold">{firstLine(ask)}</span>
        <span className="text-meta text-muted">{ask.who.name} asks</span>
      </span>
      <span data-opens="" className="contents">
        <PressButton look="plain" word="Open" glyph="chevron_r" onPress={() => void live.act(ask.open)} />
      </span>
    </div>
  )
}

export const DrawnNeed = drawn(Need, ({ props }) => (
  <Reading find={(live) => askIn(live, props.ask)} missing={noAsk(props.ask)}>
    {(ask, live) => <NeedBox ask={ask} live={live} />}
  </Reading>
))
