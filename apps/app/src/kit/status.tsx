import { cx } from "./icons"

export type StatusTone = "fine" | "needs" | "off"

const DOTS: Readonly<Record<StatusTone, string>> = { fine: "bg-accent", needs: "bg-amber", off: "bg-line-strong" }

const WORDS: Readonly<Record<StatusTone, string>> = { fine: "text-muted", needs: "text-amber", off: "text-muted" }

export function Status({ tone, words }: { readonly tone: StatusTone; readonly words: string }) {
  return (
    <span data-status="" data-tone={tone} className={cx("inline-flex min-w-0 items-center gap-1.5 text-meta", WORDS[tone])}>
      <span aria-hidden="true" className={cx("size-[7px] flex-none rounded-full", DOTS[tone])} />
      <span className="min-w-0 [overflow-wrap:anywhere]">{words}</span>
    </span>
  )
}
