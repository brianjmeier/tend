import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react"
import { createPortal } from "react-dom"

import { onWords, type On } from "../../../../packages/protocol/src/index"
import { cx } from "../kit/icons"
import type { Size } from "../kit/measure"
import { FOCUS_RING } from "../kit/primitives"
import { Tip } from "../kit/tip"
import { useCanvasSeat } from "../descriptions/selection"
import { useScroll } from "../transcript/scroll"
import { focusKept } from "./context"
import { clamp, placeBeside, spreadPins } from "./pins"

export type SpotOn = Extract<On, { readonly kind: "spot" }>

export type Marks = {
  readonly aiming: boolean
  readonly pins: readonly SpotOn[]
  readonly open: string | null
  readonly box: ReactNode
  readonly onAim: (on: SpotOn) => void
  readonly onWhole: () => void
  readonly onLeave: () => void
  readonly onPin: (key: string) => void
}

export const MarksContext = createContext<Marks | null>(null)

export const spotKeyOf = (on: SpotOn): string => `${on.x}% ${on.y}%`

const NOTHING: Size = { width: 0, height: 0 }

const shareOf = (offset: number, length: number): number => (length > 0 ? Math.round(clamp((offset / length) * 100, 0, 100) * 10) / 10 : 0)

const PIN = "absolute z-[1] flex size-[calc(24px*var(--pin-grow))] -translate-y-full cursor-pointer items-center justify-center rounded-full rounded-bl-none bg-accent font-mono text-[length:calc(var(--text-fact)*var(--pin-grow))] text-accent-foreground shadow-card touch:size-[calc(44px*var(--pin-grow))]"

const useSizeOf = (element: HTMLElement | null, read: (element: HTMLElement) => Size): Size => {
  const scroll = useScroll()
  const [size, setSize] = useState<Size>(NOTHING)
  useLayoutEffect(() => {
    if (element === null) return
    const measured = (): void => {
      const next = read(element)
      setSize((was) => (was.width === next.width && was.height === next.height ? was : next))
    }
    measured()
    return scroll.resized(element, measured)
  }, [element, scroll])
  return size
}

function SpotBox({ at, pin, drawing, room, children }: { readonly at: { readonly left: number; readonly top: number }; readonly pin: number; readonly drawing: HTMLElement; readonly room: Size; readonly children: ReactNode }) {
  const scroll = useScroll()
  const seat = useCanvasSeat()
  const [own, setOwn] = useState<HTMLDivElement | null>(null)
  const size = useSizeOf(own, scroll.size)
  const drawn = (
    <div ref={setOwn} data-spot-box="" className="flex w-80 max-w-[calc(100vw-32px)] flex-col rounded-card border border-line bg-paper px-2 shadow-card">
      {children}
    </div>
  )
  if (seat === null) {
    const placed = placeBeside(at, pin, size, room)
    return (
      <div className="absolute z-[2]" style={{ left: `${placed.left}px`, top: `${placed.top}px` }}>
        {drawn}
      </div>
    )
  }
  const style = seat.layer === null ? null : seat.besideOf(drawing, at, pin, size)
  if (style === null || seat.layer === null) return null
  return createPortal(
    <div className="pointer-events-auto absolute" style={style}>
      {drawn}
    </div>,
    seat.layer,
  )
}

function ClearLayer({ marks }: { readonly marks: Marks }) {
  const scroll = useScroll()
  const layer = useRef<HTMLDivElement | null>(null)
  const leave = useRef(marks.onLeave)
  leave.current = marks.onLeave
  useEffect(() => {
    const pressed = (event: MouseEvent): void => {
      if (event.target instanceof Node && layer.current?.contains(event.target)) return
      leave.current()
    }
    window.addEventListener("click", pressed, true)
    return () => window.removeEventListener("click", pressed, true)
  }, [])
  return (
    <div
      ref={(node) => {
        layer.current = node
        focusKept(node)
      }}
      data-spot-layer=""
      tabIndex={-1}
      className="absolute inset-0 z-[2] cursor-crosshair outline-none"
      onClick={(event) => {
        event.stopPropagation()
        const size = scroll.place(event.currentTarget)
        marks.onAim({ kind: "spot", x: shareOf(event.nativeEvent.offsetX, size.width), y: shareOf(event.nativeEvent.offsetY, size.height) })
      }}
      onKeyDown={(event) => {
        if (event.key !== "Escape") return
        event.preventDefault()
        marks.onWhole()
      }}
    />
  )
}

function SpotMarks({ marks, drawing }: { readonly marks: Marks; readonly drawing: HTMLElement }) {
  const scroll = useScroll()
  const seat = useCanvasSeat()
  const size = useSizeOf(drawing, scroll.place)
  const [first, setFirst] = useState<HTMLButtonElement | null>(null)
  const drawn = useSizeOf(first, scroll.size).width
  const shrink = Math.min(1, seat === null ? 1 : seat.scale)
  const grow = { "--pin-grow": String(1 / shrink) } as CSSProperties
  const ordered = [...marks.pins].sort((one, other) => one.y - other.y || one.x - other.x)
  const pins = spreadPins(
    ordered.map((on) => ({ on, left: (on.x / 100) * size.width, top: (on.y / 100) * size.height })),
    drawn,
  )
  const open = pins.find((pin) => spotKeyOf(pin.on) === marks.open)
  return (
    <>
      {pins.map((pin, index) => {
        const key = spotKeyOf(pin.on)
        const words = `Comments at ${onWords(pin.on)}`
        return (
          <Tip key={key} text={words}>
            <button
              ref={index === 0 ? setFirst : undefined}
              type="button"
              data-spot-pin={key}
              aria-label={words}
              aria-expanded={marks.open === key}
              className={cx(PIN, FOCUS_RING)}
              style={{ ...grow, left: `${pin.left}px`, top: `${pin.top}px` }}
              onClick={() => marks.onPin(key)}
            >
              {index + 1}
            </button>
          </Tip>
        )
      })}
      {marks.aiming ? <ClearLayer marks={marks} /> : null}
      {open === undefined ? null : (
        <SpotBox at={open} pin={drawn} drawing={drawing} room={size}>
          {marks.box}
        </SpotBox>
      )}
    </>
  )
}

export function Marked({ children }: { readonly children: ReactNode }) {
  const marks = useContext(MarksContext)
  const [drawing, setDrawing] = useState<HTMLDivElement | null>(null)
  if (marks === null) return children
  return (
    <div ref={setDrawing} data-drawing="" className="relative w-fit max-w-full flex-none">
      {children}
      {drawing === null ? null : <SpotMarks marks={marks} drawing={drawing} />}
    </div>
  )
}
