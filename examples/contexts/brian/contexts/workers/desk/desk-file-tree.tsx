/**
 * The Worker's folders, listed once each and kept (`useListings`), and the
 * tree in the file region that folds them — the tree and ⌘P's door are two
 * views of one filesystem and read the one listing.
 */

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react"

import { Chip, FOCUS_RING, Icon, IconButton, Press, cx, refusalOf } from "tend/kit"

import { decodeListAnswer } from "./desk-answers"
import { foldersAbove, repoWordOf, type Standing, type TreeStatus, type useFileIndex } from "./desk-tree-status"
import { fuzzyRank } from "../lib/fuzzy"
import type { FileChange, FileChangeKind, FilesIndexRow, FilesListAnswer } from "../lib/desk-types"

type Dispatch = (action: string, input: object) => Promise<object>

/** Length-preserving ASCII fold for the filter. */
export const fold = (text: string): string => text.replace(/[A-Z]/g, (letter) => letter.toLowerCase())

type Listing = Standing<FilesListAnswer>

/**
 * The Worker's folders, listed once each and kept — read by the tree in the
 * file region AND by ⌘P's door, which are two views of one filesystem and
 * must not disagree about what is in it or ask for it twice. A folder is
 * asked for the first time something looks at it; `refresh` starts over.
 */
export function useListings(
  sessionId: string,
  root: string | null,
  dispatchRef: { readonly current: Dispatch },
  /** Whether anything on this desk is looking at the tree. False on a
   *  Worker whose desk is a conversation alone, and then the root itself
   *  is never asked for (DK-08). */
  wanted: boolean,
) {
  const [listings, setListings] = useState<ReadonlyMap<string, Listing>>(() => new Map())
  /* One generation per root: a listing answered for the root before lands
     nowhere. */
  const generation = useRef(0)

  const list = useCallback(
    (path: string) => {
      if (root === null) return
      const mine = generation.current
      const at = root
      setListings((held) => new Map(held).set(path, { kind: "loading" }))
      const land = (listing: Listing) => {
        if (generation.current !== mine) return
        setListings((held) => new Map(held).set(path, listing))
      }
      void dispatchRef.current("filesList", { sessionId, root: at, path }).then(
        (answer) => {
          try {
            land({ kind: "loaded", answer: decodeListAnswer(answer, at, path) })
          } catch (failure) {
            land({ kind: "failed", message: refusalOf(failure) })
          }
        },
        (failure: unknown) => land({ kind: "failed", message: refusalOf(failure) }),
      )
    },
    [sessionId, root, dispatchRef],
  )

  /* A new root is a new tree: what was listed for the one before is not
     this one's, and the root itself is asked for again — the first time
     something on the desk looks at it, and not before. */
  useEffect(() => {
    generation.current += 1
    setListings(new Map())
    if (wanted) list("")
  }, [list, wanted])

  const refresh = useCallback(
    (open: readonly string[]) => {
      generation.current += 1
      setListings(new Map())
      list("")
      for (const path of open) list(path)
    },
    [list],
  )

  /** Ask for a folder nobody has looked at yet. */
  const reach = useCallback(
    (path: string) => {
      setListings((held) => {
        if (!held.has(path)) list(path)
        return held
      })
    },
    [list],
  )

  return { listings, list, reach, refresh }
}


/** A row of the tree: 28px, 44 under a finger — the stylesheet's rule. */
const ROW = "h-7 touch:h-auto touch:min-h-11 touch:py-2"
/** How many files the tree's filter lists. */
const FILTER_ROWS = 50

/** A change's mark on its row: git's own letter, in the tone it means. */
export const CHANGE_MARK: Readonly<Record<FileChangeKind, { readonly letter: string; readonly tone: string; readonly word: string }>> = {
  modified: { letter: "M", tone: "text-amber", word: "modified" },
  renamed: { letter: "R", tone: "text-amber", word: "renamed" },
  added: { letter: "A", tone: "text-green", word: "added" },
  untracked: { letter: "U", tone: "text-green", word: "untracked" },
  deleted: { letter: "D", tone: "text-red", word: "deleted" },
  conflict: { letter: "C", tone: "text-red", word: "in conflict" },
}

