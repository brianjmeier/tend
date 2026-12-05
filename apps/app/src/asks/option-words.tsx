import type { KeyboardEvent } from "react"

import { FIELD } from "../kit/field"
import { cx } from "../kit/icons"

export const WORDS_UNDER = "Your words"

export function OptionWords({ label, words, disabled, onWords, onEnter }: { readonly label: string; readonly words: string; readonly disabled: boolean; readonly onWords: (words: string) => void; readonly onEnter: () => void }) {
  const entered = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== "Enter" || event.metaKey || event.ctrlKey || event.altKey) return
    event.preventDefault()
    event.stopPropagation()
    onEnter()
  }
  return (
    <input
      type="text"
      data-option-words={label}
      aria-label={`${WORDS_UNDER} on ${label}`}
      autoComplete="off"
      placeholder={WORDS_UNDER}
      disabled={disabled}
      className={cx(FIELD, "w-full")}
      value={words}
      onChange={(event) => onWords(event.currentTarget.value)}
      onKeyDown={entered}
    />
  )
}
