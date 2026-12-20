import { Tip } from "../../../../../../packages/kit/src/parts/tip/tip";
import { cx, Icon } from "../../../kit/icons";
import { FOCUS_RING } from "../../../kit/primitives";
import { TipAt } from "../../../kit/tip";
import { drawn } from "../drawing";

export const DrawnTip = drawn(Tip, ({ props }) => (
  <TipAt detail={null} keys={null} text={props.words} side="right">
    <span
      role="img"
      aria-label={props.words}
      tabIndex={0}
      className={cx(
        "inline-flex size-7 flex-none items-center justify-center rounded-press text-muted hover:bg-hover touch:min-h-11 touch:min-w-11",
        FOCUS_RING,
      )}
    >
      <Icon name={props.glyph} size={16} />
    </span>
  </TipAt>
));
