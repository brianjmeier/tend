import { useRef, useState } from "react"

import { FOCUS_RING, Press, cx, useOverlayFocus } from "../../../kit/src/index"

/** Rename is a session verb, even when an authored desk replaces its header. */
export function RenameSessionDialog({
  name,
  onSave,
  onCancel,
}: {
  readonly name: string
  readonly onSave: (name: string) => Promise<void>
  readonly onCancel: () => void
}) {
  const [value, setValue] = useState(name)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const root = useRef<HTMLDivElement | null>(null)
  const trap = useOverlayFocus(root, { into: "input" })
  const save = () => {
    const next = value.trim()
    if (busy || next.length === 0) return
    if (next === name) {
      onCancel()
      return
    }
    setBusy(true)
    setError(null)
    void onSave(next).then(onCancel, (reason: unknown) => {
      setError(reason instanceof Error && reason.message.length > 0 ? reason.message : "Tend refused, and did not say why.")
      setBusy(false)
    })
  }
  return (
    <div
      ref={root}
      className="fixed inset-0 z-[var(--z-dialog)] grid place-items-center bg-scrim"
      onClick={() => { if (!busy) onCancel() }}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault()
          event.stopPropagation()
          if (!busy) onCancel()
          return
        }
        trap(event)
      }}
    >
      <form
        role="dialog"
        aria-modal="true"
        aria-label="Rename session"
        className="w-[min(360px,calc(100vw-32px))] rounded-palette bg-surface p-4 shadow-pop"
        onClick={(event) => event.stopPropagation()}
        onSubmit={(event) => { event.preventDefault(); save() }}
      >
        <div className="text-pane-title font-semibold text-ink">Rename session</div>
        <input
          aria-label="Session name"
          value={value}
          disabled={busy}
          className={cx("mt-3 w-full rounded-press border border-line-strong bg-paper px-3 py-2 text-ui text-ink outline-none", FOCUS_RING)}
          onChange={(event) => setValue(event.target.value)}
          onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); save() } }}
        />
        {error === null ? null : <p role="alert" className="mt-2 text-meta text-red">{error}</p>}
        <div className="mt-4 flex justify-end gap-2">
          <Press kind="quiet" disabled={busy} onClick={onCancel}>Cancel</Press>
          <Press kind="primary" disabled={busy || value.trim().length === 0} onClick={save}>Save</Press>
        </div>
      </form>
    </div>
  )
}
