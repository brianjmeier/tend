import type { ReactNode } from "react"

export function Marked({ from, children }: { readonly from: string; readonly children: ReactNode }) {
  return (
    <span data-source-mark="" className="inline-flex min-w-0 max-w-full flex-wrap items-center gap-2">
      <span className="min-w-0 break-words text-meta text-muted">{from}</span>
      {children}
    </span>
  )
}

export function SourceMark({ from }: { readonly from: string }) {
  return <Marked from={from}>{null}</Marked>
}

export function SourceMarkOrNone({ from }: { readonly from: string | null }) {
  return from === null ? null : <SourceMark from={from} />
}
