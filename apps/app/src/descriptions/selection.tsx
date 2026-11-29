import { createContext, useContext, useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react"

import type { Size } from "../kit/measure"
import { isEditable, ownerOf } from "../shell/keys"

export type Selected = { readonly card: string; readonly inner: string | null }

export type Selection = { readonly selected: Selected | null; readonly select: (next: Selected | null) => void }

const SelectionContext = createContext<Selection | null>(null)

const inCardField = (target: EventTarget | null): boolean => isEditable(target) && target instanceof Element && target.closest("[data-card]") !== null

const outerOf = (selected: Selected): Selected | null => (selected.inner === null ? null : { card: selected.card, inner: null })

export function SelectionIn({ children }: { readonly children: ReactNode }) {
  const [selected, select] = useState<Selected | null>(null)
  const held = useRef(selected)
  held.current = selected
  useEffect(() => {
    const escaped = (event: KeyboardEvent): void => {
      const now = held.current
      if (event.key !== "Escape" || now === null || event.defaultPrevented || inCardField(event.target) || ownerOf(event.target) !== "page") return
      event.preventDefault()
      event.stopPropagation()
      select(outerOf(now))
    }
    window.addEventListener("keydown", escaped, true)
    return () => window.removeEventListener("keydown", escaped, true)
  }, [])
  return <SelectionContext.Provider value={{ selected, select }}>{children}</SelectionContext.Provider>
}

export const useSelection = (): Selection => {
  const selection = useContext(SelectionContext)
  if (selection === null) throw new Error("What is selected is kept where a description is drawn.")
  return selection
}

export type CanvasSeat = {
  readonly layer: HTMLElement | null
  readonly barOf: (card: HTMLElement, bar: Size) => CSSProperties | null
  readonly bring: (card: HTMLElement) => void
}

export const CanvasSeatContext = createContext<CanvasSeat | null>(null)

export const useCanvasSeat = (): CanvasSeat | null => useContext(CanvasSeatContext)
