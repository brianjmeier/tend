import { Badge, TONES } from "../../../../../../packages/kit/src/parts/badge/badge"
import { cx } from "../../../kit/icons"
import { drawn } from "../drawing"

const TONE_LOOK: Readonly<Record<(typeof TONES)[number], string>> = {
  plain: "bg-paper-deep text-muted",
  good: "bg-green-wash text-green",
  warn: "bg-amber-wash text-amber",
  waits: "bg-waits-wash text-waits-text",
}

export const DrawnBadge = drawn(Badge, ({ props }) => <span className={cx("inline-flex h-5 items-center whitespace-nowrap rounded-chip px-[7px] text-meta font-semibold", TONE_LOOK[props.tone])}>{props.words}</span>)
