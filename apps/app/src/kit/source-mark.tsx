import type { ReactNode } from "react"

import type { IconName } from "./icons"
import { Press } from "./primitives"

export type SentBack = { readonly word: string; readonly glyph: IconName; readonly onPress: () => void }

export function Marked({ from, children }: { readonly from: string; readonly children: ReactNode }) {
  return (
    <span data-source-mark="" className="inline-flex min-w-0 max-w-full flex-wrap items-center gap-2">
      <span className="min-w-0 break-words text-meta text-muted">{from}</span>
      {children}
    </span>
  )
}

export function SourceMark({ from, back }: { readonly from: string; readonly back: SentBack | null }) {
  return (
    <Marked from={from}>
      {back === null ? null : (
        <Press kind="ghost" icon={back.glyph} onClick={back.onPress}>
          {back.word}
        </Press>
      )}
    </Marked>
  )
}

export function SourceMarkOrNone({ from, back }: { readonly from: string | null; readonly back: SentBack | null }) {
  return from === null ? null : <SourceMark from={from} back={back} />
}
