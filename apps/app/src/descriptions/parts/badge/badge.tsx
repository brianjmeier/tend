import { Badge, TONES } from "../../../../../../packages/kit/src/parts/badge/badge"
import { cx } from "../../../kit/icons"
import { drawn } from "../drawing"

export const TONE_LOOK: Readonly<Record<(typeof TONES)[number], string>> = {
  plain: "bg-paper-deep text-muted",
  good: "bg-green-wash text-green",
  warn: "bg-amber-wash text-amber",
  waits: "bg-waits-wash text-waits-text",
}

export const chipLook = (tone: (typeof TONES)[number]): string => cx("inline-flex h-5 items-center whitespace-nowrap rounded-chip px-[7px] text-meta font-semibold", TONE_LOOK[tone])

export function BadgeChip({ words, tone }: { readonly words: string; readonly tone: (typeof TONES)[number] }) {
  return <span className={cx(chipLook(tone), "in-[[data-word-card]]:h-auto in-[[data-word-card]]:min-h-5 in-[[data-word-card]]:max-w-full in-[[data-word-card]]:whitespace-normal")}>{words}</span>
}

export const DrawnBadge = drawn(Badge, ({ props }) => <BadgeChip words={props.words} tone={props.tone} />)
