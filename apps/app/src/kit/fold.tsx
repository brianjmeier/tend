import type { ReactNode } from "react"

import { cx, Icon } from "./icons"
import { FOCUS_RING } from "./primitives"

export type FoldVoice = "heading" | "meta" | "row"

const VOICE: Readonly<Record<FoldVoice, string>> = {
  heading: "w-fit min-h-7 font-semibold text-ink touch:min-h-11",
  meta: "w-fit text-meta text-muted",
  row: "w-full min-h-[42px] py-[9px] text-row-title font-semibold text-ink row-inset touch:min-h-11",
}

export function Fold({ summary, voice, className, marks, opens, children }: { readonly summary: ReactNode; readonly voice: FoldVoice; readonly className: string; readonly marks: { readonly [attribute: `data-${string}`]: string }; readonly opens: boolean; readonly children: ReactNode }) {
  return (
    <details {...marks} open={opens} className={cx("group/fold", className)}>
      <summary className={cx("flex max-w-full cursor-pointer list-none items-center gap-1.5 rounded-press [&::-webkit-details-marker]:hidden", VOICE[voice], FOCUS_RING)}>
        <span className="flex flex-none transition-transform group-open/fold:rotate-90">
          <Icon name="chevron_r" size={voice === "meta" ? 12 : 14} />
        </span>
        <span className="flex min-w-0 flex-1 items-baseline gap-3">{summary}</span>
      </summary>
      {children}
    </details>
  )
}
