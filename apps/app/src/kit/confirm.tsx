import type { ReactNode } from "react"

import { Icon, type IconName } from "./icons"
import { useCover } from "./use-overlay-focus"
import { pressClass, type PressKind } from "./primitives"

export function Confirm({
  title,
  children,
  verb,
  icon,
  press,
  onConfirm,
  onCancel,
}: {
  readonly title: string
  readonly children: ReactNode
  readonly verb: string
  readonly icon: IconName
  readonly press: Extract<PressKind, "primary" | "danger">
  readonly onConfirm: () => void
  readonly onCancel: () => void
}) {
  const cover = useCover("button", onCancel)
  return (
    <div {...cover} className="fixed inset-0 z-[var(--z-dialog)] dims-in grid place-items-center bg-scrim">
      <div role="alertdialog" aria-modal="true" aria-label={title} className="covers-in w-[360px] max-w-[calc(100vw-32px)] rounded-palette bg-surface p-4 shadow-pop" onClick={(event) => event.stopPropagation()}>
        <div className="text-pane-title font-semibold text-ink">{title}</div>
        <div className="mt-1 text-ui text-muted">{children}</div>
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" className={pressClass("quiet")} onClick={onCancel}>
            <Icon name="x" size={14} />
            Cancel
          </button>
          <button type="button" className={pressClass(press)} onClick={onConfirm}>
            <Icon name={icon} size={14} />
            {verb}
          </button>
        </div>
      </div>
    </div>
  )
}
