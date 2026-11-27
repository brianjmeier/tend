import { useEffect, useState } from "react"

import { Toast } from "../../../../../../packages/kit/src/parts/toast/toast"
import { cx } from "../../../kit/icons"
import { drawn, type Pressing, type PropsOf } from "../drawing"
import { PressButton } from "../press/press"
import { useInBox } from "../overlay/covering"

const DISMISS = "Dismiss"

function Toasted({ said, word, glyph, does, closes, press }: PropsOf<typeof Toast> & { readonly press: Pressing }) {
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
        press(closes)()
      }}
    >
      <span className="min-w-0 text-ui font-medium">{said}</span>
      <span className="flex items-center gap-1">
        <PressButton look="toast" glyph={glyph} word={word} onPress={press(does)} />
        <PressButton look="toast-quiet" glyph="x" word={DISMISS} onPress={press(closes)} />
      </span>
    </div>
  )
}

export const DrawnToast = drawn(Toast, ({ props, press }) => <Toasted {...props} press={press} />)
