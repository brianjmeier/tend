import type { ReactNode } from "react"

import { cx, Icon } from "./icons"
import { FOCUS_RING } from "./primitives"

export type FoldVoice = "heading" | "meta"

const VOICE: Readonly<Record<FoldVoice, string>> = {
  heading: "min-h-7 font-semibold text-ink touch:min-h-11",
  meta: "text-meta text-muted",
}

export function Fold({ summary, voice, className, children }: { readonly summary: ReactNode; readonly voice: FoldVoice; readonly className: string; readonly children: ReactNode }) {
  return (
    <details className={cx("group/fold", className)}>
      <summary className={cx("flex w-fit max-w-full cursor-pointer list-none items-center gap-1.5 rounded-press [&::-webkit-details-marker]:hidden", VOICE[voice], FOCUS_RING)}>
        <span className="flex flex-none transition-transform group-open/fold:rotate-90">
          <Icon name="chevron_r" size={voice === "meta" ? 12 : 14} />
        </span>
        <span className="min-w-0">{summary}</span>
      </summary>
      {children}
    </details>
  )
}
