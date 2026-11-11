
import { useEffect, useRef, useState, type KeyboardEvent } from "react"

import { ageOf, Banner, Confirm, cx, EmptyState, FOCUS_RING, Icon, MenuButton, PageHeader, Plate, Press, type PaneNav } from "../../../kit/src/index"
import type { TendArchivedBy, TendBoardStation } from "../../../protocol/src/client"
import { useNow } from "./clock"
import { compareMatches, exactIdentity, searchScorer, type SearchMatch } from "./search-match"
import type { ArchiveRow, ArchiveSessionRow, ArchiveSurface } from "./use-archive"

const matchOf = (score: ReturnType<typeof searchScorer>, row: ArchiveRow): SearchMatch | null =>
  row.kind === "session" ? score(row.title, row.subtitle, [row.callsign, row.id]) : score(row.title, undefined, [row.owner])

const identityOf = (row: ArchiveRow): readonly string[] =>
  row.kind === "session" ? [row.title, row.callsign, row.id] : [row.title]

const searched = (rows: readonly ArchiveRow[], query: string): ArchiveRow[] => {
  const score = searchScorer(query)
  const isNamed = exactIdentity(query)
  const matched = rows
    .flatMap((row) => {
      const match = matchOf(score, row)
      return match === null ? [] : [{ row, match }]
    })
    .sort((a, b) => compareMatches(a.match, b.match))
    .map(({ row }) => row)
  const named = matched.filter((row) => isNamed(identityOf(row)))
  return named.length > 0 ? named : matched
}

const archivedAtOf = (row: ArchiveRow): number => {
  if (row.kind !== "session" || row.archivedAt === undefined) return Number.NEGATIVE_INFINITY
  const at = Date.parse(row.archivedAt)
  return Number.isNaN(at) ? Number.NEGATIVE_INFINITY : at
}

const newestFirst = (rows: readonly ArchiveRow[]): ArchiveRow[] =>
  [...rows].sort((a, b) => {
    const left = archivedAtOf(a)
    const right = archivedAtOf(b)
    if (left === right) return 0
    return left > right ? -1 : 1
  })

const byWhom = (by: TendArchivedBy | undefined, titleOf: (stationId: string) => string): string => {
  if (by === undefined) return ""
  if (by.kind === "person") return " by you"
  if (by.kind === "itself") return " by itself"
  return ` by ${titleOf(by.stationId)}`
}

const metaOf = (row: ArchiveSessionRow, now: number, titleOf: (stationId: string) => string): readonly string[] => [
  ...(row.machine === undefined || row.machine === "local" ? [] : [row.machine]),
  ...(row.archivedAt === undefined ? [] : [`archived ${ageOf(row.archivedAt, now)} ago${byWhom(row.archivedBy, titleOf)}`]),
]

