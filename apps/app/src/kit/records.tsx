import type { ReactNode } from "react"

import { Icon } from "./icons"
import { pressClass } from "./primitives"
import { Marked } from "./source-mark"

export type RecordMarks = { readonly [attribute: `data-${string}`]: string }

const LINE = "flex min-h-[44px] min-w-0 flex-wrap items-center gap-3 py-2 text-ui text-ink"

export function RecordLine({ marks, title, from, ends, under, busy }: { readonly marks: RecordMarks; readonly title: ReactNode; readonly from: string | null; readonly ends: ReactNode; readonly under: ReactNode; readonly busy: boolean }) {
  return (
    <li data-list-item="" {...marks} aria-busy={busy} className="border-b border-line pl-3">
      <div className={LINE}>
        <span data-record-title="" className="flex min-w-[180px] flex-1 flex-wrap items-center gap-2 break-words">{title}</span>
        {from === null ? null : <Marked from={from}>{null}</Marked>}
        {ends === null ? null : (
          <span data-record-ends="" className="flex min-w-0 flex-wrap items-center gap-3">
            {ends}
          </span>
        )}
      </div>
      {under === null ? null : <div className="flex min-w-0 flex-col gap-1 pb-2">{under}</div>}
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
      <div className={`${LINE} border-b border-line`}>
        {mark}
        <span className="min-w-[180px] flex-1 break-words font-semibold">{name}</span>
        {head}
      </div>
      {rows.length === 0 && empty !== null ? <p className="m-0 border-b border-line py-2 text-meta text-muted">{empty}</p> : null}
      <ul aria-label={name} className="m-0 list-none p-0">
        {rows}
      </ul>
    </div>
  )
}

export function RemovePress({ name, onRemove }: { readonly name: string; readonly onRemove: () => void }) {
  return (
    <button type="button" aria-label={`Remove ${name}`} className={pressClass("ghost")} onClick={onRemove}>
      <Icon name="trash" size={14} />
      Remove
    </button>
  )
}
