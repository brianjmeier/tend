import { useLayoutEffect, useRef, useState } from "react"

import { Surface, type Ports } from "./descriptions/description"
import { TENDY_ALONE } from "./shipped/garden"
import { useScroll } from "./transcript/scroll"

const UNDER_THE_HEAD_PX = 12

export function TendyAlone({ ports }: { readonly ports: Ports }) {
  const scroll = useScroll()
  const layer = useRef<HTMLDivElement | null>(null)
  const [top, setTop] = useState(0)
  useLayoutEffect(() => {
    const element = layer.current
    const around = element === null ? null : element.parentElement
    const above = around === null ? [] : [...around.querySelectorAll<HTMLElement>("[data-garden-strip], [data-above-the-bubble]")]
    if (element === null || around === null || above.length === 0) return
    const within = element.offsetParent instanceof HTMLElement ? element.offsetParent : around
    const read = (): void => {
      const lowest = Math.max(...above.map((one) => scroll.box(one, within)).map((box) => box.y + box.height))
      setTop(lowest + UNDER_THE_HEAD_PX)
    }
    read()
    const watched = above.map((one) => scroll.resized(one, read))
    return () => watched.forEach((stop) => stop())
  }, [scroll])
  return (
    <div ref={layer} data-tendy-alone="" style={{ top }} className="pointer-events-none absolute inset-x-0 bottom-0 z-[2] flex flex-col [&>div]:flex-1 [&>div>[aria-busy]]:flex-1">
      <Surface text={TENDY_ALONE} ports={ports} />
    </div>
  )
}
