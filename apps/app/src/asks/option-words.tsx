import type { KeyboardEvent } from "react"

import { FIELD } from "../kit/field"
import { cx } from "../kit/icons"

export const WORDS_UNDER = "Your words"

export function OptionWords({ label, words, disabled, onWords, onEnter }: { readonly label: string; readonly words: string; readonly disabled: boolean; readonly onWords: (words: string) => void; readonly onEnter: () => void }) {
  const entered = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key !== "Enter" || event.shiftKey || event.metaKey || event.ctrlKey || event.altKey || event.nativeEvent.isComposing) return
    event.preventDefault()
    event.stopPropagation()
    onEnter()
  }
  return (
    <textarea
      rows={1}
      data-option-words={label}
      aria-label={`${WORDS_UNDER} on ${label}`}
      autoComplete="off"
      placeholder={WORDS_UNDER}
      disabled={disabled}
      className={cx(FIELD, "h-auto min-h-7 w-full resize-none py-1 field-sizing-content")}
      value={words}
      onChange={(event) => onWords(event.currentTarget.value)}
      onKeyDown={entered}
    />
  )
}
