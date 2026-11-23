import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react"

import type { Client, Refused, Waits } from "../../../../packages/client/src/index"
import { folderPathOf, type FolderListing, type Json, type TendyId } from "../../../../packages/protocol/src/index"
import { folderAimOf, folderPickerView, type FolderRead, type FolderRow } from "../../../../packages/view/src/folder-picker"
import { cx, Icon } from "../kit/icons"
import { Kbd, Press } from "../kit/primitives"
import { ALWAYS_RETURNS_FOCUS, useOverlayFocus } from "../kit/use-overlay-focus"
import { outcomeOf } from "../outcome"

export type Browse = (at: string | null) => Promise<FolderListing | Refused | Waits>

export type FolderPlace = { readonly kind: "none" } | { readonly kind: "on"; readonly where: string; readonly browse: Browse }

export const FOLDERS_NOWHERE: FolderPlace = { kind: "none" }

export const foldersOnMachine = (client: Client, machine: string, where: string): FolderPlace => ({ kind: "on", where, browse: (at) => client.call("folders.list", { on: { kind: "machine", machine }, at }) })

export const foldersOfGarden = (client: Client, garden: TendyId, where: string): FolderPlace => ({ kind: "on", where, browse: (at) => client.call("folders.list", { on: { kind: "garden", garden }, at }) })

const useFolderRead = (browse: Browse, at: string | null): FolderRead => {
  const [read, setRead] = useState<FolderRead>({ kind: "reading", at })
  const browsing = useRef(browse)
  browsing.current = browse
  useEffect(() => {
    let live = true
    setRead({ kind: "reading", at })
    void browsing.current(at).then((answer) => {
      if (!live) return
      const outcome = outcomeOf(answer)
      setRead(outcome.kind === "answer" ? { kind: "read", listing: outcome.answer } : { kind: "refused", at, why: outcome.why })
    })
    return () => {
      live = false
    }
  }, [at])
  return read
}

const ROW_ICON: Readonly<Record<FolderRow["kind"], "up" | "folder">> = { up: "up", known: "folder", folder: "folder" }

const startOf = (value: Json): string | null => (typeof value === "string" ? folderPathOf(value) : null)

type PickerProps = { readonly title: string; readonly value: Json; readonly remote: boolean; readonly place: Extract<FolderPlace, { kind: "on" }>; readonly onTake: (path: string) => void; readonly onClose: () => void }