export function ArchivePage({
  surface,
  stations,
  onRestore,
  onRemove,
  onClear,
  onRetry,
  nav,
  phone,
  inset,
}: {
  readonly surface: ArchiveSurface
  readonly nav?: PaneNav
  readonly phone?: boolean
  readonly inset?: boolean
  readonly stations: readonly TendBoardStation[]
  readonly onRestore: (row: ArchiveRow) => void
  readonly onRemove: (row: ArchiveRow) => void
  readonly onClear: () => void
  readonly onRetry: () => void
}) {
  const [query, setQuery] = useState("")
  const [selectedKey, setSelectedKey] = useState<string | null>(null)
  const list = useRef<HTMLDivElement>(null)
  const now = useNow()
  const [confirm, setConfirm] = useState<
    | { readonly kind: "delete"; readonly row: ArchiveRow }
    | { readonly kind: "clear"; readonly count: number }
    | null
  >(null)
  const titleOf = (stationId: string) =>
    stations.find((station) => station.id === stationId)?.title ?? stationId
  const restoring = surface.phase === "ready" ? surface.restoring : null
  const deleting = surface.phase === "ready" ? surface.deleting : null
  const clearing = surface.phase === "ready" && surface.clearing
  const busy = restoring !== null || deleting !== null || clearing
  const rowCount = surface.phase === "ready" ? surface.rows.length : 0
  const groups =
    surface.phase !== "ready"
      ? new Map<string, ArchiveRow[]>()
      : (query.trim().length === 0 ? newestFirst(surface.rows) : searched(surface.rows, query))
          .reduce<Map<string, ArchiveRow[]>>((map, row) => {
            const label = row.kind === "session" ? titleOf(row.stationId) : `Boards · ${row.owner}`
            map.set(label, [...(map.get(label) ?? []), row])
            return map
          }, new Map())
  const visible = [...groups.values()].flat()
  const selected = visible.find((row) => row.key === selectedKey) ?? visible[0]
  useEffect(() => {
    if (selected === undefined) return
    list.current?.querySelector(`[data-archive-row="${CSS.escape(selected.key)}"]`)?.scrollIntoView?.({ block: "nearest" })
  }, [selected?.key])
  const onKey = (event: KeyboardEvent<HTMLElement>, inSearch: boolean) => {
    if (selected === undefined || busy) return
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault()
      const at = visible.indexOf(selected)
      const next = visible[Math.min(visible.length - 1, Math.max(0, at + (event.key === "ArrowDown" ? 1 : -1)))]
      if (next !== undefined) setSelectedKey(next.key)
      return
    }
    if (event.key === "Enter") {
      event.preventDefault()
      onRestore(selected)
      return
    }
    if (!inSearch && event.key === "Backspace" && event.metaKey) {
      event.preventDefault()
      setConfirm({ kind: "delete", row: selected })
    }
  }
  const search = (
    <label
      className={cx(
        "flex items-center rounded-press border border-line text-faint",
        phone ? "h-10 min-w-0 flex-1 gap-2 rounded-[10px] bg-surface px-3 text-[15px]" : "h-7 w-[180px] gap-[6px] px-2 text-meta",
      )}
    >
      <Icon name="search" size={phone ? 16 : 13} />
      <input
        aria-label="Search the archive"
        className={cx("min-w-0 flex-1 border-0 bg-transparent p-0 font-sans text-ink outline-none placeholder:text-faint", phone ? "text-[15px]" : "text-meta")}
        placeholder="Search"
        value={query}
        onInput={(event) => setQuery((event.target as HTMLInputElement).value)}
        onKeyDown={(event) => onKey(event, true)}
      />
    </label>
  )
  const headerActions = (
    <div className="flex min-w-0 items-center gap-2">
      {search}
      {rowCount > 0 ? (
        <MenuButton
          label="More archive actions"
          disabled={busy}
          items={[{ label: "Clear all", danger: true, onSelect: () => setConfirm({ kind: "clear", count: rowCount }) }]}
        />
      ) : null}
    </div>
  )
  return (
    <>
      <PageHeader title="Archive" sub={surface.phase === "ready" ? `${surface.rows.length} archived` : ""} nav={nav} phone={phone} inset={inset}>
        {phone ? null : headerActions}
      </PageHeader>
      {phone ? <div className="mx-4 mb-1 mt-[10px]">{headerActions}</div> : null}
      <div className={phone ? "min-h-0 flex-1 overflow-y-auto pb-[env(safe-area-inset-bottom)]" : "min-h-0 flex-1 overflow-y-auto px-2 pb-2"}>
        {surface.phase === "failed" ? (
          <Banner tone="lost" onRetry={onRetry}>
            {surface.message}
          </Banner>
        ) : null}
        {surface.phase === "ready" && surface.cleared !== null ? (
          <div role="status" data-archive-cleared="" className="px-3 py-2 text-meta text-muted">
            <p className="m-0">{surface.cleared.summary}</p>
            {surface.cleared.refused.map((refusal, index) => (
              <p key={index} className="m-0 text-ink">{`${refusal.title}: ${refusal.reason}`}</p>
            ))}
          </div>
        ) : null}
        {surface.phase === "ready"
          ? surface.unreachable.map((machine) => (
              <div key={machine.machineId} role="status" data-archive-waiting={machine.machineId} title={machine.detail} className="flex items-center gap-2 px-3 py-2 text-meta text-muted">
                <span className="min-w-0 flex-1">{`${machine.machineId} didn't answer, so its archived sessions are missing.`}</span>
                <Press kind="quiet" size="sm" onClick={onRetry}>
                  Retry
                </Press>
              </div>
            ))
          : null}
        {surface.phase === "ready" && surface.rows.length === 0 ? (
          <EmptyState icon="archive">Nothing archived</EmptyState>
        ) : null}
        {visible.length === 0 ? null : (
          <div ref={list} role="listbox" aria-label="Archived" tabIndex={0} className="outline-none" onKeyDown={(event) => onKey(event, false)}>
            {[...groups].map(([label, rows]) => (
              <div key={label} role="group" aria-label={label}>
                <Plate label={label} count={rows.length} />
                {rows.map((row) => {
                  const isSelected = row.key === selected?.key
                  return (
                    <div
                      key={row.key}
                      role="option"
                      aria-selected={isSelected}
                      data-archive-row={row.key}
                      onClick={() => setSelectedKey(row.key)}
                      className={cx(
                        "group flex items-center gap-3 rounded-press border-b border-line pl-3 pr-2 hover:bg-hover",
                        "phone:gap-[10px] phone:rounded-none phone:border-0 phone:px-4",
                        row.kind === "session" ? "min-h-[54px] py-2 phone:min-h-[60px]" : "h-[38px] phone:h-11",
                        isSelected ? "bg-hover" : "",
                        FOCUS_RING,
                      )}
                    >
                      <span className="text-muted phone:text-faint">
                        <Icon name={row.kind === "session" ? "leaf" : "shapes"} size={phone ? 14 : 13} />
                      </span>
                      <span className="min-w-0 flex-1 truncate text-row-title font-medium text-ink phone:text-[15px] phone:font-normal" title={row.kind === "session" ? row.id : row.boardId}>
                        {row.title}
                        {row.kind !== "session" || row.subtitle === undefined ? null : <span data-session-subtitle="" title={row.subtitle} className="block truncate text-meta font-normal text-muted">{row.subtitle}</span>}
                        {row.kind !== "session" ? null : (
                          <span data-archive-meta="" className="block truncate text-meta font-normal text-faint">
                            <span data-session-callsign="">{row.callsign}</span>
                            {metaOf(row, now, titleOf).map((part) => ` · ${part}`).join("")}
                          </span>
                        )}
                      </span>
                      <span
                        data-archive-actions=""
                        data-shown={isSelected ? "" : undefined}
                        className={cx("flex items-center gap-1", isSelected ? "opacity-100" : "opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 phone:opacity-100")}
                      >
                        <Press kind="quiet" size="sm" disabled={busy} onClick={() => onRestore(row)}>
                          {restoring === row.key ? "Restoring…" : "Restore"}
                        </Press>
                        <Press kind="danger" size="sm" disabled={busy} onClick={() => setConfirm({ kind: "delete", row })}>
                          {deleting === row.key ? "Deleting…" : "Delete"}
                        </Press>
                      </span>
                    </div>
                  )
                })}
              </div>
            ))}
          </div>
        )}
      </div>
      {confirm === null ? null : (
        <Confirm
          title={confirm.kind === "delete" ? confirm.row.title : "Delete everything in the archive"}
          verb={confirm.kind === "delete" ? "Delete forever" : `Delete ${confirm.count} forever`}
          onConfirm={() => {
            const choice = confirm
            setConfirm(null)
            if (choice.kind === "delete") onRemove(choice.row)
            else onClear()
          }}
          onCancel={() => setConfirm(null)}
        >
          {confirm.kind === "delete" && confirm.row.kind === "board"
            ? "This permanently deletes the closed board and its comments."
            : "This permanently deletes the archived sessions and their managed resources, including local edits and unpushed commits in managed checkouts, and the closed boards listed here."}
          {" This cannot be undone."}
        </Confirm>
      )}
    </>
  )
}
