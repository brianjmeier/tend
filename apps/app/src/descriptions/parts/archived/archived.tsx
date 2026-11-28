import { useState, type KeyboardEvent } from "react"

import { Archived } from "../../../../../../packages/kit/src/parts/archived/archived"
import type { TendyId } from "../../../../../../packages/protocol/src/index"
import { archiveView, type ArchivedRowView } from "../../../../../../packages/view/src/archive"
import type { Data } from "../../../../../../packages/view/src/index"
import { Banner } from "../../../kit/banner"
import { Confirm } from "../../../kit/confirm"
import { cx, Icon } from "../../../kit/icons"
import { MenuButton } from "../../../kit/menu"
import { EmptyState, FOCUS_RING, pressClass } from "../../../kit/primitives"
import { useLive } from "../../live"
import { usePresses } from "../../presses"
import { drawn } from "../drawing"
import { useArchive, type HeldArchive } from "./use-archive"

const NO_ROWS: readonly ArchivedRowView[] = []

type Confirming = { readonly kind: "delete"; readonly row: ArchivedRowView } | { readonly kind: "clear"; readonly count: number }

export const FOREVER_ONE = "This deletes the archived Tendy's record and its conversation for good. Commits it archived stay in the repository. This cannot be undone."

export const foreverAll = (count: number): string =>
  count === 1 ? FOREVER_ONE : `This deletes the ${count} archived Tendies' records and their conversations for good. Commits they archived stay in the repository. This cannot be undone.`

const nearest = (element: HTMLElement | null): void => element?.scrollIntoView?.({ block: "nearest" })

function ArchivePage({ title, archive, data, now, onRead }: { readonly title: string; readonly archive: HeldArchive; readonly data: Data; readonly now: number; readonly onRead: (tendy: TendyId, name: string) => void }) {
  const { surface } = archive
  const [query, setQuery] = useState("")
  const [selectedId, setSelectedId] = useState<TendyId | null>(null)
  const [confirm, setConfirm] = useState<Confirming | null>(null)
  const view = surface.phase === "ready" ? archiveView(surface.lines, data, now, query) : null
  const rows = view === null ? NO_ROWS : view.rows
  const busy = surface.phase === "ready" ? surface.busy : null
  const selected = rows.find((row) => row.id === selectedId) ?? rows[0]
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
      setConfirm({ kind: "delete", row: selected })
    }
  }
  return (
    <div className="flex min-h-0 flex-col">
      <div className="relative flex h-[50px] flex-none items-center gap-[10px] border-b border-line pl-5 pr-3" data-page-header="">
        <div className="min-w-0">
          <div data-page-title="" className="truncate text-pane-title font-semibold text-ink">
            {title}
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
        {surface.phase === "ready" && surface.lines.length > 0 ? (
          <MenuButton
            label="More archive actions"
            size={14}
            box={28}
            width={180}
            disabled={busy !== null}
            items={[{ kind: "danger", label: "Clear all", icon: "trash", onSelect: () => setConfirm({ kind: "clear", count: surface.lines.length }) }]}
          />
        ) : null}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
        {surface.phase === "failed" ? <Banner press={{ label: "Retry", icon: "retry", onPress: archive.read }}>{surface.why}</Banner> : null}
        {surface.phase === "ready" && surface.refusal !== null ? <Banner press={{ label: "Dismiss", icon: "x", onPress: archive.dismiss }}>{surface.refusal}</Banner> : null}
        {surface.phase === "ready" && surface.cleared !== null ? (
          <div role="status" data-archive-cleared="" className="px-3 py-2 text-meta text-muted">
            <p className="m-0">{surface.cleared.summary}</p>
            {surface.cleared.refused.map((refusal, index) => (
              <p key={index} className="m-0 text-ink">{`${refusal.name}: ${refusal.why}`}</p>
            ))}
          </div>
        ) : null}
        {view === null
          ? null
          : view.away.map((words) => (
              <p key={words} data-archive-away="" aria-live="polite" className="m-0 px-3 py-2 text-meta text-muted">
                {words}
              </p>
            ))}
        {view !== null && view.empty ? <EmptyState icon="archive">Nothing archived</EmptyState> : null}
        {rows.length === 0 ? null : (
          <div role="listbox" aria-label="Archived" tabIndex={0} className="outline-none" onKeyDown={(event) => onKey(event, false)}>
            {rows.map((row) => {
              const isSelected = row.id === selected?.id
              return (
                <div
                  key={row.id}
                  ref={isSelected ? nearest : undefined}
                  role="option"
                  aria-selected={isSelected}
                  data-archive-row={row.id}
                  onClick={() => setSelectedId(row.id)}
                  className={cx("group flex min-h-[54px] items-center gap-3 rounded-press border-b border-line py-2 pl-3 pr-2 hover:bg-hover", isSelected ? "bg-hover" : "", FOCUS_RING)}
                >
                  <span className="text-muted">
                    <Icon name="sprout" size={13} />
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
                    <button type="button" className={pressClass("quiet")} onClick={() => onRead(row.id, row.name)}>
                      <Icon name="read" size={14} />
                      Read
                    </button>
                    {row.restore.kind === "offered" ? (
                      <button type="button" className={pressClass("quiet")} disabled={busy !== null} onClick={() => restore(row)}>
                        <Icon name="restore" size={14} />
                        {busy?.kind === "restoring" && busy.tendy === row.id ? "Restoring…" : "Restore"}
                      </button>
                    ) : null}
                    <button type="button" className={pressClass("danger")} disabled={busy !== null} onClick={() => setConfirm({ kind: "delete", row })}>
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
          title={confirm.kind === "delete" ? confirm.row.name : "Delete everything in the archive"}
          verb={confirm.kind === "delete" ? "Delete forever" : `Delete ${confirm.count} forever`}
          icon="trash"
          onConfirm={() => {
            setConfirm(null)
            if (confirm.kind === "delete") archive.forget(confirm.row.id)
            else archive.clear()
          }}
          onCancel={() => setConfirm(null)}
        >
          {confirm.kind === "delete" ? FOREVER_ONE : foreverAll(confirm.count)}
        </Confirm>
      )}
    </div>
  )
}

function Shown({ title }: { readonly title: string }) {
  const live = useLive()
  const presses = usePresses()
  const read = (tendy: TendyId, name: string) => void presses.send({ kind: "readEnded", tendy, name })
  return <ArchivePage title={title} archive={useArchive(presses.ask, live.data, read)} data={live.data} now={live.now} onRead={read} />
}

export const DrawnArchived = drawn(Archived, ({ props }) => <Shown title={props.title} />)
