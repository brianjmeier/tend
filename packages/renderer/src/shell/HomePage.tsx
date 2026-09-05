/**
 * Home (Brian's rulings 4, g-q18 C; page 5 G19-C): the palette LAID OUT as
 * a page — the search at the top, then Actions · Sessions in one column
 * and Pull requests · Plans · Contexts in the other, every row the ⌘K
 * row; reached by the mark's click, ⌘K's overlay is the same index in a
 * dialog. The rows are `palette-index.ts`; what a row does is the shell's.
 * On the phone one column under the bar (the bar's search press opens it).
 */

import { useEffect, useState, type KeyboardEvent } from "react"

import { cx, FOCUS_RING, Icon, PaletteRow, type PaneNav } from "../../../kit/src/index"
import { PageHeader } from "../../../kit/src/index"
import type { PaletteEntry, PaletteSectionModel } from "./palette-index"

const LEFT = new Set(["Actions", "Sessions"])

export function HomePage({
  sectionsOf,
  onRun,
  phone,
  nav,
  inset,
}: {
  /** The index for a query — the palette's own. */
  readonly sectionsOf: (query: string) => readonly PaletteSectionModel[]
  readonly onRun: (entry: PaletteEntry, beside: boolean) => void
  readonly phone?: boolean
  readonly nav?: PaneNav
  readonly inset?: boolean
}) {
  const [query, setQuery] = useState("")
  const [cursor, setCursor] = useState(0)
  const sections = sectionsOf(query)
  const flat = sections.flatMap((section) => section.rows)
  const selected = flat.length === 0 ? -1 : Math.min(cursor, flat.length - 1)
  /* ↑↓ walk the flat list; ↵ runs, ⌘↵ opens beside; Esc clears the query. */
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault()
      if (flat.length === 0) return
      setCursor((selected + (event.key === "ArrowDown" ? 1 : -1) + flat.length) % flat.length)
    } else if (event.key === "Enter") {
      event.preventDefault()
      const entry = flat[selected]
      if (entry !== undefined) onRun(entry, event.metaKey || event.ctrlKey)
    } else if (event.key === "Escape" && query !== "") {
      event.preventDefault()
      event.stopPropagation()
      setQuery("")
    }
  }
  useEffect(() => {
    const entry = flat[selected]
    if (entry !== undefined) document.getElementById(`home-${entry.id}`)?.scrollIntoView?.({ block: "nearest" })
  }, [selected, flat])
  let at = -1
  const column = (kept: readonly PaletteSectionModel[]) =>
    kept.map((section) => (
      <div key={section.label}>
        <div className={cx("px-3 pb-1 text-eyebrow uppercase tracking-[.04em] text-faint", phone ? "px-4 pt-3" : "pt-[6px]")}>{section.label}</div>
        {section.rows.map((entry) => {
          at += 1
          const index = at
          return (
            <PaletteRow
              key={entry.id}
              id={`home-${entry.id}`}
              icon={entry.icon}
              label={entry.label}
              sub={entry.sub}
              kbd={entry.kbd}
              state={entry.state}
              size={phone ? "phone" : "shell"}
              selected={index === selected}
              onSelect={() => onRun(entry, false)}
              onHover={() => setCursor(index)}
            />
          )
        })}
      </div>
    ))
  const left = sections.filter((section) => LEFT.has(section.label))
  const right = sections.filter((section) => !LEFT.has(section.label))
  const field = (
    <label
      className={cx(
        "flex items-center gap-[10px] text-ink",
        phone
          ? "mx-4 mb-1 mt-[10px] h-10 rounded-[10px] border border-line-strong bg-surface px-3 text-[15px]"
          : "h-12 rounded-tab border border-line-strong bg-surface px-4 text-[15px]",
      )}
    >
      <span className="text-muted">
        <Icon name="search" size={16} />
      </span>
      <input
        aria-label="Jump to"
        role="combobox"
        aria-expanded="true"
        aria-autocomplete="list"
        className={cx("min-w-0 flex-1 border-0 bg-transparent p-0 font-sans text-[15px] text-ink outline-none placeholder:text-faint", FOCUS_RING)}
        placeholder="Jump to…"
        value={query}
        onInput={(event) => {
          setCursor(0)
          setQuery((event.target as HTMLInputElement).value)
        }}
        onKeyDownCapture={onKeyDown}
      />
    </label>
  )
  if (phone) {
    return (
      <>
        <PageHeader title="Home" phone nav={nav} />
        <div className="min-h-0 flex-1 overflow-y-auto pb-[env(safe-area-inset-bottom)]" data-home-page="">
          {field}
          {flat.length === 0 ? <div className="px-4 py-3 text-[15px] text-muted">No matches</div> : column(sections)}
        </div>
      </>
    )
  }
  return (
    <div className="min-h-0 flex-1 overflow-y-auto" data-home-page="">
      <div className={cx("mx-auto w-full max-w-[1000px] px-5 pb-6 pt-5", inset && "pl-[52px]")}>
        {field}
        {flat.length === 0 ? (
          <div className="px-3 py-3 text-row-title text-muted">No matches</div>
        ) : (
          <div className="grid grid-cols-2 gap-x-6 pt-3">
            <div>{column(left)}</div>
            <div>{column(right)}</div>
          </div>
        )}
      </div>
    </div>
  )
}
