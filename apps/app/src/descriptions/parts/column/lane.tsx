import { useId, type ReactNode } from "react"

import { cx } from "../../../kit/icons"
import { StateDot } from "../../../kit/primitives"
import { COUNT_VOICE } from "../../region-kinds/count-voice"
import { InColumn } from "../drawing"

const ROW =
  "grid min-w-0 max-w-full items-start gap-2.5 @min-[420px]/lanes:grid-flow-col @min-[420px]/lanes:auto-cols-[minmax(var(--container-column),1fr)] @min-[420px]/lanes:overflow-x-auto @min-[420px]/lanes:pb-1 phone:grid-flow-row phone:auto-cols-auto phone:overflow-x-visible phone:pb-0"

export const SCROLLS_ON_ITS_OWN = "max-h-[70dvh] overflow-y-auto overscroll-contain"

export const SCROLLS_WHEN_SIDE_BY_SIDE = "@min-[420px]/lanes:max-h-[70dvh] @min-[420px]/lanes:overflow-y-auto @min-[420px]/lanes:overscroll-contain phone:max-h-none phone:overflow-y-visible"

export function Lanes({ children }: { readonly children: ReactNode }) {
  return (
    <div className="@container/lanes min-w-0 max-w-full">
      <div data-columns="" className={ROW}>
        {children}
      </div>
    </div>
  )
}

export function Lane({ name, count, waits, children }: { readonly name: string; readonly count: number; readonly waits: boolean; readonly children: ReactNode }) {
  const id = useId()
  return (
    <section aria-labelledby={id} data-group={name} data-waits={waits ? "" : undefined} className={cx("flex min-w-0 flex-col gap-2 rounded-card border p-2.5", waits ? "border-line-strong" : "border-line")}>
      <h4 id={id} className={cx("m-0 flex min-w-0 items-baseline gap-2 text-row-title font-semibold", waits ? "text-waits-text" : "text-ink")}>
        {waits ? <StateDot state="needs" size={8} className="self-center" /> : null}
        <span className="min-w-0 [overflow-wrap:anywhere]">{name}</span>
        <span className={COUNT_VOICE.quiet}>{count}</span>
      </h4>
      <InColumn>{children}</InColumn>
    </section>
  )
}
