/**
 * ⌘K (h2; gen_s2.py palette): the input, sections only when they match,
 * ↑↓ move, ↵ runs / opens here, ⌘↵ opens beside, Esc closes. The rows come
 * from `palette-index.ts`; what a row does is the shell's.
 */

import { useEffect, useState, type KeyboardEvent } from "react"

import { Kbd, Palette } from "../kit"
import { useScreen } from "../screen"
import type { PaletteEntry, PaletteSectionModel } from "./palette-index"

export function CommandPalette({
  query,
  sections,
  onQuery,
  onRun,
  onClose,
}: {
  readonly query: string
  readonly sections: readonly PaletteSectionModel[]
  readonly onQuery: (query: string) => void
  readonly onRun: (entry: PaletteEntry, beside: boolean) => void
  readonly onClose: () => void
}) {
  const [cursor, setCursor] = useState(0)
  const phone = useScreen().kind === "phone"
  const flat = sections.flatMap((section) => section.rows)
  const selected = flat.length === 0 ? -1 : Math.min(cursor, flat.length - 1)
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault()
      if (flat.length === 0) return
      const delta = event.key === "ArrowDown" ? 1 : -1
      setCursor((selected + delta + flat.length) % flat.length)
      return
    }
    if (event.key === "Enter") {
      event.preventDefault()
      const entry = flat[selected]
      if (entry !== undefined) onRun(entry, event.metaKey || event.ctrlKey)
      return
    }
    if (event.key === "Escape") {
      event.preventDefault()
      event.stopPropagation()
      onClose()
    }
  }
  /* The selected row stays in view as ↑↓ walk a long list. */
  useEffect(() => {
    const entry = flat[selected]
    if (entry === undefined) return
    document.getElementById(`palette-${entry.id}`)?.scrollIntoView?.({ block: "nearest" })
  }, [selected, flat])
  /* Rows are numbered across sections: ↑↓ walk the flat list. */
  let at = -1
  const rendered = sections.map((section) => ({
    label: section.label,
    rows: section.rows.map((entry) => {
      at += 1
      const index = at
      return {
        id: `palette-${entry.id}`,
        icon: entry.icon,
        label: entry.label,
        ...(entry.sub === undefined ? {} : { sub: entry.sub }),
        ...(entry.kbd === undefined ? {} : { kbd: entry.kbd }),
        ...(entry.state === undefined ? {} : { state: entry.state }),
        ...(entry.disabled === true ? { disabled: true } : {}),
        selected: index === selected,
        onSelect: () => onRun(entry, false),
        onHover: () => setCursor(index),
      }
    }),
  }))
  /* The phone (page 3 M6): the search fills the screen, Cancel in the bar. */
  if (phone) {
    return (
      <div className="absolute inset-0 z-[var(--z-dialog)]" data-palette="">
        <Palette
          size="phone"
          query={query}
          onQuery={(next) => {
            setCursor(0)
            onQuery(next)
          }}
          onKeyDown={onKeyDown}
          sections={rendered}
          onCancel={onClose}
        />
      </div>
    )
  }
  return (
    <div
      className="absolute inset-0 z-[var(--z-dialog)] bg-dialog-overlay"
      data-palette=""
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div className="absolute left-1/2 top-[120px] -ml-[310px]">
        <Palette
          size="shell"
          width={620}
          query={query}
          onQuery={(next) => {
            setCursor(0)
            onQuery(next)
          }}
          onKeyDown={onKeyDown}
          sections={rendered}
          foot={
            <>
              <span className="inline-flex items-center gap-1">
                <Kbd>↑↓</Kbd> move
              </span>
              <span className="inline-flex items-center gap-1">
                <Kbd>↵</Kbd> run
              </span>
              <span className="inline-flex items-center gap-1">
                <Kbd>⌘↵</Kbd> open beside
              </span>
              <span className="flex-1" />
              <span>sessions · PRs · plans · verbs</span>
            </>
          }
        />
      </div>
    </div>
  )
}
