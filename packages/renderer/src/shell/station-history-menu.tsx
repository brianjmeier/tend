
import { useState } from "react"

import { cx, FOCUS_RING } from "../../../kit/src/index"
import type { TendStationChange } from "../../../protocol/src/client"
import { shortMachine } from "../sessions/names"

export const authorLabel = (author: TendStationChange["author"]): string => {
  if (author.kind === "user") return "you"
  if (author.kind === "session") return `${author.id} · ${shortMachine(author.machine)}`
  return `station ${author.id}`
}

export const statLabel = (files: TendStationChange["files"]): string => {
  const counts = [`+${files.added.length}`, `~${files.changed.length}`, `−${files.removed.length}`]
  return files.omitted === 0 ? counts.join(" ") : `${counts.join(" ")} +${files.omitted} more`
}

export const carriedLabel = (change: TendStationChange): string | null => {
  if (change.carried === undefined) return null
  const count = change.files.added.length + change.files.changed.length + change.files.removed.length + change.files.omitted
  return `Carried back into ${change.carried.from}/${change.carried.path} (slot ${change.carried.slot}) · ${count} file${count === 1 ? "" : "s"}`
}

export const changeDate =(at: string): string => {
  const date = new Date(at)
  return Number.isNaN(date.getTime()) ? at : date.toLocaleDateString("en-GB", { day: "numeric", month: "short" })
}

const FILE_MARK = { added: "+", changed: "~", removed: "−" } as const

export function StationHistoryMenu({
  changes,
}: {
  readonly changes: readonly TendStationChange[] | null
}) {
  const [open, setOpen] = useState<string | null>(null)
  const rows = changes === null ? [] : changes
  const emptyReason = changes === null ? "Reading the history…" : "No in-place change yet"
  return (
    <div role="menu" aria-label="History" data-station-history className="max-h-[60vh] w-[360px] overflow-y-auto rounded-menu bg-surface p-1 shadow-pop">
      {rows.length === 0 ? <div className="px-[10px] py-2 text-ui text-muted">{emptyReason}</div> : null}
      {rows.map((change) => {
        const expanded = open === change.requestId
        return (
          <div key={change.requestId} data-station-change={change.requestId}>
            <button
              type="button"
              role="menuitem"
              aria-expanded={expanded}
              className={cx("flex h-7 w-full min-w-0 cursor-pointer items-center gap-2 rounded-row border-0 bg-transparent px-[10px] text-left text-ui text-ink hover:bg-hover", FOCUS_RING)}
              onClick={() => setOpen(expanded ? null : change.requestId)}
            >
              <span className="flex-none font-mono text-fact text-faint">{changeDate(change.at)}</span>
              <span className="flex-none truncate text-muted">{authorLabel(change.author)}</span>
              <span className="min-w-0 flex-1 truncate">{change.subject}</span>
              <span className="ml-auto flex-none font-mono text-fact text-faint">{statLabel(change.files)}</span>
            </button>
            {expanded ? (
              <div className="px-[10px] pb-2 pt-1 text-ui text-muted" data-station-change-detail>
                {change.carried === undefined ? null : <p className="mb-2 break-all font-mono text-fact" data-station-change-carried>{carriedLabel(change)}</p>}
                {change.body.length === 0 ? null : <p className="mb-2 whitespace-pre-wrap text-ink">{change.body}</p>}
                <ul className="m-0 list-none p-0 font-mono text-fact">
                  {(["added", "changed", "removed"] as const).flatMap((kind) =>
                    change.files[kind].map((path) => (
                      <li key={`${kind}:${path}`}>
                        {FILE_MARK[kind]} {path}
                      </li>
                    )),
                  )}
                  {change.files.omitted === 0 ? null : <li>… {change.files.omitted} more</li>}
                </ul>
              </div>
            ) : null}
          </div>
        )
      })}
    </div>
  )
}
