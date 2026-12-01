import { Tie } from "../../../../../../packages/kit/src/parts/tie/tie"
import { cx, Icon } from "../../../kit/icons"
import { openGarden, Reading, tendyIn, type Live, type Missing } from "../../live"
import { useActAt } from "../../frame-state"
import type { Tendy as Planted } from "../../../../../../packages/view/src/index"
import { FOCUS_RING } from "../../../kit/primitives"
import { BadgeChip } from "../badge/badge"
import { drawn } from "../drawing"

export const noGarden = (tendy: string): Missing => ({ words: "That garden is not here.", id: tendy })

function TiedTo({ tendy, live, words }: { readonly tendy: Planted; readonly live: Live; readonly words: string }) {
  const along = () => void openGarden(live, tendy.id)
  return (
      <button
        ref={useActAt("ties", along)}
        type="button"
        data-tie=""
        className={cx("relative z-[1] -mx-1.5 flex min-w-0 max-w-full cursor-pointer items-start gap-1.5 rounded-row border-0 bg-transparent px-1.5 py-1 text-left text-meta text-muted hover:bg-hover touch:min-h-11 touch:items-center", FOCUS_RING)}
        onClick={along}
      >
        <span className="mt-px flex-none text-faint">
          <Icon name="chevron_r" size={14} />
        </span>
        <span className="min-w-0">
          {words} <BadgeChip words={tendy.name} tone="plain" />
        </span>
      </button>
  )
}

export const DrawnTie = drawn(Tie, ({ props }) => (
  <Reading find={({ data }) => tendyIn(data, props.to)} missing={noGarden(props.to)}>
    {(tendy, live) => <TiedTo tendy={tendy} live={live} words={props.words} />}
  </Reading>
))
