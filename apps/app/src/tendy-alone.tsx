import { useLayoutEffect, useRef, useState } from "react"

import { Surface, type Ports } from "./descriptions/description"
import { TENDY_ALONE } from "./shipped/garden"
import { useScroll } from "./transcript/scroll"

const UNDER_THE_HEAD_PX = 12

const NEXT_TO_THE_HEAD_PX = 24

const STRIPS = "[data-garden-strip]"

const ROWS = "[data-above-the-bubble]"

type Edge = { readonly top: number; readonly bottom: number }

const headBottomOf = (strips: readonly Edge[], rows: readonly Edge[]): number => {
  const head = Math.max(...strips.map((strip) => strip.bottom))
  return Math.max(head, ...rows.filter((row) => row.top - head <= NEXT_TO_THE_HEAD_PX).map((row) => row.bottom))
}

const holding = (from: HTMLElement, row: HTMLElement): HTMLElement => (from.contains(row) || from.parentElement === null ? from : holding(from.parentElement, row))

export function TendyAlone({ ports }: { readonly ports: Ports }) {
  const scroll = useScroll()
  const layer = useRef<HTMLDivElement | null>(null)
  const [top, setTop] = useState(0)
  useLayoutEffect(() => {
    const element = layer.current
    const around = element === null ? null : element.parentElement
    const strips = around === null ? [] : [...around.querySelectorAll<HTMLElement>(STRIPS)]
    if (element === null || around === null || strips.length === 0) return
    const within = element.offsetParent instanceof HTMLElement ? element.offsetParent : around
    const edgesOf = (all: readonly HTMLElement[]): readonly Edge[] => all.map((one) => scroll.box(one, within)).map((box) => ({ top: box.y, bottom: box.y + box.height }))
    const rows = (): readonly HTMLElement[] => [...around.querySelectorAll<HTMLElement>(ROWS)]
    const read = (): void => setTop(headBottomOf(edgesOf(strips), edgesOf(rows())) + UNDER_THE_HEAD_PX)
    read()
    const holder = rows().reduce(holding, strips[0]!)
    const watched = [...new Set([...strips, ...rows(), holder])].map((one) => scroll.resized(one, read))
    return () => watched.forEach((stop) => stop())
  }, [scroll])
  return (
    <div ref={layer} data-tendy-alone="" style={{ top }} className="pointer-events-none absolute inset-x-0 bottom-0 z-[2] flex flex-col [&>div]:flex-1 [&>div>[aria-busy]]:flex-1">
      <Surface text={TENDY_ALONE} ports={ports} />
    </div>
  )
}
