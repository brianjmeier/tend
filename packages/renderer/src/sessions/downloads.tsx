import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react"

import { cx, Icon, Press } from "../../../kit/src/index"
import { useTimers } from "../../../kit/src/clock"
import type { TendDownloadsPort } from "../../../protocol/src/client"
import type { DownloadRecord } from "../../../protocol/src/given-files"
import { openMachineFileLink } from "../platform/machine-file-links"

export const DOWNLOADS_BUSY_POLL_MS = 500

export type DownloadsView = {
  readonly records: readonly DownloadRecord[]
  readonly canAct: boolean
  readonly open: (record: DownloadRecord) => void
  readonly again: (record: DownloadRecord) => void
  readonly retry: (record: DownloadRecord) => void
}

export const DownloadsShelf = createContext<DownloadsView | null>(null)

export const useDownloads = (): DownloadsView | null => useContext(DownloadsShelf)

export const sessionDownloads = (view: DownloadsView | null, sessionId: string): readonly DownloadRecord[] =>
  view === null ? [] : view.records.filter((record) => record.session === sessionId)

const folderOf = (path: string): string => path.slice(0, Math.max(1, path.lastIndexOf("/")))

/** Reads the download records of the computer running the Tend app when
 *  the board changes, and every half second while one is moving. */
export const useDownloadsFeed = (port: TendDownloadsPort, options: { readonly canAct: boolean; readonly changes: (listener: () => void) => () => void; readonly onRefusal: (error: unknown) => void }): DownloadsView => {
  const timers = useTimers()
  const [records, setRecords] = useState<readonly DownloadRecord[]>([])
  const refusal = useRef(options.onRefusal)
  refusal.current = options.onRefusal
  const poke = useRef<() => void>(() => {})
  const { changes } = options
  useEffect(() => {
    let live = true
    let handle: unknown
    let reading = false
    let again = false
    const read = (): void => {
      if (reading) { again = true; return }
      reading = true
      timers.clearTimeout(handle)
      handle = undefined
      const settled = (downloads: readonly DownloadRecord[] | null): void => {
        reading = false
        if (!live) return
        if (downloads !== null) setRecords(downloads)
        if (again) { again = false; read(); return }
        if (downloads?.some((record) => record.state === "downloading") === true) handle = timers.setTimeout(read, DOWNLOADS_BUSY_POLL_MS)
      }
      port.list().then(({ downloads }) => { settled(downloads) }, () => { settled(null) })
    }
    poke.current = read
    read()
    const stop = changes(read)
    return () => { live = false; stop(); timers.clearTimeout(handle) }
  }, [port, timers, changes])
  const settle = (work: Promise<unknown>): void => {
    work.then(() => { poke.current() }, (error: unknown) => { refusal.current(error) })
  }
  return {
    records,
    canAct: options.canAct,
    open: (record) => {
      if (record.path !== null) openMachineFileLink({ machine: "local", path: folderOf(record.path) }, (words) => { refusal.current(new Error(words)) })
    },
    again: (record) => { settle(port.again(record.id)) },
    retry: (record) => { settle(port.retry(record.id)) },
  }
}

export function DownloadsProvider({ view, children }: { readonly view: DownloadsView; readonly children: ReactNode }) {
  return <DownloadsShelf.Provider value={view}>{children}</DownloadsShelf.Provider>
}

export const sizeWords = (bytes: number): string => {
  if (bytes < 1024) return `${String(bytes)} bytes`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`
}

const stateWords = (record: DownloadRecord): string => {
  if (record.state === "done") return `${sizeWords(record.bytes)} · in Downloads/Tend/${record.callsign}`
  if (record.state === "failed") return `Failed: ${record.cause ?? "the download stopped"}`
  return `${sizeWords(record.doneBytes)} of ${sizeWords(record.bytes)}`
}

function Progress({ record }: { readonly record: DownloadRecord }) {
  const share = record.bytes === 0 ? 1 : record.doneBytes / record.bytes
  const percent = Math.round(Math.min(1, share) * 100)
  return (
    <div role="progressbar" aria-label={`Downloading ${record.name}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}
      className="mt-1 h-1 w-full overflow-hidden rounded-full bg-line">
      <div className="h-full bg-accent" style={{ width: `${String(percent)}%` }} />
    </div>
  )
}

