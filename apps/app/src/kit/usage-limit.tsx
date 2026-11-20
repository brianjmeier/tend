import type { LimitMark } from "../composer/print-line"

export function UsageLimitMark({ mark }: { readonly mark: LimitMark | null }) {
  if (mark === null) return null
  if (mark.kind === "warning") return <span data-usage-limit="warning">{mark.words}</span>
  const chip = (
    <span
      data-usage-limit="exhausted"
      title={mark.title}
      className="inline-flex h-[18px] items-center overflow-hidden text-ellipsis whitespace-nowrap rounded-chip bg-transparent px-[6px] font-sans text-fact text-amber"
    >
      {mark.words}
    </span>
  )
  if (mark.below === "") return chip
  return (
    <span className="inline-flex min-w-0 max-w-full flex-col items-start gap-px">
      {chip}
      <span className="max-w-full truncate px-[6px] font-sans text-fact text-muted" title={mark.below} data-usage-limit-reason="">
        {mark.below}
      </span>
    </span>
  )
}
