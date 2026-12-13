import type { ReactNode } from "react"

import { cx } from "./icons"
import { MarkedHead, type Mark } from "./source-mark"
import { GlyphPress } from "./glyph-press"

export type RecordMarks = { readonly [attribute: `data-${string}`]: string }

const LINE = "flex min-h-[42px] touch:min-h-11 min-w-0 flex-wrap items-center gap-x-2.5 gap-y-2 py-[9px] text-row-title text-ink"

export const UNDER_MARK = "row-inset-6.5"

export function RecordLine({ marks, title, from, facts, ends, under, busy }: { readonly marks: RecordMarks; readonly title: ReactNode; readonly from: Mark | null; readonly facts: ReactNode; readonly ends: ReactNode; readonly under: ReactNode; readonly busy: boolean }) {
  return (
    <li data-list-item="" {...marks} aria-busy={busy} className="@container/record border-b border-line row-inset">
      <div className={LINE}>
        <MarkedHead mark={from}>
          <span data-record-title="" className="flex min-w-0 flex-1 flex-wrap items-center gap-2 break-words">
            {title}
          </span>
        </MarkedHead>
        {facts === null && ends === null ? null : (
          <span className={cx("ml-auto flex min-w-0 max-w-full flex-wrap items-center justify-end gap-3", facts === null ? null : "@max-[520px]/record:contents")}>
            {facts === null ? null : (
              <span data-record-facts="" className="flex min-w-0 flex-wrap items-center gap-3 @max-[520px]/record:basis-full">
                {facts}
              </span>
            )}
            {ends === null ? null : (
              <span data-record-ends="" className={cx("flex min-w-0 max-w-full flex-wrap items-center justify-end gap-3", facts === null ? null : "@max-[520px]/record:order-last @max-[520px]/record:basis-full")}>
                {ends}
              </span>
            )}
          </span>
        )}
        {under === null ? null : <div className="flex min-w-0 basis-full flex-col gap-1">{under}</div>}
      </div>
    </li>
  )
}

export function RecordOpen({ marks, children }: { readonly marks: RecordMarks; readonly children: ReactNode }) {
  return (
    <li data-list-item="" {...marks}>
      {children}
    </li>
  )
}

export function Records({ name, mark, head, rows, empty }: { readonly name: string; readonly mark: ReactNode; readonly head: ReactNode; readonly rows: readonly ReactNode[]; readonly empty: string | null }) {
  return (
    <div data-records="" className="flex min-w-0 flex-col">
      <div className={`${LINE} border-b border-line row-inset`}>
        {mark}
        <span className="min-w-[180px] flex-1 break-words font-semibold">{name}</span>
        {head}
      </div>
      {rows.length === 0 && empty !== null ? <p className={cx("m-0 border-b border-line py-2 text-meta text-muted", mark === null ? "row-inset" : UNDER_MARK)}>{empty}</p> : null}
      <ul aria-label={name} className={cx("m-0 list-none p-0", mark === null ? null : "[&>li]:row-inset-6.5")}>
        {rows}
      </ul>
    </div>
  )
}

export function RemovePress({ name, onRemove }: { readonly name: string; readonly onRemove: () => void }) {
  return (
    <GlyphPress glyph="trash" words={`Remove ${name}`} keys={null} look="row" current={false} disabled={false} onPress={onRemove} />
  )
}