/** One file an agent gave: its name, label, size and how far it came. */
export function FileCard({ record, view, className }: { readonly record: DownloadRecord; readonly view: DownloadsView; readonly className?: string }) {
  return (
    <div data-download={record.state} className={cx("my-1 rounded-card border border-line bg-surface px-3 py-2", className)}>
      <div className="flex min-w-0 items-center gap-2">
        <Icon name="file" size={14} />
        <span className="min-w-0 truncate font-medium text-ink">{record.name}</span>
        {record.label === null ? null : <span className="min-w-0 truncate text-meta text-muted">{record.label}</span>}
      </div>
      <p className={cx("mt-0.5 font-mono text-fact", record.state === "failed" ? "text-red" : "text-faint")}>{stateWords(record)}</p>
      {record.state === "downloading" ? <Progress record={record} /> : null}
      {!view.canAct || record.state === "downloading" ? null : (
        <div className="mt-1 flex gap-1">
          {record.state === "done" ? <Press kind="quiet" size="sm" icon="folder" onClick={() => { view.open(record) }}>Open</Press> : null}
          {record.state === "done" ? <Press kind="quiet" size="sm" icon="refresh" onClick={() => { view.again(record) }}>Download again</Press> : null}
          {record.state === "failed" ? <Press kind="quiet" size="sm" icon="refresh" onClick={() => { view.retry(record) }}>Retry</Press> : null}
        </div>
      )}
    </div>
  )
}

/** The card a files.give call shows in chat: the newest download of that give. */
export function GivenFileCard({ give, fallback }: { readonly give: string; readonly fallback: { readonly name: string; readonly bytes: number } }) {
  const view = useDownloads()
  const record = view?.records.filter((candidate) => candidate.give === give).at(-1)
  if (view === null || record === undefined) {
    return (
      <div data-download="unknown" className="my-1 flex items-center gap-2 rounded-card border border-line bg-surface px-3 py-2">
        <Icon name="file" size={14} />
        <span className="min-w-0 truncate font-medium text-ink">{fallback.name}</span>
        <span className="font-mono text-fact text-faint">{sizeWords(fallback.bytes)}</span>
      </div>
    )
  }
  return <FileCard record={record} view={view} />
}

/** A session's downloads, newest last, as the session menu opens them. */
export function DownloadsList({ sessionId, view }: { readonly sessionId: string; readonly view: DownloadsView }) {
  const records = sessionDownloads(view, sessionId)
  if (records.length === 0) return <p className="text-ui text-muted">This session has given you no files.</p>
  return <div className="flex flex-col">{records.map((record) => <FileCard key={record.id} record={record} view={view} />)}</div>
}

export function DownloadsDialog({ sessionId, title, view, onClose }: { readonly sessionId: string; readonly title: string; readonly view: DownloadsView; readonly onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-[var(--z-dialog)] grid place-items-center bg-scrim" onClick={onClose}
      onKeyDown={(event) => { if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); onClose() } }}>
      <div role="dialog" aria-modal="true" aria-label={title} className="max-h-[70vh] w-[420px] overflow-auto rounded-palette bg-surface p-4 shadow-pop"
        onClick={(event) => { event.stopPropagation() }}>
        <div className="mb-2 flex items-center justify-between">
          <div className="text-pane-title font-semibold text-ink">{title}</div>
          <Press kind="quiet" size="sm" onClick={onClose}>Close</Press>
        </div>
        <DownloadsList sessionId={sessionId} view={view} />
      </div>
    </div>
  )
}