/** The short form of a revision, as the eyebrow prints a detached head. */
const shortRevision = (revision: string): string => revision.slice(0, 7)

function ChangeMark({ change }: { readonly change: FileChange | undefined }) {
  if (change === undefined) return null
  const mark = CHANGE_MARK[change.kind]
  return (
    <span aria-hidden="true" data-desk-change={change.kind} className={cx("ml-auto flex-none pr-1 font-mono text-fact", mark.tone)} title={`${mark.word}${change.staged ? " · staged" : ""}${change.from === undefined ? "" : ` · was ${change.from}`}`}>
      {mark.letter}
    </span>
  )
}

export function FileTree({
  root,
  rootLabel,
  current,
  onOpen,
  listings,
  moved,
  status,
  index,
  onAsk,
  touch,
}: {
  /** The Worker's own root name, or null while it has no workspace here. */
  readonly root: string | null
  /** The word for that root, as the draw labels it. */
  readonly rootLabel: string
  /** The open file's path under this root, or null. */
  readonly current: string | null
  readonly onOpen: (path: string) => void
  readonly listings: ReturnType<typeof useListings>
  /** Changes when an agent says it moved the tree (DK-12): the same folders
   *  are listed again, the open ones included. Undefined until one does. */
  readonly moved?: string
  /** What git says about the tree — null until it has answered. */
  readonly status: TreeStatus | null
  /** Every path under the root, for the filter to search the whole tree
   *  rather than the folders that happen to be open. */
  readonly index: ReturnType<typeof useFileIndex>
  /** Ask git again now, with the folders: the refresh press's. */
  readonly onAsk: () => void
  /** A finger presses these rows: a phone's or an iPad's (DK-06). */
  readonly touch: boolean
}) {
  const { listings: folders, list, reach, refresh } = listings
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => new Set())
  const [filter, setFilter] = useState("")
  /* Which folds are open, read by the re-list above without making it run
     again every time one is turned. */
  const expandedRef = useRef(expanded)
  expandedRef.current = expanded

  /* What the fold below has already followed, and what is listed right now:
     both read from a ref, so following a file never depends on — and never
     re-runs with — the listings that answer while it happens. */
  const listingsRef = useRef(folders)
  listingsRef.current = folders
  const followed = useRef<string | null>(null)

  /* A new root is a new tree: the folds it had were the tree before's. */
  useEffect(() => {
    followed.current = null
    setExpanded(new Set())
  }, [root])

  /* An agent moved the tree (DK-12). The folds stand — they are where the
     person was looking, and a checkout does not change that — but what is
     IN them is asked for again, the open ones included. `moved` is
     undefined until an agent first says so, and the effect that runs on
     mount for that undefined does nothing but list what is already listed. */
  const first = useRef(true)
  useEffect(() => {
    if (first.current) {
      first.current = false
      return
    }
    refresh([...expandedRef.current])
  }, [moved, refresh])

  /* The tree follows the open file: whichever way it was opened — a press
     here, the filter, the cue's Reveal — the folders it lives in unfold, so
     the wash on its row is where the eye can find it. Once per newly opened
     file, never again: a fold the human closed afterwards is theirs, and no
     later listing (or any other press) may reopen it. Folders already listed
     (or being listed) are never asked for twice. */
  useEffect(() => {
    if (current === null || followed.current === current) return
    followed.current = current
    const ancestors = foldersAbove(current)
    if (ancestors.length === 0) return
    setExpanded((held) => (ancestors.every((path) => held.has(path)) ? held : new Set([...held, ...ancestors])))
    for (const path of ancestors) if (!listingsRef.current.has(path)) list(path)
  }, [current, list])

  const toggle = (path: string) => {
    const opening = !expanded.has(path)
    setExpanded((held) => {
      const next = new Set(held)
      if (opening) next.add(path)
      else next.delete(path)
      return next
    })
    if (opening && !folders.has(path)) list(path)
  }

  const rowClass = cx("flex w-full cursor-pointer items-center gap-[6px] rounded-press border-0 bg-transparent text-left text-ui text-ink hover:bg-hover touch:text-touch", ROW, FOCUS_RING)
  const noteClass = cx("flex items-center gap-[6px] text-meta", ROW)

  const renderListing = (path: string, depth: number): ReactNode => {
    const listing = folders.get(path)
    const indent = { paddingLeft: 8 + depth * 14 }
    if (listing === undefined || listing.kind === "loading") {
      return (
        <div className={cx(noteClass, "text-muted")} style={indent}>
          Listing…
        </div>
      )
    }
    if (listing.kind === "failed") {
      return (
        <div className="flex flex-wrap items-center gap-2 py-1 text-meta text-red" role="alert" style={indent}>
          <span className="min-w-0 flex-1">{listing.message}</span>
          <Press size={touch ? "touch" : "sm"} kind="ghost" onClick={() => list(path)}>
            Retry
          </Press>
        </div>
      )
    }
    const { entries, truncated, limit } = listing.answer
    return (
      <>
        {entries.length === 0 ? (
          <div className={cx(noteClass, "text-muted")} style={indent}>
            Empty folder
          </div>
        ) : null}
        {entries.map((entry) => {
          const child = path === "" ? entry.name : `${path}/${entry.name}`
          if (entry.kind === "directory") {
            const open = expanded.has(child)
            return (
              <div key={child} data-desk-folder={child}>
                <button type="button" aria-expanded={open} className={rowClass} style={indent} title={child} onClick={() => toggle(child)}>
                  <Icon name={open ? "chevron_d" : "chevron_r"} size={12} className="text-faint" />
                  <span className="truncate">{entry.name}</span>
                  {status?.folders.has(child) === true ? <span aria-hidden="true" data-desk-changed-under="" className="ml-auto mr-2 h-[5px] w-[5px] flex-none rounded-full bg-amber" /> : null}
                </button>
                {open ? renderListing(child, depth + 1) : null}
              </div>
            )
          }
          if (entry.kind === "file") {
            const open = current === child
            return (
              <button
                key={child}
                type="button"
                aria-current={open ? "true" : undefined}
                className={cx(rowClass, open && "bg-selected")}
                style={indent}
                title={child}
                onClick={() => onOpen(child)}
              >
                <Icon name="file" size={12} className="text-faint" />
                <span className="truncate">{entry.name}</span>
                <ChangeMark change={status?.byPath.get(child)} />
              </button>
            )
          }
          return (
            <div key={child} className={cx(noteClass, "text-faint")} style={indent} title={entry.kind === "link" ? "A link — not followed" : "Not a file"}>
              <span className="truncate">{entry.name}</span>
              <Chip>{entry.kind}</Chip>
            </div>
          )
        })}
        {truncated ? (
          <div className={cx(noteClass, "text-amber")} style={indent}>
            Showing the first {limit} entries; the folder holds more.
          </div>
        ) : null}
      </>
    )
  }

  const git = status !== null && status.answer.kind === "git" ? status.answer : null
  const repoWord = repoWordOf(rootLabel)

  const needle = filter.trim()
  /* The whole tree once the index has answered; until then, the folders
     that happen to be listed — and the note says which. */
  const indexed = index.index?.kind === "loaded" ? index.index.answer : null
  const { matches, listed } = useMemo(() => {
    if (needle === "") return { matches: null, listed: 0 }
    if (indexed !== null) return { matches: fuzzyRank(needle, indexed.rows, (row) => row.path, FILTER_ROWS).map((hit) => hit.item), listed: 0 }
    const loaded = [...folders.entries()].filter((entry): entry is [string, Extract<Listing, { kind: "loaded" }>] => entry[1].kind === "loaded")
    const folded = fold(needle)
    const found = loaded
      .flatMap(([path, listing]) => listing.answer.entries.filter((entry) => entry.kind === "file" || entry.kind === "directory").map((entry): FilesIndexRow => ({ path: path === "" ? entry.name : `${path}/${entry.name}`, kind: entry.kind as "file" | "directory" })))
      .filter((row) => fold(row.path).includes(folded))
      .sort((a, b) => a.path.localeCompare(b.path))
    return { matches: found, listed: loaded.length }
  }, [needle, indexed, folders])
  const filterNote = (): string => {
    if (matches === null) return ""
    if (indexed === null) return `${matches.length} of the files and folders in ${listed} listed ${listed === 1 ? "folder" : "folders"} match — indexing the whole tree…`
    const partly = indexed.truncated ? ` · partial: ${indexed.partialReasons.map((reason) => reason.kind).join(", ")}` : ""
    if (matches.length === FILTER_ROWS) return `The ${FILTER_ROWS} best file and folder matches across the tree${partly}`
    return `${matches.length} ${matches.length === 1 ? "file or folder match" : "files and folders match"} across the tree${partly}`
  }
  const treeBody = (): ReactNode => {
    if (root === null) return null
    if (matches === null) return renderListing("", 0)
    return (
      <>
        <div className={cx(noteClass, "px-2 text-muted")} data-desk-filter-note="">
          {filterNote()}
        </div>
        {matches.map((row) => (
          <button key={row.path} type="button" aria-current={current === row.path ? "true" : undefined} className={cx(rowClass, "px-2", current === row.path && "bg-selected")} title={row.path} onClick={() => {
            if (row.kind === "directory") {
              const chain = [...foldersAbove(row.path), row.path]
              for (const path of chain) reach(path)
              setExpanded((held) => new Set([...held, ...chain]))
              setFilter("")
            } else onOpen(row.path)
          }}>
            <Icon name={row.kind === "directory" ? "chevron_r" : "file"} size={12} className="text-faint" />
            <span className="truncate">{row.path}</span>
            {row.kind === "file" ? <ChangeMark change={status?.byPath.get(row.path)} /> : null}
          </button>
        ))}
      </>
    )
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col" data-desk-tree="">
      <div className="flex h-6 flex-none items-center gap-2 px-2 touch:h-11">
        {/* The reference's tree head: the Worker's root as an eyebrow —
            and, once git has answered, the branch it is on NOW rather than
            the one it was cloned on, with how much of it has changed. */}
        {git === null ? (
          <span className="min-w-0 truncate text-eyebrow uppercase text-muted" data-desk-root="">
            {rootLabel}
          </span>
        ) : (
          <>
            <span className="min-w-0 flex-none truncate text-eyebrow uppercase text-muted" data-desk-root="">
              {repoWord}
            </span>
            <span className="min-w-0 truncate font-mono text-fact text-ink" data-desk-branch={git.branch ?? "detached"} title={git.branch === null ? `Detached at ${git.head}` : `On ${git.branch} at ${shortRevision(git.head)}`}>
              {git.branch ?? `detached · ${shortRevision(git.head)}`}
            </span>
            {git.changes.length === 0 ? null : (
              <span className="flex-none text-fact text-amber" data-desk-changed={git.changes.length} title={`${git.changes.length}${git.truncated ? "+" : ""} changed since the last commit`}>
                {git.changes.length}
                {git.truncated ? "+" : ""}
              </span>
            )}
          </>
        )}
        <span className="flex-1" />
        <IconButton
          name="refresh"
          label="List the folders again"
          size={13}
          box={touch ? 44 : 22}
          disabled={root === null}
          onClick={() => {
            refresh([...expanded])
            onAsk()
          }}
        />
      </div>
      {root === null ? null : (
        <div className="flex flex-none items-center gap-[6px] px-2 pb-1">
          <Icon name="search" size={11} className="flex-none text-faint" />
          <input
            type="search"
            aria-label="Filter files"
            placeholder="Filter"
            value={filter}
            className="h-5 min-w-0 flex-1 border-0 bg-transparent text-meta text-ink outline-none placeholder:text-faint touch:h-9 touch:text-touch"
            onInput={(event) => setFilter((event.target as HTMLInputElement).value)}
            onKeyDownCapture={(event) => {
              if (event.key === "Escape" && filter !== "") {
                event.preventDefault()
                event.stopPropagation()
                setFilter("")
              }
            }}
          />
        </div>
      )}
      <div role="group" aria-label={`Files in ${rootLabel}`} className="min-h-0 flex-1 overflow-auto px-1 py-1">
        {treeBody()}
      </div>
    </div>
  )
}
