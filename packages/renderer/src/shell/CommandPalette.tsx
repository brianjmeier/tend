
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from "react"

import { Kbd, Palette, type PaletteRowProps, type StationSearchPreview } from "../../../kit/src/index"
import { useScreen } from "../../../kit/src/screen"

type PaletteItem = Pick<PaletteRowProps, "icon" | "label" | "labelParts" | "sub" | "kbd" | "state" | "disabled" | "checked"> & {
  readonly id: string
  readonly preview?: StationSearchPreview
}

type ShortcutEvent = Pick<globalThis.KeyboardEvent, "altKey" | "ctrlKey" | "key" | "metaKey" | "shiftKey">

const shortcutHint = (event: ShortcutEvent): string | null => {
  if ((!event.metaKey && !event.ctrlKey) || event.altKey) return null
  const key = event.key === "|" ? "\\" : event.key.length === 1 ? event.key.toUpperCase() : event.key
  return `⌘${event.shiftKey ? "⇧" : ""}${key}`
}

type Section<Entry> = { readonly label: string; readonly rows: readonly Entry[] }

const inHeldOrder = <Item,>(held: readonly string[], items: readonly Item[], key: (item: Item) => string): Item[] => {
  const byKey = new Map(items.map((item) => [key(item), item]))
  const kept = held.flatMap((at) => {
    const item = byKey.get(at)
    return item === undefined ? [] : [item]
  })
  const known = new Set(held)
  return [...kept, ...items.filter((item) => !known.has(key(item)))]
}

