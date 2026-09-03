/**
 * The Archive page (h6): rows grouped by context, a search, Restore on
 * hover; titles are the goal, never the slot id. Built from the kit and
 * h6's words — not drawn (ledger).
 */

import { useState } from "react"

import { Banner, cx, FOCUS_RING, Icon, Plate, Press } from "../kit"
import type { TendBoardContext } from "../client"
import { goalOfName } from "../session/names"
import type { ArchiveRow, ArchiveSurface } from "./use-archive"

export function ArchivePage({
  surface,
  contexts,
  onRestore,
  onRetry,
}: {
  readonly surface: ArchiveSurface
  readonly contexts: readonly TendBoardContext[]
  readonly onRestore: (row: ArchiveRow) => void
  readonly onRetry: () => void
}) {
  const [query, setQuery] = useState("")
  const titleOf = (contextId: string) =>
    contexts.find((context) => context.id === contextId)?.title ?? contextId
  /* The one restore in flight, when the list is readable at all. */
  const restoring = surface.phase === "ready" ? surface.restoring : null
  const groups =
    surface.phase !== "ready"
      ? new Map<string, ArchiveRow[]>()
      : surface.rows
          .filter((row) => row.title.toLowerCase().includes(query.trim().toLowerCase()))
          .reduce<Map<string, ArchiveRow[]>>((map, row) => {
            const label = row.kind === "session" ? titleOf(row.contextId) : `Boards · ${row.owner}`
            map.set(label, [...(map.get(label) ?? []), row])
            return map
          }, new Map())
  return (
    <>
      <div className="flex h-[50px] flex-none items-center gap-[10px] border-b border-line pl-5 pr-3" data-tauri-drag-region="">
        <div className="min-w-0">
          <div className="text-pane-title font-semibold text-ink">Archive</div>
          <div className="text-meta text-muted">
            {surface.phase === "ready" ? `${surface.rows.length} archived` : ""}
          </div>
        </div>
        <span className="flex-1" data-tauri-drag-region="" />
        <label className="flex h-7 w-[180px] items-center gap-[6px] rounded-press border border-line px-2 text-note text-faint">
          <Icon name="search" size={13} />
          <input
            aria-label="Search the archive"
            className="min-w-0 flex-1 border-0 bg-transparent p-0 font-sans text-note text-ink outline-none placeholder:text-faint"
            placeholder="Search"
            value={query}
            onInput={(event) => setQuery((event.target as HTMLInputElement).value)}
          />
        </label>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
        {surface.phase === "failed" ? (
          <Banner tone="lost" onRetry={onRetry}>
            {surface.message}
          </Banner>
        ) : null}
        {/* A machine the daemon could not reach: its rows are missing, the
            reachable ones stand (h8). */}
        {surface.phase === "ready"
          ? surface.unreachable.map((machine) => (
              <Banner key={machine.machineId} tone="lost" onRetry={onRetry}>
                {machine.detail}
              </Banner>
            ))
          : null}
        {surface.phase === "ready" && surface.rows.length === 0 ? (
          <div className="px-3 py-2 text-row-title text-muted">Nothing archived</div>
        ) : null}
        {[...groups].map(([label, rows]) => (
          <div key={label}>
            <Plate label={label} count={rows.length} />
            {rows.map((row) => (
              <div
                key={row.key}
                className={cx(
                  "group flex h-[38px] items-center gap-3 rounded-press border-b border-line pl-3 pr-2 hover:bg-hover",
                  FOCUS_RING,
                )}
              >
                <span className="text-muted">
                  <Icon name={row.kind === "session" ? "leaf" : "shapes"} size={13} />
                </span>
                <span className="min-w-0 flex-1 truncate text-row-title font-medium text-ink" title={row.kind === "session" ? row.id : row.boardId}>
                  {goalOfName(row.title)}
                </span>
                <span className="opacity-0 group-hover:opacity-100 group-focus-within:opacity-100">
                  <Press kind="quiet" size="sm" disabled={restoring !== null} onClick={() => onRestore(row)}>
                    {restoring === row.key ? "Restoring…" : "Restore"}
                  </Press>
                </span>
              </div>
            ))}
          </div>
        ))}
      </div>
    </>
  )
}
