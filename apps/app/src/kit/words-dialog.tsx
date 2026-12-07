import { useState } from "react"

import type { IconName } from "./icons"
import { FIELD } from "./field"
import { useCover } from "./use-overlay-focus"
import { pressClass, Press, TYPED, type PressKind } from "./primitives"
import { Icon } from "./icons"

export type WordsAsked = {
  readonly title: string
  readonly label: string
  readonly verb: string
  readonly icon: IconName
  readonly press: Extract<PressKind, "primary" | "danger">
}

export function WordsDialog({ asked, onSend, onCancel }: { readonly asked: WordsAsked; readonly onSend: (words: string) => void; readonly onCancel: () => void }) {
  const cover = useCover("input", onCancel)
  const [words, setWords] = useState("")
  return (
    <div {...cover} className="fixed inset-0 z-[var(--z-dialog)] dims-in grid place-items-center bg-scrim">
      <form
        role="dialog"
        aria-modal="true"
        aria-label={asked.title}
        className="covers-in w-[400px] max-w-[calc(100vw-32px)] rounded-palette bg-surface p-4 shadow-pop"
        onClick={(event) => event.stopPropagation()}
        onSubmit={(event) => {
          event.preventDefault()
          onSend(words)
        }}
      >
        <div className="text-pane-title font-semibold text-ink">{asked.title}</div>
        <label className="mt-3 flex flex-col gap-1 text-meta text-muted">
          {asked.label}
          <input {...TYPED} value={words} className={FIELD} onChange={(event) => setWords(event.target.value)} />
        </label>
        <div className="mt-4 flex justify-end gap-2">
          <Press kind="quiet" icon="x" onClick={onCancel}>
            Cancel
          </Press>
          <button type="submit" className={pressClass(asked.press)}>
            <Icon name={asked.icon} size={14} />
            {asked.verb}
          </button>
        </div>
      </form>
    </div>
  )
}
