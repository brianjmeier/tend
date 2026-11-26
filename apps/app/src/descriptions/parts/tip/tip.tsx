import { Tip } from "../../../../../../packages/kit/src/parts/tip/tip"
import { cx, Icon } from "../../../kit/icons"
import { FOCUS_RING } from "../../../kit/primitives"
import { drawn } from "../drawing"

export const DrawnTip = drawn(Tip, ({ props }) => (
  <span role="img" aria-label={props.words} tabIndex={0} className={cx("group relative inline-flex size-7 flex-none items-center justify-center rounded-press text-muted hover:bg-hover", FOCUS_RING)}>
    <Icon name={props.glyph} size={16} />
    <span
      aria-hidden="true"
      className="pointer-events-none absolute left-full top-1/2 z-[var(--z-menu)] ml-1.5 -translate-y-1/2 whitespace-nowrap rounded-chip bg-ink px-2 py-1 text-fact text-paper opacity-0 shadow-pop transition-opacity group-hover:opacity-100 group-hover:delay-400 group-focus-visible:opacity-100 motion-reduce:transition-none"
    >
      {props.words}
    </span>
  </span>
))
