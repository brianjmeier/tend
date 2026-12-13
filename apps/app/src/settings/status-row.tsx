import type { ReactNode } from "react"

import { cx } from "../kit/icons"
import { Status, type StatusTone } from "../kit/status"
import { ROW_LINE, SETTING } from "./row"

export type RowStatus = { readonly tone: StatusTone; readonly words: string }

export function StatusRow({ marks, title, status, under, markInset, press, more }: { readonly marks: { readonly [attribute: `data-${string}`]: string }; readonly title: ReactNode; readonly status: RowStatus | null; readonly under: ReactNode; readonly markInset: boolean; readonly press: ReactNode; readonly more: ReactNode }) {
  return (
    <div {...marks} className={SETTING}>
      <div className={ROW_LINE}>
        <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2.5 gap-y-1">
          <span className="flex min-w-[min(100%,240px)] flex-1">{title}</span>
          {status === null ? null : (
            <span className={cx("min-w-0", markInset && "pl-[22px]")}>
              <Status tone={status.tone} words={status.words} />
            </span>
          )}
        </span>
        {press}
        {more ?? <span aria-hidden="true" className="size-6 flex-none touch:size-11" />}
      </div>
      {under === null ? null : <div className="flex min-w-0 flex-col gap-1 pb-2">{under}</div>}
    </div>
  )
}
