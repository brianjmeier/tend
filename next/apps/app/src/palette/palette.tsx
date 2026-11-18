import { useEffect, useRef, useState, type KeyboardEvent } from "react"

import type { PaletteRow, PaletteSection, PaletteView } from "../../../../packages/view/src/palette"
import { Palette } from "../kit/palette"
import { Kbd } from "../kit/primitives"

const inHeldOrder = <Item,>(held: readonly string[], items: readonly Item[], key: (item: Item) => string): Item[] => {
  const byKey = new Map(items.map((item) => [key(item), item]))
  const kept = held.flatMap((at) => {
    const item = byKey.get(at)
    return item === undefined ? [] : [item]
  })
  const known = new Set(held)
  return [...kept, ...items.filter((item) => !known.has(key(item)))]
}

type HeldOrder = { readonly query: string; readonly labels: readonly string[]; readonly rows: ReadonlyMap<string, readonly string[]> }

const useOrderWhileOpen = (sections: readonly PaletteSection[], query: string): readonly PaletteSection[] => {
  const held = useRef<HeldOrder | null>(null)
  const last = held.current
  const ordered =
    last === null || last.query !== query
      ? sections
      : inHeldOrder(last.labels, sections, (section) => section.label).map((section) => ({
          label: section.label,
          rows: inHeldOrder(last.rows.get(section.label) ?? [], section.rows, (row) => row.id),
        }))
  held.current = {
    query,
    labels: ordered.map((section) => section.label),
    rows: new Map(ordered.map((section) => [section.label, section.rows.map((row) => row.id)])),
  }
  return ordered
}

const optionId = (row: PaletteRow): string => `palette-${row.id}`

export function JumpPalette({
  view,
  query,
  onQuery,
  onRun,
  onClose,
}: {
  readonly view: PaletteView
  readonly query: string
  readonly onQuery: (query: string) => void
  readonly onRun: (row: PaletteRow) => void
  readonly onClose: () => void
}) {
  const [cursor, setCursor] = useState<string | null>(null)
  const ran = useRef(false)
  const pointerArmed = useRef(false)
  const pointerAt = useRef<{ readonly x: number; readonly y: number } | null>(null)
  const reveal = useRef<string | null>(null)
  const revealedQuery = useRef(query)
  const ordered = useOrderWhileOpen(view.sections, query)
  const flat = ordered.flatMap((section) => section.rows)
  const found = cursor === null ? -1 : flat.findIndex((row) => row.id === cursor)
  const selected = flat.length === 0 ? -1 : Math.max(found, 0)
  const selectedId = flat[selected]?.id
  const run = (row: PaletteRow) => {
    ran.current = true
    onRun(row)
  }
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    pointerArmed.current = false
    if (event.key === "Escape") {
      event.preventDefault()
      event.stopPropagation()
      onClose()
      return
    }
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault()
      if (flat.length === 0) return
      const delta = event.key === "ArrowDown" ? 1 : -1
      const next = flat[(selected + delta + flat.length) % flat.length]?.id ?? null
      reveal.current = next
      setCursor(next)
      return
    }
    if (event.key !== "Enter" || event.nativeEvent.isComposing || event.keyCode === 229) return
    event.preventDefault()
    const row = flat[selected]
    if (row !== undefined) run(row)
  }
  useEffect(() => {
    const queryChanged = revealedQuery.current !== query
    revealedQuery.current = query
    if (selectedId === undefined || (!queryChanged && reveal.current !== selectedId)) return
    reveal.current = null
    document.getElementById(`palette-${selectedId}`)?.scrollIntoView?.({ block: "nearest" })
  }, [selectedId, query])
  const sections = ordered.map((section) => ({
    label: section.label,
    rows: section.rows.map((row) => ({
      id: optionId(row),
      icon: row.icon,
      parts: row.parts,
      sub: row.sub,
      selected: row.id === selectedId,
      onSelect: () => run(row),
      onHover: () => {
        if (pointerArmed.current) setCursor(row.id)
      },
    })),
  }))
  return (
    <div
      className="fixed inset-0 z-[var(--z-dialog)] bg-scrim"
      data-palette=""
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
      onPointerMoveCapture={(event) => {
        const last = pointerAt.current
        pointerAt.current = { x: event.clientX, y: event.clientY }
        pointerArmed.current = last !== null && (last.x !== event.clientX || last.y !== event.clientY)
      }}
    >
      <div className="absolute left-1/2 top-[120px] -translate-x-1/2">
        <Palette
          title={view.title}
          placeholder={view.placeholder}
          query={query}
          onQuery={(next) => {
            setCursor(null)
            onQuery(next)
          }}
          onKeyDown={onKeyDown}
          sections={sections}
          returnsFocus={() => !ran.current}
          foot={
            <>
              <span className="inline-flex items-center gap-1">
                <Kbd>↑↓</Kbd> move
              </span>
              <span className="inline-flex items-center gap-1">
                <Kbd>↵</Kbd> run
              </span>
              <span className="flex-1" />
              <span>{view.title}</span>
            </>
          }
        />
      </div>
    </div>
  )
}
