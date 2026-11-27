import type { ReactNode } from "react"

import { Marked } from "./source-mark"

export type RecordRow = { readonly key: string; readonly title: ReactNode; readonly from: string | null; readonly ends: ReactNode; readonly open: ReactNode | null }

const ROW = "flex min-h-[44px] min-w-0 flex-wrap items-center gap-3 border-b border-line py-2 text-ui text-ink"

export function Records({ name, head, rows, empty }: { readonly name: string; readonly head: ReactNode; readonly rows: readonly RecordRow[]; readonly empty: string }) {
  return (
    <div data-records="" className="flex min-w-0 flex-col">
      <div className={ROW}>
        <span className="min-w-[180px] flex-1 break-words font-semibold">{name}</span>
        {head}
      </div>
      {rows.length === 0 ? <p className="m-0 border-b border-line py-2 text-meta text-muted">{empty}</p> : null}
      <ul aria-label={name} className="m-0 list-none p-0">
        {rows.map((row) =>
          row.open === null ? (
            <li key={row.key} data-list-item="" className={`${ROW} pl-3`}>
              <span className="min-w-0 flex-1 break-words">{row.title}</span>
              {row.from === null ? null : <Marked from={row.from}>{null}</Marked>}
              {row.ends}
            </li>
          ) : (
            <li key={row.key} data-list-item="">
              {row.open}
            </li>
          ),
        )}
      </ul>
    </div>
  )
}
