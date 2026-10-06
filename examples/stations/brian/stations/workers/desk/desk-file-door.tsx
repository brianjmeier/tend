
import { useEffect, useMemo, useRef, useState } from "react"

import { Palette, Press, refusalOf, useTimers, type FileEditorResource } from "tend/kit"

import { CHANGE_MARK, type useListings } from "./desk-file-tree"
import { folderOf, labelOnBranch, type Standing, type TreeStatus, type useFileIndex } from "./desk-tree-status"
import { fuzzyRank } from "../lib/fuzzy"
import { baseName, type DeskLsp, type DeskRange, type FileChange, type FileSymbol, type FilesGrepAnswer, type FilesGrepHit, type FilesListEntry, type FilesSymbolsAnswer } from "../lib/desk-types"

const PEEK_LINES = 40


type DoorRow = {
  readonly kind: FilesListEntry["kind"]
  readonly name: string
  readonly path: string
  readonly sub?: string
  readonly change?: FileChange
  readonly icon?: "type" | "search"
  readonly range?: DeskRange
}

type Asked<A> = { readonly query: string } & Standing<A>

type Note = { readonly label: string; readonly sub?: string; readonly onSelect?: () => void }
type DoorSection = { readonly label: string; readonly rows: readonly DoorRow[]; readonly note?: Note }

const sectionOf = <A,>(
  label: string,
  standing: Standing<A> | null,
  read: {
    readonly waiting: string
    readonly rows: (answer: A) => DoorRow[]
    readonly noteOf: (answer: A, rows: readonly DoorRow[]) => Note | undefined
    readonly retry?: () => void
  },
): DoorSection => {
  if (standing === null || standing.kind === "loading") return { label, rows: [], note: { label: read.waiting } }
  if (standing.kind === "failed") return { label, rows: [], note: read.retry === undefined ? { label: standing.message } : { label: standing.message, sub: "↵ to ask again", onSelect: read.retry } }
  const rows = read.rows(standing.answer)
  const note = read.noteOf(standing.answer, rows)
  return note === undefined ? { label, rows } : { label, rows, note }
}

const FOUND_ROWS = 12
const CHANGED_ROWS = 8
const SYMBOL_ROWS = 8
const CONTENT_ROWS = 12
const SEARCH_DEBOUNCE_MS = 150
const SYMBOL_MIN = 2
const CONTENT_MIN = 3

function useSearch<A>(query: string, ask: (query: string) => Promise<A>): Asked<A> | null {
  const [standing, setStanding] = useState<Asked<A> | null>(null)
  const latest = useRef(query)
  latest.current = query
  const timers = useTimers()
  useEffect(() => {
    if (query === "") {
      setStanding(null)
      return
    }
    const timer = timers.setTimeout(() => {
      setStanding({ kind: "loading", query })
      void ask(query).then(
        (answer) => {
          if (latest.current === query) setStanding({ kind: "loaded", query, answer })
        },
        (failure: unknown) => {
          if (latest.current === query) setStanding({ kind: "failed", query, message: refusalOf(failure) })
        },
      )
    }, SEARCH_DEBOUNCE_MS)
    return () => timers.clearTimeout(timer)
  }, [query, ask, timers])
  return standing !== null && standing.query === query ? standing : null
}

type DoorMode = "symbols" | "content" | "browse" | "find"
const modeOf = (query: string): DoorMode => {
  if (query.startsWith("#")) return "symbols"
  if (query.startsWith(">")) return "content"
  if (query === "" || query.endsWith("/")) return "browse"
  return "find"
}

