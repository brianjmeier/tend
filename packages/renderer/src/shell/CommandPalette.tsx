/**
 * ⌘K (h2; gen_s2.py palette): the input, sections only when they match,
 * ↑↓ move, ↵ runs / opens here, ⌘↵ opens beside, Esc closes. The rows come
 * from its caller; matching and actions stay outside this renderer.
 */

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react"

import { Kbd, Palette, type PaletteRowProps, type StationSearchPreview } from "../../../kit/src/index"
import { useScreen } from "../../../kit/src/screen"

type PaletteItem = Pick<PaletteRowProps, "icon" | "label" | "sub" | "kbd" | "state" | "disabled" | "checked"> & {
  readonly id: string
  readonly preview?: StationSearchPreview
}

type ShortcutEvent = Pick<globalThis.KeyboardEvent, "altKey" | "ctrlKey" | "key" | "metaKey" | "shiftKey">

const shortcutHint = (event: ShortcutEvent): string | null => {
  if ((!event.metaKey && !event.ctrlKey) || event.altKey) return null
  /* Shift+\\ is reported as | on the common layouts, while the printed
     shortcut names the physical key. */
  const key = event.key === "|" ? "\\" : event.key.length === 1 ? event.key.toUpperCase() : event.key
  return `⌘${event.shiftKey ? "⇧" : ""}${key}`
}

export function CommandPalette<Entry extends PaletteItem>({
  title,
  placeholder,
  query,
  sections,
  onQuery,
  onRun,
  onClose,
}: {
  readonly title?: string
  readonly placeholder?: string
  readonly query: string
  readonly sections: readonly { readonly label: string; readonly rows: readonly Entry[] }[]
  readonly onQuery: (query: string) => void
  readonly onRun: (entry: Entry, beside: boolean) => void
  readonly onClose: () => void
}) {
  const [cursor, setCursor] = useState(0)
  const activationFrame = useRef<number | null>(null)
  const phone = useScreen().kind === "phone"
  const flat = useMemo(() => sections.flatMap((section) => section.rows), [sections])
  const flatRef = useRef(flat)
  flatRef.current = flat
  const selected = flat.length === 0 ? -1 : Math.min(cursor, flat.length - 1)
  /* The keyboard owns the selection until the mouse actually moves (CK-06;
     Spotlight, Raycast). Revealing the selected row scrolls the list under
     a resting pointer, and the webview answers with a pointermove on
     whichever row lands there — which pulled ↑ from the first row back to
     the row under the mouse instead of the last. Every key in the field
     disarms hover; the first move over the palette re-arms it, after the
     row under it has already seen that same event and let it pass. */
  const pointerArmed = useRef(false)
  const onKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    pointerArmed.current = false
    if (event.key === "Escape") {
      event.preventDefault()
      event.stopPropagation()
      onClose()
      return
    }
    /* A shortcut gets one selected, scrolled frame before its actual row
       click. While that click is pending, no second key can run it twice. */
    if (activationFrame.current !== null) {
      event.preventDefault()
      event.stopPropagation()
      return
    }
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
      if (entry !== undefined && entry.disabled !== true) onRun(entry, event.metaKey || event.ctrlKey)
      return
    }
  }
  /* The webview can deliver a chord before autoFocus reaches the input. Own
     every printed shortcut while mounted, then take the row's exact path:
     select it, reveal it, and press it after the selected frame is painted. */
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
      /* A chord is a key in the field too: its reveal-scroll must not hand
         the selected frame to the row under the mouse. */
      pointerArmed.current = false
      setCursor(index)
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
        checked: entry.checked,
        selected: index === selected,
        onSelect: () => onRun(entry, false),
        onHover: () => {
          if (pointerArmed.current) setCursor(index)
        },
      }
    }),
  }))
  /* React bubbles a row's onPointerMove before this one, so the move that
     arms the pointer never selects — only the moves after it do. */
  const armPointer = () => {
    pointerArmed.current = true
  }
  const changeQuery = (next: string) => {
    setCursor(0)
    onQuery(next)
  }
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
  /* The phone (page 3 M6): the search fills the screen, Cancel in the bar. */
  if (phone) {
    return (
      <div className="absolute inset-0 z-[var(--z-dialog)]" data-palette="" onPointerMove={armPointer}>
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
      onPointerMove={armPointer}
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
              <span className="flex-1" />
              <span>{title ?? "Search across stations"}</span>
            </>
          }
        />
      </div>
    </div>
  )
}
