/**
 * The context ⋯'s History (WC-08): the context's change log as `git log
 * --stat` reads — one row per in-place change, `date · author · subject ·
 * +a ~c −r`; a row opens to the body and the files. Presentational, in the
 * model menu's clothes; the page owns the read and the refusal.
 */

import { useState, type Ref } from "react"

import { cx, FOCUS_RING } from "../../../kit/src/index"
import type { TendContextChange } from "../../../protocol/src/client"
import { shortMachine } from "../sessions/names"

/** Who made the change, as the row says it. */
export const authorLabel = (author: TendContextChange["author"]): string => {
  if (author.kind === "user") return "you"
  if (author.kind === "session") return `${author.id} · ${shortMachine(author.machine)}`
  return `context ${author.id}`
}

/** `+a ~c −r`, as `git log --stat` totals a commit; `+n more` when a list was cut. */
export const statLabel = (files: TendContextChange["files"]): string => {
  const counts = [`+${files.added.length}`, `~${files.changed.length}`, `−${files.removed.length}`]
  return files.omitted === 0 ? counts.join(" ") : `${counts.join(" ")} +${files.omitted} more`
}

export const changeDate = (at: string): string => {
  const date = new Date(at)
  return Number.isNaN(date.getTime()) ? at : date.toLocaleDateString("en-GB", { day: "numeric", month: "short" })
}

const FILE_MARK = { added: "+", changed: "~", removed: "−" } as const

export function ContextHistoryMenu({
  ref,
  changes,
  loading,
}: {
  readonly ref?: Ref<HTMLDivElement>
  readonly changes: readonly TendContextChange[]
  readonly loading: boolean
}) {
  const [open, setOpen] = useState<string | null>(null)
  const emptyReason = loading ? "Reading the history…" : "No in-place change yet"
  return (
    <div ref={ref} role="menu" aria-label="History" data-context-history className="max-h-[60vh] w-[360px] overflow-y-auto rounded-menu bg-surface p-1 shadow-pop">
      {changes.length === 0 ? <div className="px-[10px] py-2 text-ui text-muted">{emptyReason}</div> : null}
      {changes.map((change) => {
        const expanded = open === change.requestId
        return (
          <div key={change.requestId} data-context-change={change.requestId}>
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
              <div className="px-[10px] pb-2 pt-1 text-ui text-muted" data-context-change-detail>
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
