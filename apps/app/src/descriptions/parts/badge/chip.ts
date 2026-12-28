import { TONES } from "../../../../../../packages/kit/src/parts/badge/badge";
import { cx } from "../../../kit/icons";
import { WAITS } from "../../../kit/waits";

export const TONE_LOOK: Readonly<Record<(typeof TONES)[number], string>> = {
  plain: "bg-paper-deep text-muted",
  good: "bg-green-wash text-green",
  warn: "bg-amber-wash text-amber",
  waits: WAITS.chip,
};

export const CHIP =
  "inline-flex h-5 items-center whitespace-nowrap rounded-chip px-[7px] text-meta font-semibold in-[[data-word-card]]:h-auto in-[[data-word-card]]:min-h-5 in-[[data-word-card]]:max-w-full in-[[data-word-card]]:whitespace-normal";

export const chipLook = (tone: (typeof TONES)[number]): string =>
  tone === "plain" || tone === "good"
    ? "inline-flex min-h-5 items-center text-meta text-muted"
    : cx(CHIP, TONE_LOOK[tone]);