const useOrderWhileOpen = <Entry extends { readonly id: string }>(sections: readonly Section<Entry>[], query: string): readonly Section<Entry>[] => {
  const held = useRef<{ readonly query: string; readonly labels: readonly string[]; readonly rows: ReadonlyMap<string, readonly string[]> } | null>(null)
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

export function CommandPalette<Entry extends PaletteItem>({
  title,
  placeholder,
  query,
  sections,
  onQuery,
  onRun,
  onClose,
  onBack,
}: {
  readonly title?: string
  readonly placeholder?: string
  readonly query: string
  readonly sections: readonly Section<Entry>[]
  readonly onQuery: (query: string) => void
  readonly onRun: (entry: Entry, beside: boolean) => void
  readonly onClose: () => void
  readonly onBack: (() => void) | null
}) {
  const [cursor, setCursor] = useState<string | null>(null)
  const activationFrame = useRef<number | null>(null)
  const ran = useRef(false)
  const phone = useScreen().kind === "phone"
  const ordered = useOrderWhileOpen(sections, query)
  const flat = useMemo(() => ordered.flatMap((section) => section.rows), [ordered])
  const flatRef = useRef(flat)
  flatRef.current = flat
  const found = cursor === null ? -1 : flat.findIndex((entry) => entry.id === cursor)
  const selected = flat.length === 0 ? -1 : Math.max(found, 0)
  const run = (entry: Entry, beside: boolean) => {
    ran.current = true
    onRun(entry, beside)
  }
  const pointerArmed = useRef(false)
  const pointerAt = useRef<{ readonly x: number; readonly y: number } | null>(null)
  const reveal = useRef<string | null>(null)
  const revealedQuery = useRef(query)
  const onKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    pointerArmed.current = false
    if (event.key === "Escape") {
      event.preventDefault()
      event.stopPropagation()
      onClose()
      return
    }
    if (activationFrame.current !== null) {
      event.preventDefault()
      event.stopPropagation()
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
    if (event.key === "Enter") {
      if (event.nativeEvent.isComposing || event.keyCode === 229) return
      event.preventDefault()
      const entry = flat[selected]
      if (entry !== undefined && entry.disabled !== true) run(entry, event.metaKey || event.ctrlKey)
      return
    }
    if (event.key === "Backspace" && query === "" && onBack !== null) {
      event.preventDefault()
      onBack()
    }
  }
  useLayoutEffect(() => {
    const onShortcut = (event: globalThis.KeyboardEvent) => {
      const hint = shortcutHint(event)
      const current = flatRef.current
      const index = hint === null ? -1 : current.findIndex((entry) => entry.kbd === hint)
      const entry = current[index]
      if (entry === undefined) return

      event.preventDefault()
      event.stopPropagation()
      if (activationFrame.current !== null) return

      const row = document.getElementById(`palette-${entry.id}`)
      if (row === null) return
      pointerArmed.current = false
      setCursor(entry.id)
      row.scrollIntoView?.({ block: "nearest" })
      activationFrame.current = window.requestAnimationFrame(() => {
        activationFrame.current = window.requestAnimationFrame(() => {
          activationFrame.current = null
          if (row.isConnected) row.click()
        })
      })
    }
    window.addEventListener("keydown", onShortcut, true)
    return () => window.removeEventListener("keydown", onShortcut, true)
  }, [])
  useEffect(
    () => () => {
      if (activationFrame.current !== null) window.cancelAnimationFrame(activationFrame.current)
    },
    [],
  )
  const selectedId = flat[selected]?.id
  useEffect(() => {
    const queryChanged = revealedQuery.current !== query
    revealedQuery.current = query
    if (selectedId === undefined || (!queryChanged && reveal.current !== selectedId)) return
    reveal.current = null
    document.getElementById(`palette-${selectedId}`)?.scrollIntoView?.({ block: "nearest" })
  }, [selectedId, query])
  const rendered = ordered.map((section) => ({
    label: section.label,
    rows: section.rows.map((entry) => ({
      id: `palette-${entry.id}`,
      icon: entry.icon,
      label: entry.label,
      ...(entry.labelParts === undefined ? {} : { labelParts: entry.labelParts }),
      ...(entry.sub === undefined ? {} : { sub: entry.sub }),
      ...(entry.kbd === undefined ? {} : { kbd: entry.kbd }),
      ...(entry.state === undefined ? {} : { state: entry.state }),
      ...(entry.disabled === true ? { disabled: true } : {}),
      checked: entry.checked,
      selected: entry.id === flat[selected]?.id,
      onSelect: () => run(entry, false),
      onHover: () => {
        if (!pointerArmed.current) return
        reveal.current = null
        setCursor(entry.id)
      },
    })),
  }))
  const armPointer = (event: ReactPointerEvent<HTMLElement>) => {
    const last = pointerAt.current
    pointerAt.current = { x: event.clientX, y: event.clientY }
    pointerArmed.current = last !== null && (last.x !== event.clientX || last.y !== event.clientY)
  }
  const changeQuery = (next: string) => {
    setCursor(null)
    onQuery(next)
  }
  const returnsFocus = () => !ran.current
  const active = flat[selected]
  const preview = active?.preview === undefined ? undefined : (
    <section aria-label="Result preview" className="max-h-[25vh] flex-none overflow-y-auto border-t border-line bg-paper px-4 py-3">
      <div className="text-row-title font-semibold text-ink">{active.label}</div>
      {active.sub === undefined ? null : <div className="mt-1 text-note text-muted">{active.sub}</div>}
      {active.preview.summary === undefined ? null : <p className="my-2 text-note text-muted">{active.preview.summary}</p>}
      <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-note">
        {active.preview.fields.map((field, index) => (
          <div key={index} className="contents">
            <dt className="text-faint">{field.label}</dt>
            <dd className="m-0 break-words text-muted">{field.value}</dd>
          </div>
        ))}
      </dl>
    </section>
  )
  if (phone) {
    return (
      <div className="absolute inset-0 z-[var(--z-dialog)]" data-palette="" onPointerMoveCapture={armPointer}>
        <Palette
          size="phone"
          title={title}
          placeholder={placeholder}
          query={query}
          onQuery={changeQuery}
          onKeyDown={onKeyDown}
          sections={rendered}
          preview={preview}
          onCancel={onClose}
          returnsFocus={returnsFocus}
        />
      </div>
    )
  }
  return (
    <div
      className="absolute inset-0 z-[var(--z-dialog)] bg-scrim"
      data-palette=""
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
      onPointerMoveCapture={armPointer}
    >
      <div className="absolute left-1/2 top-[120px] -ml-[310px]">
        <Palette
          size="shell"
          width={620}
          title={title}
          placeholder={placeholder}
          query={query}
          onQuery={changeQuery}
          onKeyDown={onKeyDown}
          sections={rendered}
          preview={preview}
          returnsFocus={returnsFocus}
          foot={
            <>
              <span className="inline-flex items-center gap-1">
                <Kbd>↑↓</Kbd> move
              </span>
              <span className="inline-flex items-center gap-1">
                <Kbd>↵</Kbd> run
              </span>
              {title === undefined ? <span className="inline-flex items-center gap-1">
                <Kbd>⌘↵</Kbd> open beside
              </span> : null}
              {onBack === null ? null : (
                <span className="inline-flex items-center gap-1">
                  <Kbd>⌫</Kbd> back
                </span>
              )}
              <span className="flex-1" />
              <span>{title ?? "Search across stations"}</span>
            </>
          }
        />
      </div>
    </div>
  )
}
