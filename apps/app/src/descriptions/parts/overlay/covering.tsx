import { createContext, useContext, useRef, type KeyboardEvent, type MouseEvent, type ReactNode } from "react"

import { cx } from "../../../kit/icons"
import { ALWAYS_RETURNS_FOCUS, useOverlayFocus } from "../../../kit/use-overlay-focus"

export const InBox = createContext(false)

export const useInBox = (): boolean => useContext(InBox)

export type Covering = {
  readonly name: string
  readonly role: "dialog" | "alertdialog"
  readonly into: string
  readonly surface: string
  readonly onClose: () => void
  readonly children: ReactNode
}

export const SURFACE = "flex min-w-0 flex-col rounded-palette bg-card shadow-pop outline-none ring-1 ring-overlay-edge"

const closesOnEscape = (onClose: () => void, more: (event: KeyboardEvent<HTMLElement>) => void) => (event: KeyboardEvent<HTMLElement>) => {
  if (event.key === "Escape") {
    event.preventDefault()
    event.stopPropagation()
    onClose()
    return
  }
  more(event)
}

const closesOnDim = (onClose: () => void) => (event: MouseEvent<HTMLElement>) => {
  if (event.target === event.currentTarget) onClose()
}

function WindowCover({ name, role, into, surface, onClose, children }: Covering) {
  const root = useRef<HTMLDivElement | null>(null)
  const trap = useOverlayFocus(root, into, ALWAYS_RETURNS_FOCUS)
  return (
    <div ref={root} data-dimmed="window" className="fixed inset-0 z-[var(--z-dialog)] flex overflow-y-auto bg-scrim-strong p-4" onClick={closesOnDim(onClose)} onKeyDown={closesOnEscape(onClose, trap)}>
      <div role={role} aria-modal="true" aria-label={name} tabIndex={-1} className={cx(SURFACE, surface)}>
        {children}
      </div>
    </div>
  )
}

function BoxCover({ name, role, surface, onClose, children }: Covering) {
  return (
    <div data-dimmed="box" className="relative flex min-h-[220px] min-w-0 overflow-hidden rounded-card bg-scrim-strong p-4" onClick={closesOnDim(onClose)} onKeyDown={closesOnEscape(onClose, () => {})}>
      <div role={role} aria-modal="false" aria-label={name} tabIndex={-1} className={cx(SURFACE, surface)}>
        {children}
      </div>
    </div>
  )
}

export function Cover(covering: Covering) {
  return useInBox() ? <BoxCover {...covering} /> : <WindowCover {...covering} />
}
