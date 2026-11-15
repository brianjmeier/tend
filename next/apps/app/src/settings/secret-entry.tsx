import { useState, type KeyboardEvent } from "react"

import { cx } from "../kit/icons"
import { FOCUS_RING, Press } from "../kit/primitives"

export function SecretEntry({ label, onSave, onCancel }: { readonly label: string; readonly onSave: (words: string) => Promise<void>; readonly onCancel: () => void }) {
  const [draft, setDraft] = useState("")
  const save = (): void => {
    const words = draft.trim()
    if (words === "") return
    setDraft("")
    void onSave(words)
  }
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>): void => {
    event.stopPropagation()
    if (event.key === "Escape") {
      event.preventDefault()
      onCancel()
    }
    if (event.key === "Enter" && !event.nativeEvent.isComposing) {
      event.preventDefault()
      save()
    }
  }
  return (
    <div className="flex items-center gap-2 py-2" data-secret-entry="">
      <input
        type="password"
        aria-label={`${label} value`}
        autoComplete="off"
        autoFocus
        placeholder="Paste…"
        value={draft}
        className={cx(
          "h-6 w-[260px] min-w-0 max-w-full rounded-press border border-line-strong bg-card px-2 font-mono text-fact text-ink outline-none placeholder:font-sans placeholder:text-ui placeholder:text-faint",
          FOCUS_RING,
        )}
        onChange={(event) => setDraft(event.currentTarget.value)}
        onKeyDown={onKeyDown}
      />
      <Press kind="primary" icon="check" onClick={save}>
        Save
      </Press>
      <Press kind="ghost" icon="x" onClick={onCancel}>
        Cancel
      </Press>
    </div>
  )
}
