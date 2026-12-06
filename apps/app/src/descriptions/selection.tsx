import { createContext, useContext, useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react"

import type { On, PlacedCard, TendyId } from "../../../../packages/protocol/src/index"
import type { Size } from "../kit/measure"
import type { Box } from "../transcript/scroll"
import { isEditable, ownerOf } from "../shell/keys"

export const SELECTED_RING = "rounded-card outline-[3px] outline-offset-4 data-selected:outline-ink"

export const RING_OUT_PX = 7

export const DRAGGED_PAST_PX = 4

const CARD_WORDS = "p, li, h1, h2, h3, h4, h5, h6, td, th, pre, blockquote, dt, dd, figcaption, span, strong, em, code, small, time"

const NOT_WORDS = "button, [data-card-bar]"

export const CARD_WORDS_SELECT = "[&_:is(p,li,h1,h2,h3,h4,h5,h6,td,th,pre,blockquote,dt,dd,figcaption,span,strong,em,code,small,time):not(button_*,[data-card-bar]_*)]:select-text"

export const onCardWords = (target: EventTarget | null): boolean => {
  if (!(target instanceof Element)) return false
  const card = target.closest("[data-card]")
  const words = target.closest(CARD_WORDS)
  return card !== null && words !== null && card.contains(words) && words.closest(NOT_WORDS) === null
}

export const selectsWords = (pointer: string): boolean => pointer !== "touch"

export const wordsSelectedIn = (element: Element): boolean => {
  const selection = element.ownerDocument.getSelection()
  return selection !== null && !selection.isCollapsed && element.contains(selection.anchorNode)
}

export type Selected = { readonly card: string; readonly inner: On | null }

export type Selection = { readonly selected: Selected | null; readonly select: (next: Selected | null) => void; readonly commenting: boolean; readonly comment: (on: boolean) => void }

const SelectionContext = createContext<Selection | null>(null)

const aiming = (target: EventTarget | null): boolean => target instanceof Element && target.closest("[data-spot-layer]") !== null

const threadOpen = (target: EventTarget | null): boolean => target instanceof Element && target.closest("[data-dot-thread]") !== null

const talking = (target: EventTarget | null): boolean => target instanceof Element && (target.closest("[data-tendy-corner]")?.querySelector("[data-bubble]") ?? null) !== null

const outerOf = (selected: Selected): Selected | null => (selected.inner === null ? null : { card: selected.card, inner: null })

export function SelectionIn({ children }: { readonly children: ReactNode }) {
  const [selected, select] = useState<Selected | null>(null)
  const [commenting, comment] = useState(false)
  const held = useRef({ selected, commenting })
  held.current = { selected, commenting }
  useEffect(() => {
    const escaped = (event: KeyboardEvent): void => {
      const now = held.current
      if (event.key !== "Escape" || (now.selected === null && !now.commenting) || event.defaultPrevented || isEditable(event.target) || threadOpen(event.target) || talking(event.target) || ownerOf(event.target) !== "page") return
      if (!now.commenting && aiming(event.target)) return
      event.preventDefault()
      event.stopPropagation()
      if (now.commenting) comment(false)
      select(now.commenting || now.selected === null ? null : outerOf(now.selected))
    }
    window.addEventListener("keydown", escaped, true)
    return () => window.removeEventListener("keydown", escaped, true)
  }, [])
  return <SelectionContext.Provider value={{ selected, select, commenting, comment }}>{children}</SelectionContext.Provider>
}

export const useSelection = (): Selection => {
  const selection = useContext(SelectionContext)
  if (selection === null) throw new Error("What is selected is kept where a description is drawn.")
  return selection
}

export type CanvasSeat = {
  readonly layer: HTMLElement | null
  readonly placed: HTMLElement | null
  readonly at: (card: HTMLElement) => { readonly x: number; readonly y: number }
  readonly placeOf: (tendy: TendyId, card: PlacedCard) => { readonly x: number; readonly y: number } | null
  readonly strip: HTMLElement | null
  readonly sheet: HTMLElement | null
  readonly scale: number
  readonly barOf: (card: HTMLElement, bar: Size, moved: { readonly x: number; readonly y: number }) => CSSProperties | null
  readonly besideOf: (drawing: HTMLElement, at: { readonly left: number; readonly top: number }, pin: number, box: Size, bar: Size | null, about: Box | null) => CSSProperties | null
  readonly composerOf: (card: HTMLElement, bar: Size, composer: Size, beside: HTMLElement | null) => { readonly left: number; readonly top: number; readonly maxWidth: number } | null
  readonly bring: (card: HTMLElement) => void
  readonly bringAbove: (element: HTMLElement, below: number) => void
  readonly roomFor: (card: HTMLElement, bar: Size) => void
  readonly bringBeside: (element: HTMLElement, right: number) => void
  readonly makeRoom: (needed: Size) => void
  readonly ask: (drawing: HTMLElement) => () => void
  readonly land: () => void
  readonly stay: () => void
}

export const CanvasSeatContext = createContext<CanvasSeat | null>(null)

export const useCanvasSeat = (): CanvasSeat | null => useContext(CanvasSeatContext)
