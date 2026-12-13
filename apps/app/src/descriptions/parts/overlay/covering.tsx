import { createContext, useContext, type ReactNode } from "react"

import { cx } from "../../../kit/icons"
import { useCover } from "../../../kit/use-overlay-focus"

export type Hiding = { readonly hidden: boolean; readonly hide: () => void }

export const Hides = createContext<Hiding | null>(null)

const useHiding = (): Hiding => {
  const hiding = useContext(Hides)
  if (hiding === null) throw new Error("Whether a garden's cover is hidden is handed in where the description is drawn.")
  return hiding
}

export type Covering = {
  readonly name: string
  readonly role: "dialog" | "alertdialog"
  readonly into: string
  readonly surface: string
  readonly onClose: () => void
  readonly children: ReactNode
}

export const SURFACE = "covers-in flex min-w-0 flex-col rounded-palette bg-card shadow-pop outline-none ring-1 ring-overlay-edge"

export function WindowCover({ name, role, into, surface, onClose, children }: Covering) {
  const cover = useCover(into, onClose)
  return (
    <div {...cover} data-dimmed="window" className="fixed inset-0 z-[var(--z-dialog)] dims-in flex overflow-y-auto bg-scrim-strong p-4">
      <div role={role} aria-modal="true" aria-label={name} tabIndex={-1} className={cx(SURFACE, surface)}>
        {children}
      </div>
    </div>
  )
}

export function GardenCover({ name, role, into, surface, onClose, children }: Covering) {
  const { hidden, hide } = useHiding()
  const cover = useCover(into, () => {
    hide()
    onClose()
  })
  if (hidden) return null
  return (
    <div {...cover} data-dimmed="garden" className="absolute inset-0 z-[var(--z-dialog)] dims-in flex overflow-y-auto bg-scrim-strong p-4">
      <div role={role} aria-modal="true" aria-label={name} tabIndex={-1} className={cx(SURFACE, surface)}>
        {children}
      </div>
    </div>
  )
}
