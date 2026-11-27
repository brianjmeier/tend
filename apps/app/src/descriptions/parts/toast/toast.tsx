import { useTriggerAction } from "@openuidev/react-lang"
import { useEffect, useState } from "react"
import type { z } from "zod/v4"

import { Toast } from "../../../../../../packages/kit/src/parts/toast/toast"
import { cx, Icon } from "../../../kit/icons"
import { drawn } from "../drawing"
import { PRESS_SHAPE } from "../press/press"
import { useInBox } from "../overlay/covering"

const DISMISS = "Dismiss"

const TOAST_FOCUS_RING = "focus-visible:outline-2 focus-visible:outline-toast-focus focus-visible:outline-offset-0"

function Toasted({ said, word, glyph, does, closes }: z.infer<typeof Toast.props>) {
  const trigger = useTriggerAction()
  const inBox = useInBox()
  const [before] = useState(() => document.activeElement)
  useEffect(
    () => () => {
      if (document.activeElement === document.body && before instanceof HTMLElement && before.isConnected) before.focus()
    },
    [],
  )
  return (
    <div
      aria-live="polite"
      data-toast={inBox ? "box" : "window"}
      className={cx(
        "flex min-w-0 max-w-full flex-wrap items-center gap-x-3 gap-y-1.5 rounded-menu bg-toast py-1.5 pl-3.5 pr-1.5 text-toast-ink shadow-pop",
        inBox ? "self-start" : "fixed left-1/2 top-14 z-[var(--z-dialog)] w-max max-w-[calc(100%-24px)] -translate-x-1/2",
      )}
      onKeyDown={(event) => {
        if (event.key !== "Escape") return
        event.stopPropagation()
        void trigger(said, undefined, closes)
      }}
    >
      <span className="min-w-0 text-ui font-medium">{said}</span>
      <span className="flex items-center gap-1">
        <button type="button" className={cx(PRESS_SHAPE, TOAST_FOCUS_RING, "border-transparent bg-toast-raised text-toast-ink hover:bg-toast-high")} onClick={() => void trigger(word, undefined, does)}>
          <Icon name={glyph} size={14} />
          {word}
        </button>
        <button type="button" className={cx(PRESS_SHAPE, TOAST_FOCUS_RING, "border-transparent bg-transparent text-toast-muted hover:bg-toast-raised hover:text-toast-ink")} onClick={() => void trigger(said, undefined, closes)}>
          <Icon name="x" size={14} />
          {DISMISS}
        </button>
      </span>
    </div>
  )
}

export const DrawnToast = drawn(Toast, ({ props }) => <Toasted {...props} />)
