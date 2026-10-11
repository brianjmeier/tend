import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react"

import type { SessionFileReading, SessionFileStamp, SessionFolderListing } from "../../protocol/src/session-files"
import { useTimers } from "./clock"
import { cx } from "./cx"
import { Icon } from "./icons"
import { Wait } from "./loader"
import { isMarkdownPath, MarkdownPreview } from "./markdown-preview"
import { FOCUS_RING, IconButton } from "./primitives"
import { EmptyState } from "./rows"

/** A session's working folder as the Desk reads it. Paths are relative to
 *  the folder; `openInEditor` takes the absolute path on the machine. */
export type DeskFilesPort = {
  readonly list: (path: string) => Promise<SessionFolderListing>
  readonly read: (path: string, known: SessionFileStamp | null) => Promise<SessionFileReading>
  readonly openInEditor: ((path: string, line: number | null) => void) | null
}

/** A file to put in front of the person, once per nonce. */
export type FileShowing = { readonly nonce: number; readonly path: string; readonly line: number | null }

export const FILES_REFRESH_MS = 2_000
const LINE_PX = 20

type Folder = SessionFolderListing | { readonly kind: "loading" } | { readonly kind: "failed"; readonly refusal: string }
type Reading = SessionFileReading | { readonly kind: "loading" } | { readonly kind: "failed"; readonly refusal: string }
type Opened = { readonly path: string; readonly line: number | null; readonly nonce: number; readonly reading: Reading }

const refusalOf = (error: unknown): string =>
  error instanceof Error && error.message !== "" ? error.message : "Tend could not read this."

const sameFolder = (a: Folder | undefined, b: Folder): boolean => {
  if (a === undefined || a.kind !== b.kind) return false
  if (a.kind !== "folder" || b.kind !== "folder") return a.kind !== "failed" || b.kind !== "failed" || a.refusal === b.refusal
  return a.omitted === b.omitted && a.entries.length === b.entries.length
    && a.entries.every((entry, index) => entry.name === b.entries[index]?.name && entry.kind === b.entries[index]?.kind)
}

const stampOf = (reading: Reading): SessionFileStamp | null =>
  reading.kind === "text" || reading.kind === "binary" || reading.kind === "large" ? reading.stamp : null

const joined = (folder: string, name: string): string => (folder === "" ? name : `${folder}/${name}`)

const foldersAbove = (path: string): string[] => {
  const parts = path.split("/").slice(0, -1)
  return parts.map((_, index) => parts.slice(0, index + 1).join("/"))
}

