/**
 * ⌘P: the file door, which browses as well as finds (DK-02).
 */

import { useEffect, useState } from "react"

import { Palette, type FileEditorResource, type PaletteRowProps } from "tend/kit"

import { fold, type useListings } from "../lib/desk-file-tree"
import type { FilesListEntry } from "../lib/desk-types"

/** What the door's peek shows of a file: enough to recognise it, never a
 *  reading surface — the file region is that. */
const PEEK_LINES = 40

/**
 * The desk's way into a file (DK-02). It is a path field over the Worker's
 * own machine, and it does two things at once because a person arriving
 * knows one of two things — the name of a file, or where they want to look:
 *
 * - **Finding.** What is typed filters the folder in view by name.
 * - **Browsing.** A path ending in `/` lists that folder. `→` on a folder
 *   walks into it, `←` walks back up, and the crumb over the list says
 *   where you are. A folder is listed once and kept, so walking back is
 *   instant and asks the daemon nothing.
 *
 * Beside the list, a **peek**: the highlighted file's first lines, read
 * through the same `filesRead` the editor uses, so choosing is a look
 * rather than a guess. The peek is what the highlighted row is; moving the
 * highlight cancels a read that has not landed.
 */
export function FileDoor({
  machine,
  root,
  rootLabel,
  listings,
  peekAt,
  shown,
  phone,
  onOpen,
  onClose,
}: {
  readonly machine: string
  readonly root: string
  readonly rootLabel: string
  /** The desk's one listing of this tree — the same the file region's tree
     reads, so the two never disagree and no folder is asked for twice. */
  readonly listings: ReturnType<typeof useListings>
  /** The editor's own read, for the peek: one loader, one cancellation
     story, and the signal a moved highlight aborts with. */
  readonly peekAt: (resource: FileEditorResource, signal: AbortSignal) => Promise<{ readonly text: string }>
  /** What the editor already shows, if anything: peeking that file would
     read what is already on screen (and would show the saved text under an
     unsaved draft), so the door does not. */
  readonly shown: FileEditorResource | null
  readonly phone: boolean
  readonly onOpen: (path: string) => void
  readonly onClose: () => void
}) {
  /* Where the door is looking, and what was typed into it. The folder is
     the part up to the last `/`; the rest filters what it holds. */
  const [query, setQuery] = useState("")
  const [at, setAt] = useState(0)
  const [peek, setPeek] = useState<{ readonly path: string; readonly text: string } | null>(null)
  const { listings: folders, list, reach } = listings

  const cut = query.lastIndexOf("/")
  const folder = cut === -1 ? "" : query.slice(0, cut)
  const needle = fold(cut === -1 ? query : query.slice(cut + 1))

  /* Each folder is asked for once, the first time anything looks at it —
     the tree's folds and this door's walk share both the asking and the
     answer. */
  useEffect(() => {
    reach(folder)
  }, [folder, reach])

  const listing = folders.get(folder)
  const rows =
    listing?.kind === "loaded"
      ? listing.answer.entries.filter((entry) => needle === "" || fold(entry.name).includes(needle))
      : []
  const here = Math.min(at, Math.max(0, rows.length - 1))
  const highlighted = rows[here]
  const pathOf = (name: string) => (folder === "" ? name : `${folder}/${name}`)

  /* The peek: the highlighted file, read through the editor's own loader
     and cancelled the moment the highlight moves on — a read that lands
     late for a row nobody is on any more says nothing, and a held ↓ does
     not leave a hundred reads running behind it. */
  const name = highlighted?.kind === "file" ? highlighted.name : null
  useEffect(() => {
    if (name === null) {
      setPeek(null)
      return
    }
    const path = folder === "" ? name : `${folder}/${name}`
    const stop = new AbortController()
    void peekAt({ machine, root, path }, stop.signal).then(
      (answer) => setPeek({ path, text: answer.text.split("\n").slice(0, PEEK_LINES).join("\n") }),
      () => {
        /* Cancelled, refused, or gone: the peek says nothing rather than
           guessing, and the row itself already names the file. */
        if (!stop.signal.aborted) setPeek(null)
      },
    )
    return () => stop.abort()
  }, [name, folder, machine, root, peekAt])

  const walkInto = (name: string) => {
    setQuery(`${pathOf(name)}/`)
    setAt(0)
  }
  const walkUp = () => {
    const above = folder.lastIndexOf("/")
    setQuery(above === -1 ? "" : `${folder.slice(0, above)}/`)
    setAt(0)
  }

  /** An entry's row in the door: what it does and how it is drawn, decided
   *  together so a press and a keypress take the one answer (review, #109).
   *  A link is listed and not followed, exactly as the tree lists it: it
   *  carries no action and is drawn refused, so Enter refuses it too rather
   *  than opening what the list says it will not. */
  const doorRowOf = (entry: FilesListEntry): Pick<PaletteRowProps, "kbd" | "sub" | "disabled" | "onSelect"> => {
    if (entry.kind === "directory") return { kbd: "→", onSelect: () => walkInto(entry.name) }
    if (entry.kind === "file") return { onSelect: () => onOpen(pathOf(entry.name)) }
    return { sub: entry.kind, disabled: true }
  }

  /** The highlighted row's action, whatever the palette is showing. A
   *  refused folder draws one enabled row — *↵ to ask again* — which is an
   *  action like any other; Enter used to look for it among the entries,
   *  find none, and do nothing at all. */
  const askAgain = () => list(folder)
  const activate = (): void => {
    if (listing?.kind === "failed") askAgain()
    else if (highlighted !== undefined) doorRowOf(highlighted).onSelect?.()
  }

  /** The palette's rows for the folder in view: its refusal, its listing
   *  under way, its emptiness, or its entries with the cut-short note. */
  const doorRows = (): readonly PaletteRowProps[] => {
    if (listing?.kind === "failed") return [{ icon: "file", label: listing.message, sub: "↵ to ask again", onSelect: askAgain }]
    if (listing === undefined || listing.kind === "loading") return [{ icon: "file", label: "Listing…", disabled: true }]
    if (rows.length === 0) return [{ icon: "file", label: needle === "" ? "Empty folder" : `Nothing here matches “${needle}”`, disabled: true }]
    const cutShort: readonly PaletteRowProps[] = listing.answer.truncated
      ? [{ icon: "file", label: `Showing the first ${listing.answer.limit} entries; the folder holds more.`, disabled: true }]
      : []
    return [
      ...rows.map((entry, index): PaletteRowProps => ({
        id: `door-${entry.name}`,
        icon: entry.kind === "directory" ? "chevron_r" : "file",
        label: entry.name,
        ...doorRowOf(entry),
        selected: index === here,
        onHover: () => setAt(index),
      })),
      ...cutShort,
    ]
  }

  return (
    <div className="absolute inset-0 z-[5] flex items-start justify-center bg-paper-deep/60 pt-[10vh]" data-desk-file-door="" onClick={onClose}>
      <div className="flex gap-3 phone:flex-col" onClick={(event) => event.stopPropagation()}>
        <Palette
          query={query}
          onQuery={(next) => {
            setQuery(next)
            setAt(0)
          }}
          /* `shell` is the ⌘K geometry — and the only size whose field
             takes focus as it opens, which is the whole point of a door
             you reach by pressing a key. */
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
              walkInto(highlighted.name)
            } else if (event.key === "ArrowLeft" && folder !== "") {
              event.preventDefault()
              walkUp()
            } else if (event.key === "Enter") {
              event.preventDefault()
              activate()
            } else if (event.key === "Escape") {
              event.preventDefault()
              onClose()
            }
          }}
          sections={[
            {
              /* Where you are, always: the root's word, then the folder. */
              label: folder === "" ? rootLabel : `${rootLabel} · ${folder}`,
              rows: doorRows(),
            },
          ]}
          foot={
            <span data-desk-door-foot="">
              A path ending in <span className="font-mono">/</span> lists that folder · → walks in · ← walks up · ↵ opens
            </span>
          }
        />
        {/* The peek stands beside the list on the desk; the phone has no
            room beside anything, so it goes under. */}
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

