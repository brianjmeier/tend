import { Badge, TONES } from "../../../../../../packages/kit/src/parts/badge/badge"
import { cx } from "../../../kit/icons"
import { drawn } from "../drawing"

export const TONE_LOOK: Readonly<Record<(typeof TONES)[number], string>> = {
  plain: "bg-paper-deep text-muted",
  good: "bg-green-wash text-green",
  warn: "bg-amber-wash text-amber",
  waits: "bg-waits-wash text-waits-text",
}

export const TONE_BOX: Readonly<Record<(typeof TONES)[number], string>> = {
  plain: "border-line-strong bg-paper-deep",
  good: "border-green bg-green-wash",
  warn: "border-amber bg-amber-wash",
  waits: "border-waits bg-waits-wash",
}

export function BadgeChip({ words, tone }: { readonly words: string; readonly tone: (typeof TONES)[number] }) {
  return <span className={cx("inline-flex h-5 items-center whitespace-nowrap rounded-chip px-[7px] text-meta font-semibold", TONE_LOOK[tone])}>{words}</span>
}

export const DrawnBadge = drawn(Badge, ({ props }) => <BadgeChip words={props.words} tone={props.tone} />)