const sizeOf = (bytes: number): string => {
  if (bytes < 1024) return `${bytes} bytes`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

/** The Files region: the session's working folder as a tree, and one file
 *  open at a time, read-only. While `watching`, what is on screen is read
 *  again every couple of seconds, and at once when `revision` moves or the
 *  window comes back. */
export function DeskFiles({ files, watching, revision, showing }: {
  readonly files: DeskFilesPort
  readonly watching: boolean
  readonly revision: number
  readonly showing: FileShowing | null
}) {
  const timers = useTimers()
  const [folders, setFolders] = useState<Readonly<Record<string, Folder>>>({ "": { kind: "loading" } })
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set())
  const [opened, setOpened] = useState<Opened | null>(null)
  const held = useRef({ expanded, opened })
  held.current = { expanded, opened }
  const port = useRef(files)
  port.current = files
  const isMounted = useRef(true)
  useEffect(() => () => { isMounted.current = false }, [])

  const listInto = useCallback(async (path: string) => {
    const next: Folder = await port.current.list(path).catch((error: unknown) => ({ kind: "failed" as const, refusal: refusalOf(error) }))
    if (!isMounted.current) return
    if (next.kind === "missing" && path !== "") {
      setExpanded((current) => {
        if (!current.has(path)) return current
        const kept = new Set(current)
        kept.delete(path)
        return kept
      })
    }
    setFolders((current) => (sameFolder(current[path], next) ? current : { ...current, [path]: next }))
  }, [])

  const readInto = useCallback(async (path: string, known: SessionFileStamp | null) => {
    const next: Reading = await port.current.read(path, known).catch((error: unknown) => ({ kind: "failed" as const, refusal: refusalOf(error) }))
    if (!isMounted.current || next.kind === "unchanged") return
    setOpened((current) => (current === null || current.path !== path ? current : { ...current, reading: next }))
  }, [])

  const refreshing = useRef<Promise<void> | null>(null)
  const isAskedAgain = useRef(false)
  const refresh = useCallback((): Promise<void> => {
    if (refreshing.current !== null) {
      isAskedAgain.current = true
      return refreshing.current
    }
    const run = async () => {
      do {
        isAskedAgain.current = false
        const { expanded: open, opened: file } = held.current
        await Promise.all([
          ...["", ...open].map((path) => listInto(path)),
          ...(file === null ? [] : [readInto(file.path, stampOf(file.reading))]),
        ])
      } while (isAskedAgain.current && isMounted.current)
      refreshing.current = null
    }
    refreshing.current = run()
    return refreshing.current
  }, [listInto, readInto])

  useEffect(() => { void listInto("") }, [listInto])
  const isWatching = useRef(watching)
  isWatching.current = watching
  useEffect(() => { if (isWatching.current) void refresh() }, [revision, refresh])

  useEffect(() => {
    if (!watching) return
    let timer: unknown = null
    let isStopped = false
    const arm = () => {
      if (isStopped) return
      timer = timers.setTimeout(() => {
        if (document.visibilityState === "visible") void refresh().finally(arm)
        else arm()
      }, FILES_REFRESH_MS)
    }
    const back = () => { if (document.visibilityState === "visible") void refresh() }
    void refresh()
    arm()
    document.addEventListener("visibilitychange", back)
    window.addEventListener("focus", back)
    return () => {
      isStopped = true
      timers.clearTimeout(timer)
      document.removeEventListener("visibilitychange", back)
      window.removeEventListener("focus", back)
    }
  }, [watching, refresh, timers])

  const toggle = (path: string) => {
    const opening = !expanded.has(path)
    setExpanded((current) => {
      const next = new Set(current)
      if (opening) next.add(path)
      else next.delete(path)
      return next
    })
    if (opening) {
      if (folders[path] === undefined) setFolders((current) => ({ ...current, [path]: { kind: "loading" } }))
      void listInto(path)
    }
  }

  const opens = useRef(0)
  const open = useCallback((path: string, line: number | null) => {
    opens.current += 1
    setOpened({ path, line, nonce: opens.current, reading: { kind: "loading" } })
    void readInto(path, null)
  }, [readInto])

  const shown = useRef<number | null>(null)
  useEffect(() => {
    if (showing === null || shown.current === showing.nonce) return
    shown.current = showing.nonce
    const above = foldersAbove(showing.path)
    setExpanded((current) => new Set([...current, ...above]))
    for (const folder of above) void listInto(folder)
    open(showing.path, showing.line)
  }, [showing, listInto, open])

  const root = folders[""]
  const rootPath = root !== undefined && (root.kind === "folder" || root.kind === "missing") ? root.root : null
  const openInEditor = files.openInEditor
  return (
    <section aria-label="Files" data-desk-files="" className="flex min-h-0 min-w-0 flex-1 flex-col bg-surface">
      {opened === null ? (
        <header className="flex h-10 shrink-0 items-center gap-2 border-b border-line px-3 text-muted">
          <Icon name="folder" size={14} />
          <span className="min-w-0 truncate text-row-title font-medium text-ink" title={rootPath ?? undefined}>{rootPath === null ? "Files" : baseName(rootPath)}</span>
        </header>
      ) : (
        <header className="flex h-10 shrink-0 items-center gap-1 border-b border-line pl-1 pr-2">
          <IconButton name="back" label="Back to the files" onClick={() => setOpened(null)} />
          <span data-file-path="" className="min-w-0 flex-1 truncate font-mono text-meta text-ink" title={opened.path}>{opened.path}</span>
          {openInEditor === null || rootPath === null ? null : (
            <IconButton name="external" label="Open in editor" onClick={() => openInEditor(`${rootPath}/${opened.path}`, opened.line)} />
          )}
        </header>
      )}
      {opened === null ? (
        <div role="tree" aria-label="Working folder" className="min-h-0 flex-1 overflow-auto py-1">
          <FolderRows folders={folders} expanded={expanded} path="" depth={0} onToggle={toggle} onOpen={(path) => open(path, null)} />
        </div>
      ) : (
        <FileView opened={opened} />
      )}
    </section>
  )
}

const baseName = (path: string): string => {
  const parts = path.split("/").filter((part) => part !== "")
  return parts[parts.length - 1] ?? path
}

