import { Tie } from "../../../../../../packages/kit/src/parts/tie/tie"
import { cx, Icon } from "../../../kit/icons"
import { openGarden, Reading, tendyIn } from "../../live"
import { FOCUS_RING } from "../../../kit/primitives"
import { drawn } from "../drawing"

export const noGarden = (tendy: string): string => `No garden called "${tendy}" is here.`

export const DrawnTie = drawn(Tie, ({ props }) => (
  <Reading find={({ data }) => tendyIn(data, props.to)} missing={noGarden(props.to)}>
    {(tendy, live) => (
      <button
        type="button"
        className={cx("relative z-[1] -mx-1.5 flex min-w-0 max-w-full cursor-pointer items-start gap-1.5 rounded-row border-0 bg-transparent px-1.5 py-1 text-left text-meta text-muted hover:bg-hover", FOCUS_RING)}
        onClick={() => void openGarden(live, tendy.id)}
      >
        <span className="mt-px flex-none text-faint">
          <Icon name="chevron_r" size={14} />
        </span>
        <span className="min-w-0">
          {props.words} <span className="inline-block max-w-full truncate rounded-chip bg-paper-deep px-1.5 align-bottom font-semibold text-ink">{tendy.name}</span>
        </span>
      </button>
    )}
  </Reading>
))
