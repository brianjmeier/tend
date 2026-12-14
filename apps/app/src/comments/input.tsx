import type { ReactNode } from "react"

import { glyphPressClass } from "../kit/glyph-press"
import { Icon, type IconName } from "../kit/icons"
import { Loader } from "../kit/loader"
import { Tip } from "../kit/tip"

type Action = {
  readonly name: string
  readonly glyph: IconName
  readonly busy: boolean
  readonly onPress: () => void
}

export function ThreadAction({ name, glyph, busy, onPress }: Action) {
  return (
    <Tip text={name} keys={null}>
      <button type="button" aria-label={name} disabled={busy} aria-busy={busy || undefined} className={glyphPressClass("action")} onClick={onPress}>
        {busy ? <Loader /> : <Icon name={glyph} size={16} />}
      </button>
    </Tip>
  )
}

export function CommentInput({ name, glyph, busy, onPress, disabled, children }: Action & { readonly disabled: boolean; readonly children: ReactNode }) {
  return (
    <span data-comment-input="" className="relative flex min-w-0 flex-1 items-end">
      {children}
      <span className="absolute right-1 bottom-1 flex">
        <Tip text={name} keys="⌘↵ / Ctrl+Enter">
          <button
            type="button"
            aria-label={name}
            aria-keyshortcuts="Meta+Enter Control+Enter"
            aria-busy={busy || undefined}
            disabled={disabled || busy}
            className={glyphPressClass("filled")}
            onClick={onPress}
          >
            {busy ? <Loader /> : <Icon name={glyph} size={16} />}
          </button>
        </Tip>
      </span>
    </span>
  )
}
