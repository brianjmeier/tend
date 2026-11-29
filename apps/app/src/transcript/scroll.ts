import { createContext, useContext } from "react"

import type { Size } from "../kit/measure"

export type Box = Size & { readonly x: number; readonly y: number }

export type Anchor = { readonly row: number; readonly offset: number }

export type Scroll = {
  readonly anchor: (log: HTMLElement) => Anchor | null
  readonly hold: (log: HTMLElement, anchor: Anchor) => boolean
  readonly seen: (log: HTMLElement) => readonly number[]
  readonly near: (log: HTMLElement, within: number) => boolean
  readonly position: (log: HTMLElement) => number
  readonly end: (log: HTMLElement) => number
  readonly bottom: (log: HTMLElement) => void
  readonly resized: (log: HTMLElement, changed: () => void) => () => void
  readonly size: (element: HTMLElement) => Size
  readonly place: (element: HTMLElement) => Size
  readonly box: (element: HTMLElement, within: HTMLElement) => Box
  readonly under: (element: HTMLElement, changed: (room: number | null) => void) => () => void
}

export const ScrollContext = createContext<Scroll | null>(null)

export const useScroll = (): Scroll => {
  const scroll = useContext(ScrollContext)
  if (scroll === null) throw new Error("a transcript is drawn inside a ScrollContext")
  return scroll
}
