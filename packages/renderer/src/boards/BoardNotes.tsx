import { useLayoutEffect, useRef, useState, type ReactNode } from "react"

export type BoardNote = {
  readonly key: string
  readonly board: string
  readonly shape: string
  readonly element: string | null
  readonly content: ReactNode
}

export type Rect = { readonly left: number; readonly top: number; readonly width: number; readonly height: number }

type Size = { readonly width: number; readonly height: number }

type Place = { readonly left: number; readonly top: number }

export type AnchoredNote = { readonly key: string; readonly anchor: Rect; readonly others: readonly Rect[]; readonly content: ReactNode }

export const NOTE_GAP_PX = 8

export const NOTE_MARGIN_PX = 16

const UNMEASURED: Size = { width: 0, height: 0 }

const covered = (one: Rect, other: Rect): number =>
  Math.max(0, Math.min(one.left + one.width, other.left + other.width) - Math.max(one.left, other.left)) *
  Math.max(0, Math.min(one.top + one.height, other.top + other.height) - Math.max(one.top, other.top))

const within = (value: number, size: number, room: number): number =>
  Math.min(Math.max(value, NOTE_MARGIN_PX), Math.max(NOTE_MARGIN_PX, room - size - NOTE_MARGIN_PX))

const inside = (rect: Rect, room: Size): boolean =>
  rect.left >= NOTE_MARGIN_PX && rect.top >= NOTE_MARGIN_PX && rect.left + rect.width <= room.width - NOTE_MARGIN_PX && rect.top + rect.height <= room.height - NOTE_MARGIN_PX

export const placeBeside = (anchor: Rect, size: Size, room: Size, others: readonly Rect[]): Place | null => {
  if (anchor.left > room.width || anchor.top > room.height || anchor.left + anchor.width < 0 || anchor.top + anchor.height < 0) return null
  const level = within(anchor.top, size.height, room.height)
  const fromLeft = within(anchor.left, size.width, room.width)
  const fromRight = within(anchor.left + anchor.width - size.width, size.width, room.width)
  const below = anchor.top + anchor.height + NOTE_GAP_PX
  const above = anchor.top - NOTE_GAP_PX - size.height
  const sides: readonly Rect[] = [
    { left: anchor.left + anchor.width + NOTE_GAP_PX, top: level, ...size },
    { left: anchor.left - NOTE_GAP_PX - size.width, top: level, ...size },
    { left: fromLeft, top: below, ...size },
    { left: fromRight, top: below, ...size },
    { left: fromLeft, top: above, ...size },
    { left: fromRight, top: above, ...size },
  ]
  const hidden = (side: Rect): number => others.reduce((total, other) => total + covered(side, other), 0)
  const chosen = sides
    .filter((side) => inside(side, room))
    .map((side) => ({ side, hidden: hidden(side) }))
    .reduce<{ readonly side: Rect; readonly hidden: number } | null>((best, next) => (best === null || next.hidden < best.hidden ? next : best), null)
  if (chosen !== null) return { left: chosen.side.left, top: chosen.side.top }
  return { left: within(sides[0]!.left, size.width, room.width), top: level }
}

function Note({ note, room }: { readonly note: AnchoredNote; readonly room: Size }) {
  const drawn = useRef<HTMLDivElement | null>(null)
  const [size, setSize] = useState<Size>(UNMEASURED)
  useLayoutEffect(() => {
    const element = drawn.current
    if (element === null) return
    const measure = () => {
      const next = { width: element.offsetWidth, height: element.offsetHeight }
      setSize((held) => (held.width === next.width && held.height === next.height ? held : next))
    }
    measure()
    const watching = new ResizeObserver(measure)
    watching.observe(element)
    return () => watching.disconnect()
  }, [])
  const place = placeBeside(note.anchor, size, room, note.others)
  return (
    <div
      ref={drawn}
      data-board-note={note.key}
      hidden={place === null}
      className="pointer-events-auto absolute"
      style={place === null ? undefined : { left: place.left, top: place.top }}
      onPointerDown={(event) => event.stopPropagation()}
    >
      {note.content}
    </div>
  )
}

export function BoardNotes({ notes, room, reserve }: { readonly notes: readonly AnchoredNote[]; readonly room: Size; readonly reserve: number }) {
  if (notes.length === 0) return null
  return (
    <div data-board-notes="" className="pointer-events-none absolute inset-y-0 left-0 z-[3] overflow-clip" style={{ right: reserve }}>
      {notes.map((note) => (
        <Note key={note.key} note={note} room={room} />
      ))}
    </div>
  )
}