export function FileDoor({
  machine,
  root,
  rootLabel,
  listings,
  index,
  status,
  lsp,
  peekAt,
  grep,
  symbols,
  phone,
  onOpen,
  onClose,
}: {
  readonly machine: string
  readonly root: string
  readonly rootLabel: string
  readonly listings: ReturnType<typeof useListings>
  readonly index: ReturnType<typeof useFileIndex>
  readonly status: TreeStatus | null
  readonly lsp: DeskLsp
  readonly peekAt: (resource: FileEditorResource, signal: AbortSignal) => Promise<{ readonly text: string }>
  readonly grep: (query: string) => Promise<FilesGrepAnswer>
  readonly symbols: (query: string) => Promise<FilesSymbolsAnswer>
  readonly phone: boolean
  readonly onOpen: (path: string, range?: DeskRange) => void
  readonly onClose: () => void
}) {
  const [query, setQuery] = useState("")
  const paletteHost = useRef<HTMLDivElement>(null)
  const [at, setAt] = useState(0)
  const [peek, setPeek] = useState<{ readonly path: string; readonly text: string } | null>(null)
  const { listings: folders, list, reach } = listings

  const mode = modeOf(query)
  const words = mode === "symbols" || mode === "content" ? query.slice(1).trim() : query.trim()
  const browsing = mode === "browse"
  const folder = browsing ? query.slice(0, -1) : ""

  const symbolsOn = lsp.kind === "on"
  const symbolQuery = symbolsOn && (mode === "symbols" || mode === "find") && words.length >= SYMBOL_MIN ? words : ""
  const contentQuery = (mode === "content" && words.length >= SYMBOL_MIN) || (mode === "find" && words.length >= CONTENT_MIN) ? words : ""
  const foundSymbols = useSearch(symbolQuery, symbols)
  const foundContent = useSearch(contentQuery, grep)

  useEffect(() => {
    if (browsing) reach(folder)
  }, [browsing, folder, reach])

  const listing = browsing ? folders.get(folder) : undefined
  const pathOf = (name: string) => (folder === "" ? name : `${folder}/${name}`)
  const changeOf = (path: string) => status?.byPath.get(path)
  const fileRow = (path: string): DoorRow => ({ kind: "file", name: baseName(path), path, sub: folderOf(path), change: changeOf(path) })
  const symbolRow = (symbol: FileSymbol): DoorRow => ({
    kind: "file",
    name: symbol.name,
    path: symbol.path,
    icon: "type",
    sub: `${symbol.kind === "other" ? "symbol" : symbol.kind}${symbol.container === undefined ? "" : ` in ${symbol.container}`} · ${symbol.path}:${symbol.line}`,
    range: { start: { line: symbol.line, column: symbol.column }, end: { line: symbol.line, column: symbol.column + symbol.name.length } },
  })
  const hitRow = (hit: FilesGrepHit): DoorRow => ({
    kind: "file",
    name: `${baseName(hit.path)}:${hit.line}`,
    path: hit.path,
    icon: "search",
    sub: hit.text.trim(),
    range: { start: { line: hit.line, column: hit.column }, end: { line: hit.line, column: hit.column + words.length } },
  })

  const found = useMemo(() => (mode === "find" && index.index?.kind === "loaded" ? fuzzyRank(words, index.index.answer.rows, (row) => row.path, FOUND_ROWS).map((hit) => hit.item) : []), [mode, words, index.index])

  const sections: DoorSection[] = []
  if (browsing) {
    if (folder === "" && status !== null && status.answer.kind === "git") {
      const changed = status.answer.changes.filter((change) => change.kind !== "deleted").slice(0, CHANGED_ROWS)
      if (changed.length > 0) sections.push({ label: "Changed", rows: changed.map((change) => fileRow(change.path)) })
    }
    const here = labelOnBranch(rootLabel, status)
    sections.push(
      sectionOf(folder === "" ? here : `${here} · ${folder}`, listing ?? null, {
        waiting: "Listing…",
        retry: () => list(folder),
        rows: (answer) => answer.entries.map((entry): DoorRow => ({ kind: entry.kind, name: entry.name, path: pathOf(entry.name), change: changeOf(pathOf(entry.name)) })),
        noteOf: (answer, rows) => {
          if (rows.length === 0) return { label: "Empty folder" }
          if (answer.truncated) return { label: `Showing the first ${answer.limit} entries; the folder holds more.` }
          return undefined
        },
      }),
    )
  }
  if (mode === "find") {
    sections.push(
      sectionOf("Files", index.index, {
        waiting: "Indexing…",
        retry: index.ask,
        rows: () => found.map((row): DoorRow => ({ kind: row.kind, name: baseName(row.path), path: row.path, sub: row.kind === "file" ? folderOf(row.path) : "folder", change: row.kind === "file" ? changeOf(row.path) : undefined })),
        noteOf: (answer, rows) => {
          if (rows.length === 0) {
            if (answer.truncated) return { label: `No match for “${words}” in the indexed results; partial: ${answer.partialReasons.map((reason) => reason.kind).join(", ")}.` }
            return { label: `No file or folder is named like “${words}”` }
          }
          if (answer.truncated) return { label: `The index is partial: ${answer.partialReasons.map((reason) => reason.kind).join(", ")}.` }
          return undefined
        },
      }),
    )
  }
  if (mode === "symbols" || (mode === "find" && words.length >= SYMBOL_MIN)) {
    if (!symbolsOn) sections.push({ label: "Symbols", rows: [], note: { label: `Symbols are off: ${lsp.reason}` } })
    else
      sections.push(
        sectionOf("Symbols", foundSymbols, {
          waiting: "Asking the language server…",
          rows: (answer) => answer.symbols.slice(0, SYMBOL_ROWS).map(symbolRow),
          noteOf: (_answer, rows) => (rows.length === 0 ? { label: `The language server knows nothing named like “${words}”` } : undefined),
        }),
      )
  }
  if (mode === "content" || (mode === "find" && words.length >= CONTENT_MIN)) {
    if (mode === "content" && words.length < SYMBOL_MIN) sections.push({ label: "Content", rows: [], note: { label: "Type the words to look for" } })
    else
      sections.push(
        sectionOf("Content", foundContent, {
          waiting: "Searching…",
          rows: (answer) => answer.hits.slice(0, CONTENT_ROWS).map(hitRow),
          noteOf: (answer, rows) => {
            if (rows.length === 0) return { label: `No line holds “${words}”` }
            if (answer.truncated || answer.hits.length > CONTENT_ROWS) return { label: `The first ${rows.length} of ${answer.truncated ? "more than " : ""}${answer.hits.length} lines` }
            return undefined
          },
        }),
      )
  }
  const rows = sections.flatMap((section) => section.rows)
  const here = Math.min(at, Math.max(0, rows.length - 1))
  const highlighted = rows[here]

  const peekPath = highlighted?.kind === "file" ? highlighted.path : null
  useEffect(() => {
    if (peekPath === null) {
      setPeek(null)
      return
    }
    const stop = new AbortController()
    void peekAt({ machine, root, path: peekPath }, stop.signal).then(
      (answer) => setPeek({ path: peekPath, text: answer.text.split("\n").slice(0, PEEK_LINES).join("\n") }),
      () => {
        if (!stop.signal.aborted) setPeek(null)
      },
    )
    return () => stop.abort()
  }, [peekPath, machine, root, peekAt])

  const walkInto = (path: string) => {
    setQuery(`${path}/`)
    setAt(0)
  }
  const walkUp = () => {
    const above = folderOf(folder)
    setQuery(above === undefined ? "" : `${above}/`)
    setAt(0)
  }

  const runFor = (row: DoorRow): (() => void) | undefined => {
    if (row.kind === "directory") return () => walkInto(row.path)
    if (row.kind === "file") return () => onOpen(row.path, row.range)
    return undefined
  }

  const activate: (() => void) | undefined = highlighted !== undefined ? runFor(highlighted) : sections.find((section) => section.note?.onSelect !== undefined)?.note?.onSelect

  let offset = 0
  const palette = sections.map((section) => {
    const start = offset
    offset += section.rows.length
    const note = section.note
    return {
      label: section.label,
      rows: [
        ...section.rows.map((row, step) => {
          const position = start + step
          const refused = row.kind !== "file" && row.kind !== "directory"
          const sub = refused ? row.kind : [row.change === undefined ? undefined : CHANGE_MARK[row.change.kind].word, row.sub].filter((word) => word !== undefined).join(" · ")
          return {
            id: `door-${section.label}-${row.path}-${row.range?.start.line ?? ""}`,
            icon: row.icon ?? (row.kind === "directory" ? ("chevron_r" as const) : ("file" as const)),
            label: row.name,
            ...(row.kind === "directory" ? { kbd: "→" } : {}),
            ...(refused ? { disabled: true } : {}),
            ...(sub === "" ? {} : { sub }),
            selected: position === here,
            onHover: () => setAt(position),
            onSelect: runFor(row),
          }
        }),
        ...(note === undefined ? [] : [{ icon: "file" as const, label: note.label, ...(note.sub === undefined ? {} : { sub: note.sub }), ...(note.onSelect === undefined ? { disabled: true } : { onSelect: note.onSelect }) }]),
      ],
    }
  })

  return (
    <div ref={paletteHost} className="absolute inset-0 z-[5] flex items-start justify-center bg-paper-deep/60 pt-[10vh]" data-desk-file-door="" onClick={onClose}>
      <div className="flex gap-3 phone:flex-col" onClick={(event) => event.stopPropagation()}>
        <Palette
          query={query}
          placeholder="Find a file or folder, # a symbol, > words…"
          onQuery={(next) => {
            setQuery(next)
            setAt(0)
          }}
          size={phone ? "phone" : "shell"}
          onCancel={onClose}
          onKeyDown={(event) => {
            if (event.key === "ArrowDown") {
              event.preventDefault()
              setAt((held) => Math.min(held + 1, Math.max(0, rows.length - 1)))
            } else if (event.key === "ArrowUp") {
              event.preventDefault()
              setAt((held) => Math.max(held - 1, 0))
            } else if (event.key === "ArrowRight" && highlighted?.kind === "directory") {
              event.preventDefault()
              walkInto(highlighted.path)
            } else if (event.key === "ArrowLeft" && browsing && folder !== "") {
              event.preventDefault()
              walkUp()
            } else if (event.key === "Enter") {
              event.preventDefault()
              activate?.()
            } else if (event.key === "Escape") {
              event.preventDefault()
              onClose()
            }
          }}
          sections={palette}
          preview={mode === "find" && index.index?.kind === "loaded" && index.index.answer.truncated ? (
            <div className="flex flex-wrap items-center gap-2 border-t border-line px-3 py-2 text-meta text-muted" data-desk-door-recovery="">
              <span>Other files may be missing.</span>
              <Press kind="ghost" size={phone ? "touch" : "sm"} onClick={() => {
                setQuery("")
                setAt(0)
                paletteHost.current?.querySelector<HTMLInputElement>('input[role="combobox"]')?.focus()
              }}>Browse folders</Press>
            </div>
          ) : undefined}
          foot={
            <span data-desk-door-foot="">
              letters find files or folders · <span className="font-mono">#</span> symbols · <span className="font-mono">&gt;</span> words · <span className="font-mono">path/</span> lists · → in · ← up · ↵ opens
            </span>
          }
        />
        {
}
        {peek === null ? null : (
          <div className="max-h-[46vh] w-[420px] overflow-hidden rounded-card border border-line bg-surface phone:w-full" data-desk-door-peek={peek.path}>
            <div className="truncate border-b border-line bg-paper px-3 py-[6px] font-mono text-fact text-muted">{peek.path}</div>
            <pre className="m-0 overflow-hidden px-3 py-2 font-mono text-fact leading-[1.5] text-ink">{peek.text}</pre>
          </div>
        )}
      </div>
    </div>
  )
}
