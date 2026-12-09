import type { ReactNode } from "react"

import { cx } from "./icons"

export type Mark = { readonly words: string; readonly tone: "accent" | "plain" }

const TONES: Readonly<Record<Mark["tone"], string>> = { accent: "bg-accent-wash text-accent-text", plain: "bg-control text-muted" }

export function Marked({ mark, children }: { readonly mark: Mark; readonly children: ReactNode }) {
  return (
    <span data-source-mark="" data-tone={mark.tone} className="inline-flex min-w-0 max-w-full flex-wrap items-center gap-2">
      <span className={cx("min-w-0 break-words rounded-chip px-1.5 py-px text-fact font-medium", TONES[mark.tone])}>{mark.words}</span>
      {children}
    </span>
  )
}

export function SourceMark({ mark }: { readonly mark: Mark }) {
  return <Marked mark={mark}>{null}</Marked>
}

export function SourceMarkOrNone({ mark }: { readonly mark: Mark | null }) {
  return mark === null ? null : <SourceMark mark={mark} />
}
