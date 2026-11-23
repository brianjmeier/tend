import { useRef, type ReactNode } from "react"

import { Icon, type IconName } from "./icons"
import { ALWAYS_RETURNS_FOCUS, useOverlayFocus } from "./use-overlay-focus"
import { pressClass } from "./primitives"

export function Confirm({
  title,
  children,
  verb,
  icon,
  onConfirm,
  onCancel,
}: {
  readonly title: string
  readonly children: ReactNode
  readonly verb: string
  readonly icon: IconName
  readonly onConfirm: () => void
  readonly onCancel: () => void
}) {
  const root = useRef<HTMLDivElement | null>(null)
  const trap = useOverlayFocus(root, "button", ALWAYS_RETURNS_FOCUS)
  return (
    <div
      ref={root}
      className="fixed inset-0 z-[var(--z-dialog)] grid place-items-center bg-scrim"
      onClick={onCancel}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault()
          event.stopPropagation()
          onCancel()
          return
        }
        trap(event)
      }}
    >
      <div role="alertdialog" aria-modal="true" aria-label={title} className="w-[360px] max-w-[calc(100vw-32px)] rounded-palette bg-surface p-4 shadow-pop" onClick={(event) => event.stopPropagation()}>
        <div className="text-pane-title font-semibold text-ink">{title}</div>
        <div className="mt-1 text-ui text-muted">{children}</div>
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" className={pressClass("quiet")} onClick={onCancel}>
            <Icon name="x" size={14} />
            Cancel
          </button>
          <button type="button" className={pressClass("danger")} onClick={onConfirm}>
            <Icon name={icon} size={14} />
            {verb}
          </button>
        </div>
      </div>
    </div>
  )
}