function FolderRows({ folders, expanded, path, depth, onToggle, onOpen }: {
  readonly folders: Readonly<Record<string, Folder>>
  readonly expanded: ReadonlySet<string>
  readonly path: string
  readonly depth: number
  readonly onToggle: (path: string) => void
  readonly onOpen: (path: string) => void
}) {
  const folder = folders[path]
  const indent = { paddingLeft: 8 + depth * 14 }
  if (folder === undefined || folder.kind === "loading") {
    return <div style={indent} className="flex h-7 items-center"><Wait busy label="Reading the folder…" /></div>
  }
  if (folder.kind === "failed") return <div role="alert" style={indent} className="py-1 pr-3 text-note text-red">{folder.refusal}</div>
  if (folder.kind === "missing") {
    return path === "" ? <EmptyState icon="folder">The working folder is gone</EmptyState> : null
  }
  if (folder.entries.length === 0) {
    return path === "" ? <EmptyState icon="folder">This folder is empty</EmptyState> : <div style={indent} className="flex h-7 items-center text-meta text-faint">Empty</div>
  }
  return (
    <>
      {folder.entries.map((entry) => {
        const child = joined(path, entry.name)
        const isOpen = entry.kind === "folder" && expanded.has(child)
        return (
          <div key={entry.name} role="none">
            <button
              type="button"
              role="treeitem"
              aria-expanded={entry.kind === "folder" ? isOpen : undefined}
              data-file-row={child}
              style={indent}
              className={cx("flex h-7 w-full cursor-pointer items-center gap-1.5 border-0 bg-transparent pr-3 text-left font-[inherit] text-ui text-ink hover:bg-hover", FOCUS_RING)}
              onClick={() => (entry.kind === "folder" ? onToggle(child) : onOpen(child))}
            >
              <span className="flex w-3.5 shrink-0 justify-center text-faint">
                {entry.kind === "folder" ? <Icon name={isOpen ? "chevron_d" : "chevron_r"} size={12} /> : null}
              </span>
              <Icon name={entry.kind === "folder" ? "folder" : "file"} size={14} className="shrink-0 text-faint" />
              <span className="min-w-0 truncate">{entry.name}</span>
            </button>
            {isOpen ? <FolderRows folders={folders} expanded={expanded} path={child} depth={depth + 1} onToggle={onToggle} onOpen={onOpen} /> : null}
          </div>
        )
      })}
      {folder.omitted === 0 ? null : (
        <div style={indent} className="flex h-7 items-center pl-6 text-meta text-faint">{folder.omitted} more not shown</div>
      )}
    </>
  )
}

function FileView({ opened }: { readonly opened: Opened }) {
  const { reading } = opened
  if (reading.kind === "loading" || reading.kind === "unchanged") {
    return <div className="flex flex-1 items-start justify-center pt-10"><Wait busy label="Reading the file…" /></div>
  }
  if (reading.kind === "failed") return <div role="alert" className="p-3 text-note text-red">{reading.refusal}</div>
  if (reading.kind === "missing") return <EmptyState icon="file">This file was removed</EmptyState>
  if (reading.kind !== "text") {
    return <EmptyState icon="file">{reading.kind === "binary" ? "Not text" : "Too large to show here"} · {sizeOf(reading.stamp.size)}</EmptyState>
  }
  if (isMarkdownPath(opened.path) && opened.line === null) {
    return <div data-file-open={opened.path} className="min-h-0 flex-1 overflow-auto"><MarkdownPreview text={reading.text} /></div>
  }
  return <CodeLines key={opened.nonce} path={opened.path} text={reading.text} line={opened.line} />
}

function CodeLines({ path, text, line }: { readonly path: string; readonly text: string; readonly line: number | null }) {
  const scroller = useRef<HTMLDivElement>(null)
  const count = text === "" ? 1 : text.split("\n").length - (text.endsWith("\n") ? 1 : 0)
  useLayoutEffect(() => {
    const box = scroller.current
    if (box === null || line === null) return
    box.scrollTop = Math.max(0, (line - 1) * LINE_PX - box.clientHeight / 3)
  }, [line])
  return (
    <div ref={scroller} data-file-open={path} className="flex min-h-0 flex-1 overflow-auto font-mono text-meta" style={{ lineHeight: `${LINE_PX}px` }}>
      <pre aria-hidden="true" className="sticky left-0 m-0 shrink-0 select-none bg-surface py-2 pl-3 pr-3 text-right text-faint">
        {Array.from({ length: count }, (_, index) => index + 1).join("\n")}
      </pre>
      <pre className="relative m-0 min-w-0 flex-1 py-2 pr-4 text-ink">
        {line === null || line < 1 || line > count ? null : (
          <span data-file-line={line} aria-hidden="true" className="pointer-events-none absolute inset-x-0 bg-accent-wash" style={{ top: 8 + (line - 1) * LINE_PX, height: LINE_PX }} />
        )}
        <code className="relative">{text}</code>
      </pre>
    </div>
  )
}
