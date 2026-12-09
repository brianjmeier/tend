import type { ReactNode } from "react"

import { cx } from "./icons"

export type Mark = { readonly words: string; readonly tone: "accent" | "plain" }

const TONES: Readonly<Record<Mark["tone"], string>> = { accent: "bg-accent-wash text-accent-text", plain: "bg-control text-muted" }

export function Marked({ mark, children }: { readonly mark: Mark; readonly children: ReactNode }) {
  return (
    <span data-source-mark="" data-tone={mark.tone} className="inline-flex min-w-0 max-w-full items-center gap-2.5">
      <span className={cx("shrink-0 rounded-chip px-1.5 py-px text-fact leading-normal font-medium", TONES[mark.tone])}>{mark.words}</span>
      {children}
    </span>
  )
}

export function MarkedOrBare({ mark, children }: { readonly mark: Mark | null; readonly children: ReactNode }) {
  return mark === null ? children : <Marked mark={mark}>{children}</Marked>
}

export function Trailed({ mark, children }: { readonly mark: Mark | null; readonly children: ReactNode }) {
  if (mark === null) return children
  return (
    <span className="min-w-0">
      {children}
      <span className="ml-2.5 inline-flex align-middle">
        <Marked mark={mark}>{null}</Marked>
      </span>
    </span>
  )
}
