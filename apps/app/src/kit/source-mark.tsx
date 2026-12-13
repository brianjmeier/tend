import type { ReactNode } from "react"

import { cx } from "./icons"

export type Mark = { readonly words: string; readonly tone: "accent" | "plain" }

export const SET_HERE = "set here"

const TONES: Readonly<Record<Mark["tone"], string>> = { accent: "bg-accent-wash text-accent-text", plain: "bg-control text-muted" }

export function SourceChip({ mark }: { readonly mark: Mark | null }) {
  if (mark === null) return null
  return (
    <span data-source-mark="" data-tone={mark.tone} className={cx("shrink-0 rounded-chip px-1.5 py-px text-fact leading-normal font-medium", TONES[mark.tone])}>
      {mark.words}
    </span>
  )
}

export function MarkedHead({ mark, children }: { readonly mark: Mark | null; readonly children: ReactNode }) {
  return (
    <span data-marked-head="" className="flex min-w-[180px] flex-1 items-center gap-2.5">
      {children}
      <SourceChip mark={mark} />
    </span>
  )
}
