import type { KeyboardEvent, MouseEvent, ReactNode } from "react"

import { cx } from "../../../kit/icons"
import { useCover } from "../../../kit/use-overlay-focus"

export type Covering = {
  readonly name: string
  readonly role: "dialog" | "alertdialog"
  readonly into: string
  readonly surface: string
  readonly onClose: () => void
  readonly children: ReactNode
}

export const SURFACE = "flex min-w-0 flex-col rounded-palette bg-card shadow-pop outline-none ring-1 ring-overlay-edge"

export const closesOnEscape = (onClose: () => void, more: (event: KeyboardEvent<HTMLElement>) => void) => (event: KeyboardEvent<HTMLElement>) => {
  if (event.key === "Escape") {
    event.preventDefault()
    event.stopPropagation()
    onClose()
    return
  }
  more(event)
}

export const closesOnDim = (onClose: () => void) => (event: MouseEvent<HTMLElement>) => {
  if (event.target === event.currentTarget) onClose()
}

export function WindowCover({ name, role, into, surface, onClose, children }: Covering) {
  const cover = useCover(into, onClose)
  return (
    <div {...cover} data-dimmed="window" className="fixed inset-0 z-[var(--z-dialog)] flex overflow-y-auto bg-scrim-strong p-4">
      <div role={role} aria-modal="true" aria-label={name} tabIndex={-1} className={cx(SURFACE, surface)}>
        {children}
      </div>
    </div>
  )
}
