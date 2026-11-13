import { useRef, type ReactNode } from "react"

import type { BoardPlace } from "../../../protocol/src/session-ask"
import { clamp, type Box } from "./board-comment-layout"
import { useMeasuredSize, type Size } from "./use-measured-size"

export type BoardNote = BoardPlace & { readonly key: string; readonly content: ReactNode }

type Place = { readonly left: number; readonly top: number }

export type AnchoredNote = { readonly key: string; readonly anchor: Box; readonly others: readonly Box[]; readonly content: ReactNode }

export const NOTE_GAP_PX = 8

export const NOTE_MARGIN_PX = 16

const UNMEASURED: Size = { width: 0, height: 0 }

const covered = (one: Box, other: Box): number =>
  Math.max(0, Math.min(one.x + one.w, other.x + other.w) - Math.max(one.x, other.x)) *
  Math.max(0, Math.min(one.y + one.h, other.y + other.h) - Math.max(one.y, other.y))

const within = (value: number, size: number, room: number): number => clamp(value, NOTE_MARGIN_PX, Math.max(NOTE_MARGIN_PX, room - size - NOTE_MARGIN_PX))

const inside = (box: Box, room: Size): boolean =>
  box.x >= NOTE_MARGIN_PX && box.y >= NOTE_MARGIN_PX && box.x + box.w <= room.width - NOTE_MARGIN_PX && box.y + box.h <= room.height - NOTE_MARGIN_PX

export const placeNoteBeside = (anchor: Box, size: Size, room: Size, others: readonly Box[]): Place | null => {
  if (anchor.x > room.width || anchor.y > room.height || anchor.x + anchor.w < 0 || anchor.y + anchor.h < 0) return null
  const sized = { w: size.width, h: size.height }
  const level = within(anchor.y, size.height, room.height)
  const fromLeft = within(anchor.x, size.width, room.width)
  const fromRight = within(anchor.x + anchor.w - size.width, size.width, room.width)
  const below = anchor.y + anchor.h + NOTE_GAP_PX
  const above = anchor.y - NOTE_GAP_PX - size.height
  const sides: readonly Box[] = [
    { x: anchor.x + anchor.w + NOTE_GAP_PX, y: level, ...sized },
    { x: anchor.x - NOTE_GAP_PX - size.width, y: level, ...sized },
    { x: fromLeft, y: below, ...sized },
    { x: fromRight, y: below, ...sized },
    { x: fromLeft, y: above, ...sized },
    { x: fromRight, y: above, ...sized },
  ]
  const hidden = (side: Box): number => others.reduce((total, other) => total + covered(side, other), 0)
  const chosen = sides
    .filter((side) => inside(side, room))
    .map((side) => ({ side, hidden: hidden(side) }))
    .reduce<{ readonly side: Box; readonly hidden: number } | null>((best, next) => (best === null || next.hidden < best.hidden ? next : best), null)
  if (chosen !== null) return { left: chosen.side.x, top: chosen.side.y }
  return { left: within(sides[0]!.x, size.width, room.width), top: level }
}

function Note({ note, room }: { readonly note: AnchoredNote; readonly room: Size }) {
  const drawn = useRef<HTMLDivElement | null>(null)
  const size = useMeasuredSize(drawn, UNMEASURED)
  const place = placeNoteBeside(note.anchor, size, room, note.others)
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

export function BoardNotes({ notes, room }: { readonly notes: readonly AnchoredNote[]; readonly room: Size }) {
  return (
    <div data-board-notes="" className="pointer-events-none absolute inset-y-0 left-0 z-[3] overflow-clip" style={{ width: room.width }}>
      {notes.map((note) => (
        <Note key={note.key} note={note} room={room} />
      ))}
    </div>
  )
}
