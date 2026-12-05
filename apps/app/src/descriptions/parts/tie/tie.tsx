import { Tie } from "../../../../../../packages/kit/src/parts/tie/tie"
import { Icon } from "../../../kit/icons"
import { TendyChip } from "../../../transcript/tendy-refs"
import { openGarden, Reading, tendyIn, type Live, type Missing } from "../../live"
import { useActAt } from "../../frame-state"
import type { Tendy as Planted } from "../../../../../../packages/view/src/index"
import { drawn } from "../drawing"

export const NO_GARDEN: Missing = { words: "That garden is no longer there." }

function TiedTo({ tendy, live, words }: { readonly tendy: Planted; readonly live: Live; readonly words: string }) {
  const along = () => void openGarden(live, tendy.id)
  return (
    <p ref={useActAt("ties", along)} data-tie="" className="relative z-[1] m-0 flex min-w-0 max-w-full items-start gap-1.5 py-1 text-meta text-muted touch:min-h-11 touch:items-center">
      <span className="mt-px flex-none text-faint">
        <Icon name="chevron_r" size={14} />
      </span>
      <span className="min-w-0">
        {words} <TendyChip tendy={tendy} open={along} stands="as the press" />
      </span>
    </p>
  )
}

export const DrawnTie = drawn(Tie, ({ props }) => (
  <Reading find={({ data }) => tendyIn(data, props.to)} missing={NO_GARDEN}>
    {(tendy, live) => <TiedTo tendy={tendy} live={live} words={props.words} />}
  </Reading>
))
