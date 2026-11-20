import { useEffect, useRef, useState } from "react"

import { cx, Icon } from "../kit/icons"
import { ALWAYS_RETURNS_FOCUS, useOverlayFocus } from "../kit/use-overlay-focus"
import { FOCUS_RING, pressClass } from "../kit/primitives"

export type Renamed = { readonly kind: "renamed" } | { readonly kind: "refused"; readonly why: string }

export function RenameTendyDialog({
  name,
  onRename,
  onClose,
}: {
  readonly name: string
  readonly onRename: (name: string) => Promise<Renamed>
  readonly onClose: () => void
}) {
  const [value, setValue] = useState(name)
  const [busy, setBusy] = useState(false)
  const [refusal, setRefusal] = useState<string | null>(null)
  const root = useRef<HTMLDivElement | null>(null)
  const box = useRef<HTMLInputElement | null>(null)
  const trap = useOverlayFocus(root, "input", ALWAYS_RETURNS_FOCUS)
  useEffect(() => box.current?.select(), [])
  const save = async () => {
    const next = value.trim()
    if (busy || next.length === 0) return
    if (next === name) return onClose()
    setBusy(true)
    setRefusal(null)
    const renamed = await onRename(next)
    if (renamed.kind === "renamed") return onClose()
    setRefusal(renamed.why)
    setBusy(false)
  }
  const close = () => {
    if (!busy) onClose()
  }
  return (
    <div
      ref={root}
      className="fixed inset-0 z-[var(--z-dialog)] grid place-items-center bg-scrim"
      onClick={close}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault()
          event.stopPropagation()
          close()
          return
        }
        trap(event)
      }}
    >
      <form
        role="dialog"
        aria-modal="true"
        aria-label="Rename Tendy"
        className="w-[min(360px,calc(100vw-32px))] rounded-palette bg-surface p-4 shadow-pop"
        onClick={(event) => event.stopPropagation()}
        onSubmit={(event) => {
          event.preventDefault()
          void save()
        }}
      >
        <div className="text-pane-title font-semibold text-ink">Rename Tendy</div>
        <input
          ref={box}
          aria-label="Tendy name"
          value={value}
          disabled={busy}
          className={cx("mt-3 w-full rounded-press border border-line-strong bg-paper px-3 py-2 text-ui text-ink outline-none", FOCUS_RING)}
          onChange={(event) => setValue(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== "Enter") return
            event.preventDefault()
            void save()
          }}
        />
        {refusal === null ? null : (
          <p role="alert" className="mb-0 mt-2 text-meta text-red">
            {refusal}
          </p>
        )}
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" disabled={busy} className={pressClass("quiet")} onClick={onClose}>
            <Icon name="x" size={14} />
            Cancel
          </button>
          <button type="submit" aria-busy={busy || undefined} disabled={busy || value.trim().length === 0} className={pressClass("primary")}>
            <Icon name="check" size={14} />
            Save
          </button>
        </div>
      </form>
    </div>
  )
}
