import { useEffect, useRef, useState, type KeyboardEvent } from "react"

import type { TendyId } from "../../../../packages/protocol/src/index"
import { archiveView, type ArchivedRowView } from "../../../../packages/view/src/archive"
import type { Data } from "../../../../packages/view/src/index"
import { Banner } from "../kit/banner"
import { Confirm } from "../kit/confirm"
import { cx, Icon } from "../kit/icons"
import { EmptyState, FOCUS_RING, pressClass } from "../kit/primitives"
import type { HeldArchive } from "./use-archive"

const NO_ROWS: readonly ArchivedRowView[] = []

export function ArchivePage({ archive, data, now }: { readonly archive: HeldArchive; readonly data: Data; readonly now: number }) {
  const { surface } = archive
  const [query, setQuery] = useState("")
  const [selectedId, setSelectedId] = useState<TendyId | null>(null)
  const [confirm, setConfirm] = useState<ArchivedRowView | null>(null)
  const list = useRef<HTMLDivElement>(null)
  const view = surface.phase === "ready" ? archiveView(surface.lines, data, now, query) : null
  const rows = view === null ? NO_ROWS : view.rows
  const busy = surface.phase === "ready" ? surface.busy : null
  const selected = rows.find((row) => row.id === selectedId) ?? rows[0]
  useEffect(() => {
    if (selected === undefined) return
    list.current?.querySelector(`[data-archive-row="${CSS.escape(selected.id)}"]`)?.scrollIntoView?.({ block: "nearest" })
  }, [selected?.id])
  const restore = (row: ArchivedRowView) => {
    if (row.restore.kind === "offered") archive.restore(row.id, row.name)
  }
  const onKey = (event: KeyboardEvent<HTMLElement>, inSearch: boolean) => {
    if (selected === undefined || busy !== null) return
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault()
      const at = rows.indexOf(selected)
      const next = rows[Math.min(rows.length - 1, Math.max(0, at + (event.key === "ArrowDown" ? 1 : -1)))]
      if (next !== undefined) setSelectedId(next.id)
      return
    }
    if (event.key === "Enter") {
      event.preventDefault()
      restore(selected)
      return
    }
    if (!inSearch && event.key === "Backspace" && event.metaKey) {
      event.preventDefault()
      setConfirm(selected)
    }
  }
  return (
    <>
      <div className="relative flex h-[50px] flex-none items-center gap-[10px] border-b border-line pl-5 pr-3" data-page-header="">
        <div className="min-w-0">
          <div data-page-title="" className="truncate text-pane-title font-semibold text-ink">
            Archive
          </div>
          <div className="truncate text-meta text-muted">{view === null ? "" : view.sub}</div>
        </div>
        <span className="flex-1" />
        <label className="flex h-7 w-[180px] items-center gap-[6px] rounded-press border border-line px-2 text-meta text-faint">
          <Icon name="search" size={13} />
          <input
            aria-label="Search the archive"
            className="min-w-0 flex-1 border-0 bg-transparent p-0 font-sans text-meta text-ink outline-none placeholder:text-faint"
            placeholder="Search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => onKey(event, true)}
          />
        </label>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
        {surface.phase === "failed" ? <Banner press={{ label: "Retry", icon: "retry", onPress: archive.read }}>{surface.why}</Banner> : null}
        {surface.phase === "ready" && surface.refusal !== null ? <Banner press={{ label: "Dismiss", icon: "x", onPress: archive.dismiss }}>{surface.refusal}</Banner> : null}
        {view !== null && view.empty ? <EmptyState icon="archive">Nothing archived</EmptyState> : null}
        {rows.length === 0 ? null : (
          <div ref={list} role="listbox" aria-label="Archived" tabIndex={0} className="outline-none" onKeyDown={(event) => onKey(event, false)}>
            {rows.map((row) => {
              const isSelected = row.id === selected?.id
              return (
                <div
                  key={row.id}
                  role="option"
                  aria-selected={isSelected}
                  data-archive-row={row.id}
                  onClick={() => setSelectedId(row.id)}
                  className={cx("group flex min-h-[54px] items-center gap-3 rounded-press border-b border-line py-2 pl-3 pr-2 hover:bg-hover", isSelected ? "bg-hover" : "", FOCUS_RING)}
                >
                  <span className="text-muted">
                    <Icon name="leaf" size={13} />
                  </span>
                  <span className="min-w-0 flex-1 truncate text-row-title font-medium text-ink" title={row.id}>
                    {row.name}
                    {row.why === null ? null : (
                      <span data-archive-why="" title={row.why} className="block truncate text-meta font-normal text-muted">
                        {row.why}
                      </span>
                    )}
                    <span data-archive-meta="" className="block truncate text-meta font-normal text-faint">
                      {row.meta}
                    </span>
                    {row.restore.kind === "notKept" ? (
                      <span data-archive-not-kept="" className="block truncate text-meta font-normal text-faint">
                        {row.restore.words}
                      </span>
                    ) : null}
                  </span>
                  <span
                    data-archive-actions=""
                    data-shown={isSelected ? "" : undefined}
                    className={cx("flex items-center gap-1", isSelected ? "opacity-100" : "opacity-0 group-hover:opacity-100 group-focus-within:opacity-100")}
                  >
                    {row.restore.kind === "offered" ? (
                      <button type="button" className={pressClass("quiet")} disabled={busy !== null} onClick={() => restore(row)}>
                        <Icon name="restore" size={14} />
                        {busy?.kind === "restoring" && busy.tendy === row.id ? "Restoring…" : "Restore"}
                      </button>
                    ) : null}
                    <button type="button" className={pressClass("danger")} disabled={busy !== null} onClick={() => setConfirm(row)}>
                      <Icon name="trash" size={14} />
                      {busy?.kind === "deleting" && busy.tendy === row.id ? "Deleting…" : "Delete"}
                    </button>
                  </span>
                </div>
              )
            })}
          </div>
        )}
      </div>
      {confirm === null ? null : (
        <Confirm
          title={confirm.name}
          verb="Delete forever"
          onConfirm={() => {
            setConfirm(null)
            archive.forget(confirm.id)
          }}
          onCancel={() => setConfirm(null)}
        >
          This deletes the archived Tendy's record and its conversation for good. Commits it archived stay in the repository. This cannot be undone.
        </Confirm>
      )}
    </>
  )
}