function FolderPicker({ title, value, remote, place, onTake, onClose }: PickerProps) {
  const [shownAt, setShownAt] = useState<string | null>(() => startOf(value))
  const [typed, setTyped] = useState("")
  const [cursor, setCursor] = useState<string | null>(null)
  const root = useRef<HTMLDivElement | null>(null)
  const trap = useOverlayFocus(root, 'input[type="search"]', ALWAYS_RETURNS_FOCUS)
  const ids = useId()
  const read = useFolderRead(place.browse, folderAimOf(shownAt, typed).at)
  const view = folderPickerView({ read, typed, where: place.where, remote })
  const rows = view.groups.flatMap((group) => group.rows)
  const found = rows.findIndex((row) => row.key === cursor)
  const at = found >= 0 ? found : typed !== "" && !typed.startsWith("/") ? 0 : -1
  const under = rows[at] ?? null
  const go = (path: string | null): void => {
    setShownAt(path)
    setTyped("")
    setCursor(null)
  }
  const take = (): void => {
    if (view.take !== null) onTake(view.take)
  }
  const entered = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (event.metaKey || event.ctrlKey) return take()
    if (under !== null) return go(under.path)
    if (typed.startsWith("/")) go(folderPathOf(typed))
  }
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (event.key === "Tab") {
      event.stopPropagation()
      return trap(event)
    }
    const moves: Readonly<Record<string, number>> = { ArrowDown: at + 1, ArrowUp: Math.max(at, 0) - 1 }
    const to = moves[event.key]
    const moving = to !== undefined && rows.length > 0
    const entering = event.key === "Enter" && !event.nativeEvent.isComposing
    if (event.key !== "Escape" && !moving && !entering) return
    event.preventDefault()
    event.stopPropagation()
    if (event.key === "Escape") return onClose()
    if (moving) return setCursor(rows[(to + rows.length) % rows.length]!.key)
    entered(event)
  }
  const optionId = (row: FolderRow): string => `${ids}-${row.key}`
  return (
    <div
      className="fixed inset-0 z-[var(--z-dialog)] grid place-items-center bg-scrim"
      onClick={(event) => {
        event.stopPropagation()
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div ref={root} role="dialog" aria-modal="true" aria-label={title} className="flex max-h-[min(520px,calc(100dvh-140px))] w-[440px] max-w-[calc(100vw-32px)] flex-col overflow-hidden rounded-palette bg-surface shadow-pop" onKeyDown={onKeyDown} data-folder-picker="">
        <div className="flex h-9 flex-none items-center gap-2 border-b border-line pl-3 pr-1 text-meta font-semibold text-muted">
          <span className="min-w-0 flex-1 truncate">{title}</span>
          <button type="button" aria-label="Close" title="Close" className="inline-flex size-7 cursor-pointer items-center justify-center rounded-press border-0 bg-transparent text-muted hover:bg-hover" onClick={onClose}>
            <Icon name="x" size={14} />
          </button>
        </div>
        <div className="flex h-10 flex-none items-center gap-2 border-b border-line px-3 text-muted">
          <Icon name="search" size={14} />
          <input
            type="search"
            aria-label="Filter, or type a path from /"
            placeholder="Filter, or type a path from /"
            autoCorrect="off"
            autoCapitalize="off"
            autoComplete="off"
            spellCheck={false}
            aria-activedescendant={under === null ? undefined : optionId(under)}
            className="min-w-0 flex-1 appearance-none border-0 bg-transparent p-0 font-mono text-ui text-ink outline-none placeholder:font-sans placeholder:text-faint [&::-webkit-search-cancel-button]:appearance-none"
            value={typed}
            onChange={(event) => {
              setTyped(event.target.value)
              setCursor(null)
            }}
          />
        </div>
        <div role="listbox" aria-label={title} className="min-h-0 flex-1 overflow-y-auto p-[6px] outline-none">
          {view.groups.map((group) => (
            <div key={group.label} role="group" aria-label={group.label}>
              <div aria-hidden="true" className="truncate px-3 pb-1 pt-[6px] text-eyebrow uppercase text-faint">
                {group.label}
              </div>
              {group.rows.map((row) => (
                <div
                  key={row.key}
                  role="option"
                  id={optionId(row)}
                  aria-selected={row === under}
                  title={row.path}
                  className={cx("flex h-8 cursor-pointer items-center gap-2 rounded-tab px-3 text-muted", row === under ? "bg-selected" : "bg-transparent hover:bg-hover")}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => go(row.path)}
                >
                  <Icon name={ROW_ICON[row.kind]} size={13} />
                  <span className={cx("min-w-0 flex-1 truncate text-ui text-ink", row.kind === "known" && "font-mono")}>{row.label}</span>
                </div>
              ))}
            </div>
          ))}
          {view.words === null ? null : (
            <p role={view.tone === "refused" ? "alert" : "status"} className={cx("m-0 break-words px-3 py-2 text-meta", view.tone === "refused" ? "text-red" : "text-muted")}>
              {view.words}
            </p>
          )}
        </div>
        {view.take === null ? null : (
          <div className="flex flex-none items-center gap-2 border-t border-line px-3 py-2">
            <span className="min-w-0 flex-1" />
            <Kbd>⌘↵</Kbd>
            <Press kind="primary" icon="check" onClick={take}>
              <span className="max-w-[300px] truncate">{`Choose ${view.take}`}</span>
            </Press>
          </div>
        )}
      </div>
    </div>
  )
}

export function FolderField({ label, value, remote, place, onChoose }: { readonly label: string; readonly value: Json; readonly remote: boolean; readonly place: Extract<FolderPlace, { kind: "on" }>; readonly onChoose: (path: string) => void }) {
  const [open, setOpen] = useState(false)
  const path = typeof value === "string" ? value : ""
  return (
    <span className="inline-flex min-w-0 max-w-full items-center gap-2">
      <span data-folder-shown="" className={cx("min-w-0 break-all font-mono text-meta", path === "" ? "text-faint" : "text-ink")}>
        {path === "" ? "No folder" : path}
      </span>
      <Press kind="quiet" icon="folder" onClick={() => setOpen(true)}>
        Browse
      </Press>
      {open ? (
        <FolderPicker
          title={label}
          value={value}
          remote={remote}
          place={place}
          onTake={(taken) => {
            setOpen(false)
            if (taken !== path) onChoose(taken)
          }}
          onClose={() => setOpen(false)}
        />
      ) : null}
    </span>
  )
}
